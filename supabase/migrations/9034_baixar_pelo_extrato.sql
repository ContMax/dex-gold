-- =====================================================================
-- Portal Financeiro — BPO Dex Gold
-- 9034_baixar_pelo_extrato.sql — conciliação que resolve os títulos
--
-- Faixa 9000–9999: território do cliente.
-- =====================================================================
--
-- Importar o OFX não dava baixa em nada: a conciliação só casava linha do
-- banco com baixa já lançada, 1 para 1 e de mesmo valor. A validação de
-- 29/09/2026 no banco de produção (agosto, Dex Gold) mostrou por que isso não
-- serve à operação:
--
--   · entradas: a refinaria paga várias notas numa TED só — nenhuma das 37
--     linhas fecha com um título; 5 fecham com uma combinação única de 1 a 3
--     títulos, e elas são 71% do valor recebido;
--   · saídas: a compra nasce paga, a baixa já existe; muitas têm o mesmo valor
--     (o teto de R$ 35.000,00), e só o nome no extrato desempata.
--
-- Por isso:
--
--   1. Conciliação N:1. Uma linha do extrato pode fechar com várias baixas; a
--      baixa continua conciliando uma vez só. A soma tem de fechar com o valor
--      da linha — conferido no COMMIT por um constraint trigger adiado, para
--      que as baixas entrem uma a uma na mesma transação.
--
--   2. fn_sugestoes_extrato: propõe o que cada linha pendente é — baixa já
--      lançada (valor, data, nome) ou combinação de títulos em aberto — com a
--      confiança. Só propõe; não grava.
--
--   3. fn_baixar_pelo_extrato / fn_conciliar_extrato: gravam o que a operadora
--      aceitou, numa transação: as baixas (data e conta do extrato) e as
--      conciliações. Os triggers de baixa continuam valendo.
-- =====================================================================

-- ---------------------------------------------------------------------
-- 1. Conciliação N:1
-- ---------------------------------------------------------------------

drop index if exists conciliacao_extrato_uk;
create index if not exists conciliacao_extrato_idx on conciliacao (extrato_item_id);

-- Por linha: mesma conta e sinal coerente. O valor passou para a soma, abaixo.
create or replace function fn_trg_conciliacao_coerente()
returns trigger
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  e record;
  b record;
begin
  select * into e from extrato_item where id = new.extrato_item_id;
  select bx.*, l.natureza into b
  from baixa bx join lancamento l on l.id = bx.lancamento_id
  where bx.id = new.baixa_id;

  if e.conta_id <> b.conta_id then
    raise exception 'Linha de extrato e baixa são de contas diferentes.'
      using errcode = 'check_violation';
  end if;

  if (b.natureza = 'pagar' and e.valor > 0) or (b.natureza = 'receber' and e.valor < 0) then
    raise exception 'Sinal do extrato contraria a natureza do lançamento.'
      using errcode = 'check_violation';
  end if;

  return new;
end;
$$;

-- No commit: as baixas conciliadas com a linha somam o valor dela.
create or replace function fn_trg_conciliacao_fecha()
returns trigger
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_ext   uuid := coalesce(new.extrato_item_id, old.extrato_item_id);
  v_linha numeric;
  v_soma  numeric;
  v_qtd   integer;
begin
  select abs(valor) into v_linha from extrato_item where id = v_ext;
  select coalesce(sum(b.valor), 0), count(*) into v_soma, v_qtd
  from conciliacao k join baixa b on b.id = k.baixa_id
  where k.extrato_item_id = v_ext;

  if v_qtd > 0 and abs(v_soma - v_linha) > 0.005 then
    raise exception 'As baixas conciliadas (%) não fecham com a linha do extrato (%).',
      fn_brl(v_soma), fn_brl(v_linha)
      using errcode = 'check_violation';
  end if;
  return null;
end;
$$;

drop trigger if exists conciliacao_fecha_trg on conciliacao;
create constraint trigger conciliacao_fecha_trg
  after insert or update or delete on conciliacao
  deferrable initially deferred
  for each row execute function fn_trg_conciliacao_fecha();

revoke all on function fn_trg_conciliacao_fecha() from public, anon, authenticated;

-- ---------------------------------------------------------------------
-- 2. Sugestões
-- ---------------------------------------------------------------------
--
-- Para cada linha pendente da conta, a melhor proposta:
--   · 'baixa'   — baixa já lançada, mesma natureza e valor, até 15 dias.
--                 Ranking: nome (pg_trgm, nas duas direções, contra o nome de
--                 quem está no título) e depois a distância de datas.
--                 Certa: candidato único, ou nome ≥ 0,5 com folga ≥ 0,2 sobre o 2º.
--   · 'titulos' — 1 a 3 títulos em aberto (vencimento a até 120 dias da linha)
--                 cujos saldos somam o valor. Certa: combinação única.
-- Uma baixa ou título entra em no máximo uma proposta "certa": linhas com menos
-- candidatos escolhem primeiro; quem perde o candidato cai para "provável".

create or replace function fn_sugestoes_extrato(p_conta uuid)
returns table (
  extrato_item_id uuid,
  tipo            text,     -- 'baixa' | 'titulos' | null (nada casou)
  confianca       text,     -- 'certa' | 'provavel' | null
  ids             uuid[],   -- baixas ou títulos da proposta
  descricao       text,
  candidatos      integer   -- quantas alternativas havia
)
language plpgsql
security invoker
set search_path = public, pg_temp
as $$
declare
  v_ent    uuid;
  e        record;
  c        record;
  v_usados uuid[] := '{}';
  v_top    record;
  v_seg    numeric;
  v_qtd    integer;
begin
  select entidade_id into v_ent from conta where id = p_conta;
  if v_ent is null then return; end if;

  create temp table if not exists _sug_baixa (ext uuid, baixa uuid, nome_sim numeric, dias integer, texto text) on commit drop;
  create temp table if not exists _sug_comb (ext uuid, ids uuid[], n integer, texto text, dist integer) on commit drop;
  truncate _sug_baixa, _sug_comb;

  -- Candidatos a baixa já lançada
  insert into _sug_baixa
  select ep.extrato_item_id, b.baixa_id,
         greatest(
           word_similarity(upper(immutable_unaccent(coalesce(p.nome, cl.nome, fo.nome, ''))),
                           upper(immutable_unaccent(coalesce(ep.descricao, '') || ' ' || coalesce(ep.memo, '')))),
           word_similarity(upper(immutable_unaccent(coalesce(ep.descricao, '') || ' ' || coalesce(ep.memo, ''))),
                           upper(immutable_unaccent(coalesce(p.nome, cl.nome, fo.nome, ''))))
         )::numeric,
         abs(b.data - ep.data),
         coalesce(l.descricao, 'Baixa') || ' · baixa de ' || to_char(b.data, 'DD/MM')
  from vw_extrato_pendente ep
  join vw_baixa_pendente b on b.conta_id = ep.conta_id and b.natureza = ep.natureza_esperada
       and abs(b.valor - abs(ep.valor)) <= 0.005 and abs(b.data - ep.data) <= 15
  join baixa bx on bx.id = b.baixa_id
  join lancamento l on l.id = bx.lancamento_id
  left join compra co on co.id = l.compra_id
  left join pessoa p on p.id = coalesce(co.pessoa_id, l.pessoa_id)
  left join cliente cl on cl.id = l.cliente_id
  left join fornecedor fo on fo.id = l.fornecedor_id
  where ep.conta_id = p_conta;

  -- Combinações de títulos em aberto (só para linhas sem baixa candidata)
  insert into _sug_comb
  with ext as (
    select ep.extrato_item_id, ep.data, abs(ep.valor) as v, ep.natureza_esperada as nat
    from vw_extrato_pendente ep
    where ep.conta_id = p_conta
      and not exists (select 1 from _sug_baixa s where s.ext = ep.extrato_item_id)
  ),
  t as (
    select l.id, l.natureza, l.saldo, l.vencimento, coalesce(l.descricao, 'Título') as descricao
    from vw_lancamento l
    where l.entidade_id = v_ent and l.saldo > 0
      and l.situacao in ('aberto', 'parcial', 'vencido', 'parcial_vencido')
  )
  select x.extrato_item_id, array[a.id], 1, a.descricao, abs(a.vencimento - x.data)
  from ext x join t a on a.natureza = x.nat and abs(a.vencimento - x.data) <= 120 and abs(a.saldo - x.v) <= 0.005
  union all
  select x.extrato_item_id, array[a.id, b.id], 2, a.descricao || ' + ' || b.descricao,
         greatest(abs(a.vencimento - x.data), abs(b.vencimento - x.data))
  from ext x
  join t a on a.natureza = x.nat and abs(a.vencimento - x.data) <= 120
  join t b on b.natureza = x.nat and abs(b.vencimento - x.data) <= 120 and a.id < b.id
  where abs(a.saldo + b.saldo - x.v) <= 0.005
  union all
  select x.extrato_item_id, array[a.id, b.id, c3.id], 3, a.descricao || ' + ' || b.descricao || ' + ' || c3.descricao,
         greatest(abs(a.vencimento - x.data), abs(b.vencimento - x.data), abs(c3.vencimento - x.data))
  from ext x
  join t a on a.natureza = x.nat and abs(a.vencimento - x.data) <= 120
  join t b on b.natureza = x.nat and abs(b.vencimento - x.data) <= 120 and a.id < b.id
  join t c3 on c3.natureza = x.nat and abs(c3.vencimento - x.data) <= 120 and b.id < c3.id
  where abs(a.saldo + b.saldo + c3.saldo - x.v) <= 0.005;

  -- Linhas com menos alternativas decidem primeiro.
  for e in
    select ep.extrato_item_id as id,
           (select count(*) from _sug_baixa s where s.ext = ep.extrato_item_id)
             + (select count(*) from _sug_comb s where s.ext = ep.extrato_item_id) as alternativas
    from vw_extrato_pendente ep
    where ep.conta_id = p_conta
    order by 2, ep.data
  loop
    extrato_item_id := e.id;
    tipo := null; confianca := null; ids := null; descricao := null; candidatos := e.alternativas;

    select count(*) into v_qtd from _sug_baixa s where s.ext = e.id;
    if v_qtd > 0 then
      select * into v_top from _sug_baixa s
      where s.ext = e.id and not (s.baixa = any (v_usados))
      order by s.nome_sim desc, s.dias limit 1;
      if found then
        select s.nome_sim into v_seg from _sug_baixa s
        where s.ext = e.id and s.baixa <> v_top.baixa and not (s.baixa = any (v_usados))
        order by s.nome_sim desc, s.dias limit 1;
        tipo := 'baixa';
        ids := array[v_top.baixa];
        descricao := v_top.texto;
        if v_qtd = 1 or (v_top.nome_sim >= 0.5 and v_top.nome_sim - coalesce(v_seg, 0) >= 0.2) then
          confianca := 'certa';
          v_usados := v_usados || v_top.baixa;
        else
          confianca := 'provavel';
        end if;
      end if;
    else
      select count(*) into v_qtd from _sug_comb s where s.ext = e.id;
      if v_qtd > 0 then
        select * into c from _sug_comb s
        where s.ext = e.id and not (s.ids && v_usados)
        order by s.n, s.dist limit 1;
        if found then
          tipo := 'titulos';
          ids := c.ids;
          descricao := c.texto;
          if v_qtd = 1 then
            confianca := 'certa';
            v_usados := v_usados || c.ids;
          else
            confianca := 'provavel';
          end if;
        end if;
      end if;
    end if;

    return next;
  end loop;
end;
$$;

revoke all on function fn_sugestoes_extrato(uuid) from public, anon;
grant execute on function fn_sugestoes_extrato(uuid) to authenticated, service_role;

-- ---------------------------------------------------------------------
-- 3. Gravar o que foi aceito
-- ---------------------------------------------------------------------

-- Linha do extrato pendente, travada, com a natureza que o sinal pede.
create or replace function fn_extrato_para_conciliar(p_extrato uuid)
returns table (conta_id uuid, entidade_id uuid, data date, valor numeric, natureza natureza_lancamento)
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  e record;
begin
  select ei.*, c.entidade_id as ent into e
  from extrato_item ei join conta c on c.id = ei.conta_id
  where ei.id = p_extrato
  for update of ei;

  if not found then raise exception 'Linha do extrato não encontrada.'; end if;
  if e.ignorado then raise exception 'Esta linha do extrato foi ignorada.'; end if;
  if exists (select 1 from conciliacao k where k.extrato_item_id = p_extrato) then
    raise exception 'Esta linha do extrato já está conciliada.';
  end if;

  return query select e.conta_id, e.ent, e.data, abs(e.valor),
    (case when e.valor > 0 then 'receber' else 'pagar' end)::natureza_lancamento;
end;
$$;

revoke all on function fn_extrato_para_conciliar(uuid) from public, anon, authenticated;

-- Títulos em aberto → uma baixa por título (saldo inteiro), na data e conta do extrato.
create or replace function fn_baixar_pelo_extrato(p_extrato uuid, p_lancamentos uuid[])
returns integer
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  e       record;
  l       record;
  v_soma  numeric := 0;
  v_baixa uuid;
  v_user  uuid := auth.uid();
  v_n     integer := 0;
begin
  perform fn_exigir_operador();
  select * into e from fn_extrato_para_conciliar(p_extrato);

  if coalesce(array_length(p_lancamentos, 1), 0) = 0 then
    raise exception 'Escolha ao menos um título.';
  end if;
  if (select count(distinct x) from unnest(p_lancamentos) x) <> array_length(p_lancamentos, 1) then
    raise exception 'O mesmo título foi escolhido duas vezes.';
  end if;

  for l in select v.* from vw_lancamento v where v.id = any (p_lancamentos) loop
    if l.entidade_id <> e.entidade_id then
      raise exception 'O título "%" é de outra empresa.', l.descricao;
    end if;
    if l.natureza <> e.natureza then
      raise exception 'O título "%" é a %, e a linha do extrato é %.', l.descricao, l.natureza,
        case when e.natureza = 'receber' then 'uma entrada' else 'uma saída' end;
    end if;
    if l.situacao not in ('aberto', 'parcial', 'vencido', 'parcial_vencido') or l.saldo <= 0 then
      raise exception 'O título "%" não está em aberto.', l.descricao;
    end if;
    v_soma := v_soma + l.saldo;
    v_n := v_n + 1;
  end loop;

  if v_n <> array_length(p_lancamentos, 1) then
    raise exception 'Algum título escolhido não existe.';
  end if;
  if abs(v_soma - e.valor) > 0.005 then
    raise exception 'Os títulos somam % e a linha do extrato é %.', fn_brl(v_soma), fn_brl(e.valor);
  end if;

  for l in select v.id, v.saldo from vw_lancamento v where v.id = any (p_lancamentos) loop
    insert into baixa (lancamento_id, conta_id, data, valor, observacao, criado_por)
    values (l.id, e.conta_id, e.data, l.saldo, 'Baixa pelo extrato', v_user)
    returning id into v_baixa;
    insert into conciliacao (extrato_item_id, baixa_id, automatica, conciliado_por)
    values (p_extrato, v_baixa, false, v_user);
  end loop;

  return v_n;
end;
$$;

-- Baixas já lançadas (a compra que nasce paga) → conciliações.
create or replace function fn_conciliar_extrato(p_extrato uuid, p_baixas uuid[])
returns integer
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  e      record;
  v_soma numeric;
  v_qtd  integer;
  v_user uuid := auth.uid();
begin
  perform fn_exigir_operador();
  select * into e from fn_extrato_para_conciliar(p_extrato);

  if coalesce(array_length(p_baixas, 1), 0) = 0 then
    raise exception 'Escolha ao menos uma baixa.';
  end if;

  select count(*), coalesce(sum(b.valor), 0) into v_qtd, v_soma
  from vw_baixa_pendente b
  where b.baixa_id = any (p_baixas) and b.conta_id = e.conta_id and b.natureza = e.natureza;

  if v_qtd <> (select count(distinct x) from unnest(p_baixas) x) then
    raise exception 'Alguma baixa escolhida é de outra conta, de outra natureza ou já está conciliada.';
  end if;
  if abs(v_soma - e.valor) > 0.005 then
    raise exception 'As baixas somam % e a linha do extrato é %.', fn_brl(v_soma), fn_brl(e.valor);
  end if;

  insert into conciliacao (extrato_item_id, baixa_id, automatica, conciliado_por)
  select p_extrato, x, false, v_user from (select distinct unnest(p_baixas) as x) u;

  return v_qtd;
end;
$$;

revoke all on function fn_baixar_pelo_extrato(uuid, uuid[]) from public, anon;
revoke all on function fn_conciliar_extrato(uuid, uuid[])   from public, anon;
grant execute on function fn_baixar_pelo_extrato(uuid, uuid[]) to authenticated, service_role;
grant execute on function fn_conciliar_extrato(uuid, uuid[])   to authenticated, service_role;

-- ---------------------------------------------------------------------
-- Verificação: desfeita pelo rollback do sub-bloco.
-- ---------------------------------------------------------------------
do $$
declare
  v_ent  uuid;
  v_ent2 uuid;
  v_conta uuid;
  v_imp  uuid;
  v_cat  uuid;
  v_t1   uuid;
  v_t2   uuid;
  v_t3   uuid;
  v_ext1 uuid;
  v_ext2 uuid;
  v_n    integer;
  s      record;
begin
  select id into v_cat from categoria where codigo = '1.2';
  if v_cat is null then
    raise notice '9034: sem categoria 1.2 — verificação pulada.';
    return;
  end if;

  begin
    insert into entidade (tipo, nome) values ('pj', '__verificacao_9034__') returning id into v_ent;
    insert into entidade (tipo, nome) values ('pj', '__verificacao_9034_b__') returning id into v_ent2;
    insert into conta (entidade_id, nome, saldo_inicial, data_inicial) values (v_ent, 'Conta teste', 0, current_date - 30) returning id into v_conta;

    insert into lancamento (entidade_id, natureza, categoria_id, descricao, vencimento, competencia, valor, automatico)
    values (v_ent, 'receber', v_cat, 'Venda teste A', current_date - 5, current_date, 100, true) returning id into v_t1;
    insert into lancamento (entidade_id, natureza, categoria_id, descricao, vencimento, competencia, valor, automatico)
    values (v_ent, 'receber', v_cat, 'Venda teste B', current_date - 3, current_date, 50, true) returning id into v_t2;
    insert into lancamento (entidade_id, natureza, categoria_id, descricao, vencimento, competencia, valor, automatico)
    values (v_ent2, 'receber', v_cat, 'Venda de outra empresa', current_date, current_date, 30, true) returning id into v_t3;

    insert into importacao_extrato (conta_id, arquivo_nome, hash_sha256)
    values (v_conta, 'teste.ofx', repeat('a', 64)) returning id into v_imp;
    insert into extrato_item (conta_id, importacao_id, fitid, data, valor, descricao)
    values (v_conta, v_imp, 'T1', current_date - 1, 150, 'TED TESTE') returning id into v_ext1;
    insert into extrato_item (conta_id, importacao_id, fitid, data, valor, descricao)
    values (v_conta, v_imp, 'T2', current_date - 1, 120, 'TED TESTE 2') returning id into v_ext2;

    -- A sugestão acha a combinação única A + B para a linha de 150.
    select * into s from fn_sugestoes_extrato(v_conta) x where x.extrato_item_id = v_ext1;
    if s.tipo is distinct from 'titulos' or s.confianca is distinct from 'certa' or cardinality(s.ids) <> 2 then
      raise exception 'sugestão errada para a linha de 150: % % %', s.tipo, s.confianca, s.ids;
    end if;

    -- Títulos que não fecham: recusado.
    begin
      perform fn_baixar_pelo_extrato(v_ext2, array[v_t1]);
      raise exception 'baixa que não fecha foi aceita';
    exception when raise_exception then
      if sqlerrm not like 'Os títulos somam%' then raise; end if;
    end;

    -- Título de outra empresa: recusado.
    begin
      perform fn_baixar_pelo_extrato(v_ext2, array[v_t3]);
      raise exception 'título de outra empresa foi aceito';
    exception when raise_exception then
      if sqlerrm not like '%outra empresa%' then raise; end if;
    end;

    -- N:1 que fecha: duas baixas, duas conciliações; a linha sai de pendente.
    v_n := fn_baixar_pelo_extrato(v_ext1, array[v_t1, v_t2]);
    if v_n <> 2 then raise exception 'esperava 2 baixas, veio %', v_n; end if;
    set constraints conciliacao_fecha_trg immediate;
    if exists (select 1 from vw_extrato_pendente where extrato_item_id = v_ext1) then
      raise exception 'linha conciliada continua pendente';
    end if;
    if (select situacao from vw_lancamento where id = v_t1) <> 'quitado' then
      raise exception 'título baixado pelo extrato não ficou quitado';
    end if;

    -- A mesma linha não concilia de novo.
    begin
      perform fn_baixar_pelo_extrato(v_ext1, array[v_t1]);
      raise exception 'linha conciliada aceitou nova baixa';
    exception when raise_exception then
      if sqlerrm not like '%já está conciliada%' then raise; end if;
    end;

    -- Conciliação manual que não fecha é barrada no fim da transação.
    set constraints conciliacao_fecha_trg deferred;
    begin
      insert into conciliacao (extrato_item_id, baixa_id)
      select v_ext2, k.baixa_id from conciliacao k where k.extrato_item_id = v_ext1 limit 1;
      raise exception 'baixa conciliou duas vezes';
    exception when unique_violation then
      null;
    end;

    if has_function_privilege('anon', 'fn_baixar_pelo_extrato(uuid, uuid[])', 'execute')
       or has_function_privilege('anon', 'fn_sugestoes_extrato(uuid)', 'execute') then
      raise exception 'anon executa as funções da 9034';
    end if;

    raise exception '__ok_9034__';
  exception when raise_exception then
    if sqlerrm <> '__ok_9034__' then
      raise;
    end if;
  end;
end $$;
