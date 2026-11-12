-- =====================================================================
-- Portal Financeiro — BPO Dex Gold
-- 9059_pf_gastos.sql — gastos da pessoa física por categoria e contas fixas
--
-- Faixa 9000–9999: território do cliente.
-- =====================================================================
--
-- A PF (Gabriel, Laura) não precisa de aging nem de saldo: o saldo nunca
-- fica certo sem todos os extratos, e a pergunta é outra — quanto entrou,
-- quanto saiu e com o quê. Esta migration dá a base para isso:
--
--   1. categoria.escopo ('pj' | 'pf' | 'ambos') e a árvore da PF:
--      6 Entradas PF (por origem) e 7 Gastos PF.
--   2. categoria_regra: "trecho do extrato → categoria", para sugerir a
--      categoria de cada linha. Só sugere: quem grava é o operador.
--   3. fn_categorizar_extrato (leitura): para cada linha pendente da conta,
--      a sugestão de conciliação (fn_sugestoes_extrato), a conta fixa em
--      aberto que bate, e a categoria pela regra.
--   4. fn_lancar_pelo_extrato (escrita): cada linha vira lançamento + baixa +
--      conciliação, numa transação. Se o operador apontou a conta fixa, baixa
--      ela (ajustando o valor, porque luz e água mudam todo mês).
--   5. lancamento_modelo: conta fixa mensal, no desenho da demanda_modelo
--      (9048). Gera o título do mês corrente e do seguinte; o OFX só confirma.
--   6. fn_pf_resumo (leitura): entrou, saiu, por categoria, o que falta
--      classificar e até quando cada conta tem extrato.
--   7. Os 22 lançamentos PF que estavam em "2 Custos e despesas" vão para a
--      categoria PF certa.
--
-- Nada aqui grava saldo. Entrou/saiu são somas de baixa no período.
-- =====================================================================

-- ---------------------------------------------------------------------
-- 1. Categorias da PF
-- ---------------------------------------------------------------------

alter table categoria
  add column if not exists escopo text not null default 'pj'
    constraint categoria_escopo check (escopo in ('pj', 'pf', 'ambos'));

comment on column categoria.escopo is
  'Para que tipo de entidade a categoria aparece (9059). Transferências servem às duas.';

update categoria set escopo = 'ambos' where codigo in ('3', '3.3', '3.4');

insert into categoria (codigo, nome, natureza, operacional, escopo) values
  ('6',    'Entradas PF',          'receber', true, 'pf'),
  ('6.1',  'Retirada Dex Gold',    'receber', true, 'pf'),
  ('6.2',  'Retirada L''FEMME',    'receber', true, 'pf'),
  ('6.9',  'Outras entradas',      'receber', true, 'pf'),
  ('7',    'Gastos PF',            'pagar',   true, 'pf'),
  ('7.1',  'Igreja e doações',     'pagar',   true, 'pf'),
  ('7.2',  'Moradia',              'pagar',   true, 'pf'),
  ('7.3',  'Alimentação',          'pagar',   true, 'pf'),
  ('7.4',  'Carro',                'pagar',   true, 'pf'),
  ('7.5',  'Saúde',                'pagar',   true, 'pf'),
  ('7.6',  'Funcionários da casa', 'pagar',   true, 'pf'),
  ('7.7',  'Laura',                'pagar',   true, 'pf'),
  ('7.8',  'Cartão de crédito',    'pagar',   true, 'pf'),
  ('7.9',  'Outros',               'pagar',   true, 'pf'),
  ('7.99', 'Não identificado',     'pagar',   true, 'pf')
on conflict (codigo) do nothing;

update categoria c set pai_id = p.id
from categoria p
where c.pai_id is null and c.codigo like '_._%' and p.codigo = split_part(c.codigo, '.', 1)
  and c.codigo ~ '^[67]\.';

-- ---------------------------------------------------------------------
-- 2. Regras de reconhecimento
-- ---------------------------------------------------------------------

create table categoria_regra (
  id           uuid primary key default gen_random_uuid(),
  entidade_id  uuid references entidade (id) on delete restrict,  -- null = toda PF
  padrao       text not null,
  categoria_id uuid not null references categoria (id) on delete restrict,
  prioridade   smallint not null default 100,
  ativa        boolean not null default true,
  criado_por   uuid references usuario (id) on delete restrict default auth.uid(),
  created_at   timestamptz not null default now(),
  constraint categoria_regra_padrao check (length(btrim(padrao)) >= 3)
);

comment on table categoria_regra is
  'Trecho do extrato (sem acento, maiúsculo) → categoria sugerida (9059). Menor prioridade ganha. Só sugere.';

create unique index categoria_regra_uk
  on categoria_regra (coalesce(entidade_id, '00000000-0000-0000-0000-000000000000'::uuid), padrao, categoria_id);

-- O padrão é guardado normalizado, para a comparação ser simples.
create or replace function fn_trg_categoria_regra_normaliza()
returns trigger
language plpgsql
set search_path = public, pg_temp
as $$
begin
  new.padrao := upper(immutable_unaccent(btrim(new.padrao)));
  return new;
end;
$$;

revoke execute on function fn_trg_categoria_regra_normaliza() from public, anon, authenticated;

create trigger categoria_regra_normaliza before insert or update of padrao on categoria_regra
  for each row execute function fn_trg_categoria_regra_normaliza();

alter table categoria_regra enable row level security;
create policy categoria_regra_sel on categoria_regra for select using (pode_operar());
create policy categoria_regra_ins on categoria_regra for insert with check (pode_operar());
create policy categoria_regra_upd on categoria_regra for update using (pode_operar()) with check (pode_operar());

-- Categoria sugerida para um texto de extrato: a regra de menor prioridade e,
-- no empate, o padrão mais longo (o mais específico).
create or replace function fn_regra_categoria(p_entidade uuid, p_texto text, p_natureza natureza_lancamento)
returns uuid
language sql
stable
set search_path = public, pg_temp
as $$
  select r.categoria_id
  from categoria_regra r
  join categoria c on c.id = r.categoria_id
  where r.ativa and c.ativa
    and c.natureza = p_natureza
    and (r.entidade_id is null or r.entidade_id = p_entidade)
    and upper(immutable_unaccent(coalesce(p_texto, ''))) like '%' || r.padrao || '%'
  order by r.prioridade, (r.entidade_id is null), length(r.padrao) desc
  limit 1;
$$;

revoke execute on function fn_regra_categoria(uuid, text, natureza_lancamento) from public, anon;
grant execute on function fn_regra_categoria(uuid, text, natureza_lancamento) to authenticated, service_role;

-- Regras iniciais. Só o que é inequívoco no extrato; o resto o operador
-- classifica e, se quiser, transforma em regra pela tela.
insert into categoria_regra (entidade_id, padrao, categoria_id, prioridade)
select null, x.padrao, c.id, x.prio
from (values
  ('DEX GOLD COMERCIO',             '6.1', 50),
  ('FEMME JOIAS',                   '6.2', 50),
  ('PAGAMENTO DE FATURA',           '7.8', 100),
  ('BOLETO EFETUADO BANRISUL',      '7.8', 100),
  ('BOLETO EFETUADO - BANRISUL',    '7.8', 100),
  ('ITAU UNIBANCO',                 '7.8', 100),
  ('REALIZE SOCIEDADE DE CREDITO',  '7.8', 100),
  ('AUXILIADORA PREDIAL',           '7.2', 100),
  ('MELNICK EVEN',                  '7.2', 100),
  ('CORSAN',                        '7.2', 100),
  ('RGE SUL',                       '7.2', 100),
  ('COMPANHIA ESTADUAL DE DISTRIBUICAO', '7.2', 100),
  ('IFOOD',                         '7.3', 100),
  ('DETRAN',                        '7.4', 100),
  ('FARMA',                         '7.5', 100),
  ('CLINICA MEDICA',                '7.5', 100),
  ('DOCUMENTO DE ARRECAD',          '7.6', 100)
) as x(padrao, codigo, prio)
join categoria c on c.codigo = x.codigo
on conflict do nothing;

-- Por entidade PF: o próprio nome é transferência entre contas (as duas
-- direções), e o nome do cônjuge PF que é sócio da outra empresa é a categoria
-- "Laura". Montado pelos cadastros, não por texto fixo.
insert into categoria_regra (entidade_id, padrao, categoria_id, prioridade)
select e.id, e.nome, c.id, 10
from entidade e
join categoria c on c.codigo in ('3.3', '3.4')
where e.tipo = 'pf'
on conflict do nothing;

insert into categoria_regra (entidade_id, padrao, categoria_id, prioridade)
select g.id, l.nome, c.id, 20
from entidade g
join entidade l on l.tipo = 'pf' and l.id <> g.id and l.documento = '82478449072'
join categoria c on c.codigo = '7.7'
where g.tipo = 'pf'
on conflict do nothing;

-- ---------------------------------------------------------------------
-- 3. Contas fixas
-- ---------------------------------------------------------------------

create table lancamento_modelo (
  id             uuid primary key default gen_random_uuid(),
  entidade_id    uuid not null references entidade (id) on delete restrict,
  descricao      text not null,
  categoria_id   uuid not null references categoria (id) on delete restrict,
  valor_previsto numeric(14,2) not null check (valor_previsto > 0),
  valor_variavel boolean not null default false,
  dia            smallint not null check (dia between 1 and 31),
  conta_id       uuid references conta (id) on delete restrict,
  padrao         text,            -- trecho do extrato que reconhece o pagamento
  ativo          boolean not null default true,
  criado_por     uuid references usuario (id) on delete restrict default auth.uid(),
  created_at     timestamptz not null default now(),
  updated_at     timestamptz not null default now(),
  constraint lancamento_modelo_descricao check (btrim(descricao) <> '')
);

comment on table lancamento_modelo is
  'Conta fixa mensal (9059). Gera um título por mês via fn_gerar_lancamentos_fixos; o extrato confirma o pagamento. Não se apaga: desativa.';

create trigger lancamento_modelo_touch before update on lancamento_modelo
  for each row execute function fn_touch_updated_at();

alter table lancamento
  add column if not exists modelo_id uuid references lancamento_modelo (id) on delete restrict,
  add constraint lancamento_modelo_mes_unico unique (modelo_id, competencia);

create index if not exists lancamento_modelo_idx on lancamento (modelo_id) where modelo_id is not null;

create or replace function fn_trg_lancamento_modelo_regras()
returns trigger
language plpgsql
security definer
set search_path = public, pg_temp
as $$
begin
  if tg_op = 'INSERT' then
    if auth.uid() is not null then new.criado_por := auth.uid(); end if;
  else
    new.criado_por := old.criado_por;
    new.created_at := old.created_at;
    if new.entidade_id <> old.entidade_id then
      raise exception 'A conta fixa não muda de entidade. Desative e crie outra.';
    end if;
  end if;

  new.descricao := btrim(new.descricao);
  new.padrao := nullif(upper(immutable_unaccent(btrim(coalesce(new.padrao, '')))), '');

  if new.conta_id is not null and not exists (
    select 1 from conta where id = new.conta_id and entidade_id = new.entidade_id
  ) then
    raise exception 'A conta escolhida é de outra entidade.';
  end if;

  return new;
end;
$$;

revoke execute on function fn_trg_lancamento_modelo_regras() from public, anon, authenticated;

create trigger lancamento_modelo_regras before insert or update on lancamento_modelo
  for each row execute function fn_trg_lancamento_modelo_regras();

-- Gera o título do mês de cada modelo ativo. Idempotente.
create or replace function fn_gerar_lancamentos_fixos(p_competencia date default null, p_modelo uuid default null)
returns integer
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_mes date := date_trunc('month', coalesce(p_competencia, fn_hoje_brasilia()))::date;
  v_qtd integer;
begin
  perform fn_exigir_operador();

  insert into lancamento (entidade_id, natureza, categoria_id, descricao, emissao, vencimento,
                          competencia, valor, conta_prevista_id, modelo_id, criado_por)
  select m.entidade_id, c.natureza, m.categoria_id, m.descricao, fn_hoje_brasilia(),
         fn_prazo_modelo(v_mes, m.dia, false), v_mes, m.valor_previsto, m.conta_id, m.id, m.criado_por
  from lancamento_modelo m
  join categoria c on c.id = m.categoria_id
  where m.ativo
    and (p_modelo is null or m.id = p_modelo)
  on conflict (modelo_id, competencia) do nothing;

  get diagnostics v_qtd = row_count;
  return v_qtd;
end;
$$;

comment on function fn_gerar_lancamentos_fixos is
  'Cria o título do mês de cada conta fixa ativa (9059). Idempotente. Sem competência, usa o mês corrente de Brasília.';

revoke execute on function fn_gerar_lancamentos_fixos(date, uuid) from public, anon;
grant execute on function fn_gerar_lancamentos_fixos(date, uuid) to authenticated, service_role;

-- Ao criar, reativar ou mudar: gera o mês corrente e o seguinte, e leva a
-- mudança aos títulos futuros que ainda não têm baixa. Ao desativar, cancela
-- esses títulos futuros.
create or replace function fn_trg_lancamento_modelo_gerar()
returns trigger
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_hoje date := fn_hoje_brasilia();
begin
  if tg_op = 'UPDATE' then
    if old.ativo and not new.ativo then
      update lancamento l set cancelado = true, cancelado_motivo = 'Conta fixa desativada'
      where l.modelo_id = new.id and not l.cancelado and l.vencimento >= v_hoje
        and not exists (select 1 from baixa b where b.lancamento_id = l.id);
      return new;
    end if;

    if new.ativo and (new.descricao, new.categoria_id, new.valor_previsto, new.dia, new.conta_id)
                     is distinct from (old.descricao, old.categoria_id, old.valor_previsto, old.dia, old.conta_id) then
      update lancamento l
      set descricao = new.descricao,
          categoria_id = new.categoria_id,
          valor = new.valor_previsto,
          vencimento = fn_prazo_modelo(l.competencia, new.dia, false),
          conta_prevista_id = new.conta_id
      where l.modelo_id = new.id and not l.cancelado and l.vencimento >= v_hoje
        and not exists (select 1 from baixa b where b.lancamento_id = l.id);
    end if;
  end if;

  if new.ativo then
    perform fn_gerar_lancamentos_fixos(v_hoje, new.id);
    perform fn_gerar_lancamentos_fixos((date_trunc('month', v_hoje) + interval '1 month')::date, new.id);
  end if;
  return new;
end;
$$;

revoke execute on function fn_trg_lancamento_modelo_gerar() from public, anon, authenticated;

create trigger lancamento_modelo_gerar after insert or update on lancamento_modelo
  for each row execute function fn_trg_lancamento_modelo_gerar();

alter table lancamento_modelo enable row level security;
create policy lancamento_modelo_sel on lancamento_modelo for select using (pode_consultar());
create policy lancamento_modelo_ins on lancamento_modelo for insert with check (pode_operar());
create policy lancamento_modelo_upd on lancamento_modelo for update using (pode_operar()) with check (pode_operar());

-- Categoria do modelo tem de ser da natureza certa e ativa: conferido aqui,
-- porque o insert do título roda como dono da função e não passa pelo
-- trigger de lançamento manual.
create or replace function fn_trg_lancamento_modelo_categoria()
returns trigger
language plpgsql
set search_path = public, pg_temp
as $$
begin
  if not exists (select 1 from categoria where id = new.categoria_id and ativa) then
    raise exception 'Categoria inativa ou inexistente.';
  end if;
  return new;
end;
$$;

revoke execute on function fn_trg_lancamento_modelo_categoria() from public, anon, authenticated;

create trigger lancamento_modelo_categoria before insert or update of categoria_id on lancamento_modelo
  for each row execute function fn_trg_lancamento_modelo_categoria();

create extension if not exists pg_cron with schema pg_catalog;

-- 06:10 de Brasília: mês corrente e o seguinte.
select cron.unschedule(jobid) from cron.job where jobname = 'lancamentos-fixos';
select cron.schedule('lancamentos-fixos', '10 9 * * *',
  $$select public.fn_gerar_lancamentos_fixos(); select public.fn_gerar_lancamentos_fixos((date_trunc('month', now() at time zone 'America/Sao_Paulo') + interval '1 month')::date);$$);

-- ---------------------------------------------------------------------
-- 4. Sugestão por linha do extrato (leitura)
-- ---------------------------------------------------------------------

create or replace function fn_categorizar_extrato(p_conta uuid)
returns table (
  extrato_item_id uuid,
  data            date,
  valor           numeric,
  texto           text,
  natureza        natureza_lancamento,
  categoria_id    uuid,           -- pela regra
  fixa_id         uuid,           -- conta fixa em aberto que bate
  fixa_descricao  text,
  sugestao_tipo   text,           -- 'baixa' | 'titulos' (fn_sugestoes_extrato)
  sugestao_ids    uuid[],
  sugestao_texto  text,
  sugestao_confianca text
)
language plpgsql
set search_path = public, pg_temp
as $$
#variable_conflict use_column
declare
  v_ent uuid;
begin
  if not fn_pode_ler() then return; end if;
  select c.entidade_id into v_ent from conta c where c.id = p_conta;
  if v_ent is null then return; end if;

  return query
  with sug as (select * from fn_sugestoes_extrato(p_conta))
  select ep.extrato_item_id,
         ep.data,
         ep.valor,
         nullif(btrim(coalesce(ep.memo, '') || case when ep.descricao is not null and ep.descricao <> coalesce(ep.memo, '') then ' ' || ep.descricao else '' end), ''),
         ep.natureza_esperada,
         fn_regra_categoria(v_ent, coalesce(ep.descricao, '') || ' ' || coalesce(ep.memo, ''), ep.natureza_esperada),
         fx.id,
         fx.descricao,
         s.tipo,
         s.ids,
         s.descricao,
         s.confianca
  from vw_extrato_pendente ep
  left join sug s on s.extrato_item_id = ep.extrato_item_id
  left join lateral (
    -- Conta fixa em aberto, mesma natureza, vencimento a até 10 dias; reconhecida
    -- pelo padrão do modelo ou, sem padrão, pelo valor (até 30% de diferença).
    select l.id, l.descricao
    from lancamento l
    join lancamento_modelo m on m.id = l.modelo_id
    where l.entidade_id = v_ent and not l.cancelado
      and l.natureza = ep.natureza_esperada
      and abs(l.vencimento - ep.data) <= 10
      and not exists (select 1 from baixa b where b.lancamento_id = l.id)
      and (
        (m.padrao is not null and upper(immutable_unaccent(coalesce(ep.descricao, '') || ' ' || coalesce(ep.memo, ''))) like '%' || m.padrao || '%')
        or (m.padrao is null and abs(l.valor - abs(ep.valor)) <= l.valor * 0.3)
      )
    order by (m.padrao is null), abs(l.valor - abs(ep.valor)), abs(l.vencimento - ep.data)
    limit 1
  ) fx on s.tipo is null
  where ep.conta_id = p_conta
  order by ep.data, ep.valor;
end;
$$;

comment on function fn_categorizar_extrato is
  'Linhas pendentes da conta com a categoria sugerida pela regra, a conta fixa que bate e a sugestão de conciliação (9059). Só lê.';

revoke execute on function fn_categorizar_extrato(uuid) from public, anon;
grant execute on function fn_categorizar_extrato(uuid) to authenticated, service_role;

-- ---------------------------------------------------------------------
-- 5. Lançar pelo extrato (escrita)
-- ---------------------------------------------------------------------
--
-- p_itens: [{ "extrato_item_id": uuid,
--             "categoria_id": uuid,          -- lançamento novo
--             "lancamento_id": uuid,         -- ou: título em aberto (conta fixa)
--             "regra": "TRECHO" }]           -- opcional: vira categoria_regra

create or replace function fn_lancar_pelo_extrato(p_itens jsonb)
returns integer
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  it      jsonb;
  e       record;
  l       record;
  v_cat   record;
  v_lanc  uuid;
  v_baixa uuid;
  v_user  uuid := auth.uid();
  v_texto text;
  v_n     integer := 0;
begin
  perform fn_exigir_operador();

  if jsonb_typeof(p_itens) <> 'array' or jsonb_array_length(p_itens) = 0 then
    raise exception 'Nenhuma linha escolhida.';
  end if;

  for it in select * from jsonb_array_elements(p_itens) loop
    select * into e from fn_extrato_para_conciliar((it ->> 'extrato_item_id')::uuid);

    select coalesce(nullif(btrim(ei.memo), ''), nullif(btrim(ei.descricao), ''), 'Extrato') into v_texto
    from extrato_item ei where ei.id = (it ->> 'extrato_item_id')::uuid;

    if it ? 'lancamento_id' and nullif(it ->> 'lancamento_id', '') is not null then
      perform 1 from lancamento where id = (it ->> 'lancamento_id')::uuid for update;
      select v.*, lc.modelo_id into l
      from vw_lancamento v join lancamento lc on lc.id = v.id
      where v.id = (it ->> 'lancamento_id')::uuid;

      if not found then raise exception 'Título não encontrado.'; end if;
      if l.entidade_id <> e.entidade_id then
        raise exception 'O título "%" é de outra entidade.', l.descricao;
      end if;
      if l.natureza <> e.natureza then
        raise exception 'O título "%" é a %, e a linha do extrato é %.', l.descricao, l.natureza,
          case when e.natureza = 'receber' then 'uma entrada' else 'uma saída' end;
      end if;
      if l.situacao not in ('aberto', 'parcial', 'vencido', 'parcial_vencido') or l.saldo <= 0 then
        raise exception 'O título "%" não está em aberto.', l.descricao;
      end if;

      if abs(l.saldo - e.valor) > 0.005 then
        if l.modelo_id is null then
          raise exception 'O título "%" tem saldo de % e a linha do extrato é %.',
            l.descricao, fn_brl(l.saldo), fn_brl(e.valor);
        end if;
        -- Conta fixa de valor variável: o valor do mês é o que foi pago.
        update lancamento set valor = l.valor - l.saldo + e.valor where id = l.id;
      end if;
      v_lanc := l.id;
    else
      select c.id, c.natureza, c.ativa, c.codigo, c.nome into v_cat
      from categoria c where c.id = (it ->> 'categoria_id')::uuid;

      if v_cat.id is null then raise exception 'Escolha a categoria de "%".', v_texto; end if;
      if not v_cat.ativa then raise exception 'A categoria % está inativa.', v_cat.nome; end if;
      if v_cat.natureza <> e.natureza then
        raise exception 'A categoria % · % é de %, e "%" é %.', v_cat.codigo, v_cat.nome,
          case v_cat.natureza when 'pagar' then 'saída' else 'entrada' end, v_texto,
          case e.natureza when 'pagar' then 'uma saída' else 'uma entrada' end;
      end if;

      insert into lancamento (entidade_id, natureza, categoria_id, descricao, emissao, vencimento,
                              competencia, valor, conta_prevista_id, criado_por)
      values (e.entidade_id, e.natureza, v_cat.id, left(v_texto, 200), e.data, e.data,
              date_trunc('month', e.data)::date, e.valor, e.conta_id, v_user)
      returning id into v_lanc;

      if nullif(btrim(it ->> 'regra'), '') is not null then
        insert into categoria_regra (entidade_id, padrao, categoria_id, criado_por)
        values (e.entidade_id, it ->> 'regra', v_cat.id, v_user)
        on conflict do nothing;
      end if;
    end if;

    insert into baixa (lancamento_id, conta_id, data, valor, observacao, criado_por)
    values (v_lanc, e.conta_id, e.data, e.valor, 'Lançado pelo extrato', v_user)
    returning id into v_baixa;

    insert into conciliacao (extrato_item_id, baixa_id, automatica, conciliado_por)
    values ((it ->> 'extrato_item_id')::uuid, v_baixa, false, v_user);

    v_n := v_n + 1;
  end loop;

  return v_n;
end;
$$;

comment on function fn_lancar_pelo_extrato is
  'Cada linha do extrato vira lançamento + baixa + conciliação, ou baixa a conta fixa apontada (9059).';

revoke all on function fn_lancar_pelo_extrato(jsonb) from public, anon;
grant execute on function fn_lancar_pelo_extrato(jsonb) to authenticated, service_role;

-- ---------------------------------------------------------------------
-- 6. Resumo da PF (leitura)
-- ---------------------------------------------------------------------
--
-- Entrou/saiu = baixas no período, sem as transferências entre contas
-- próprias (3.3/3.4), que não são nem ganho nem gasto.

create or replace function fn_pf_resumo(p_entidade uuid, p_de date, p_ate date)
returns jsonb
language plpgsql
stable
set search_path = public, pg_temp
as $$
declare
  v jsonb;
begin
  if not fn_pode_ler() then return null; end if;

  with mov as (
    select l.natureza, l.categoria_id as cat_id, b.valor
    from baixa b
    join lancamento l on l.id = b.lancamento_id
    join conta ct on ct.id = b.conta_id
    left join categoria c on c.id = l.categoria_id
    where l.entidade_id = p_entidade and not l.cancelado
      and b.data between p_de and p_ate
      and b.data >= ct.data_inicial
      and coalesce(c.codigo, '') not in ('3.3', '3.4')
  ),
  transf as (
    select l.natureza, sum(b.valor) as total
    from baixa b
    join lancamento l on l.id = b.lancamento_id
    join conta ct on ct.id = b.conta_id
    join categoria c on c.id = l.categoria_id
    where l.entidade_id = p_entidade and not l.cancelado
      and b.data between p_de and p_ate and b.data >= ct.data_inicial
      and c.codigo in ('3.3', '3.4')
    group by 1
  ),
  pend as (
    select ep.natureza_esperada as natureza, count(*) as qtd, sum(abs(ep.valor)) as total
    from vw_extrato_pendente ep
    where ep.entidade_id = p_entidade and ep.data between p_de and p_ate
    group by 1
  )
  select jsonb_build_object(
    'entrou', coalesce((select sum(valor) from mov where natureza = 'receber'), 0),
    'saiu',   coalesce((select sum(valor) from mov where natureza = 'pagar'), 0),
    'entre_contas_entrou', coalesce((select total from transf where natureza = 'receber'), 0),
    'entre_contas_saiu',   coalesce((select total from transf where natureza = 'pagar'), 0),
    'a_classificar', jsonb_build_object(
      'entradas_qtd', coalesce((select qtd from pend where natureza = 'receber'), 0),
      'entradas',     coalesce((select total from pend where natureza = 'receber'), 0),
      'saidas_qtd',   coalesce((select qtd from pend where natureza = 'pagar'), 0),
      'saidas',       coalesce((select total from pend where natureza = 'pagar'), 0)
    ),
    'categorias', coalesce((
      select jsonb_agg(jsonb_build_object(
               'categoria_id', c.id, 'codigo', c.codigo, 'nome', c.nome,
               'natureza', m.natureza, 'total', m.total, 'qtd', m.qtd)
             order by m.natureza, m.total desc)
      from (select cat_id, natureza, sum(valor) as total, count(*) as qtd from mov group by 1, 2) m
      left join categoria c on c.id = m.cat_id
    ), '[]'::jsonb),
    'contas', coalesce((
      select jsonb_agg(jsonb_build_object(
               'conta_id', ct.id, 'nome', ct.nome,
               'extrato_ate', (select max(ei.data) from extrato_item ei where ei.conta_id = ct.id))
             order by ct.nome)
      from conta ct where ct.entidade_id = p_entidade and ct.ativa
    ), '[]'::jsonb)
  ) into v;

  return v;
end;
$$;

comment on function fn_pf_resumo is
  'Entrou, saiu (sem transferência entre contas próprias), por categoria, o que falta classificar e até quando cada conta tem extrato (9059).';

revoke execute on function fn_pf_resumo(uuid, date, date) from public, anon;
grant execute on function fn_pf_resumo(uuid, date, date) to authenticated, service_role;

-- ---------------------------------------------------------------------
-- 7. Os lançamentos PF que estavam em "2 Custos e despesas"
-- ---------------------------------------------------------------------

update lancamento l
set categoria_id = c.id
from entidade e, (values
  ('FATURA ITAÚ',                      '7.8'),
  ('CARTÃO DE CRÉDITO BANRISUL',       '7.8'),
  ('CLINICA MEDICA TELICHEVESKY LTDA', '7.5'),
  ('DAE - DOMÉSTICA',                  '7.6'),
  ('FUNCIONÁRIOS DA CASA',             '7.6'),
  ('INSS/FGTS',                        '7.6'),
  ('ESTACIONAMENTO',                   '7.4'),
  ('COMBUSTÍVEL',                      '7.4'),
  ('PORTO SEGURO / CARRO',             '7.4'),
  ('SEGURO CARRO',                     '7.4'),
  ('BOLETO AUXILIADORA PREDIAL',       '7.2'),
  ('CORSAN',                           '7.2'),
  ('CLARO VO',                         '7.2'),
  ('VIVO CANOAS',                      '7.2'),
  ('INTERNET',                         '7.2'),
  ('CEE POA',                          '7.2'),
  ('LUZ CANOAS',                       '7.2'),
  ('PETS',                             '7.9'),
  ('COMPRAS VESTUÁRIO',                '7.9'),
  ('CUIDADOS PESSOAIS',                '7.9'),
  ('SEGURO ALLIANZ',                   '7.9')
) as m(descricao, codigo)
join categoria c on c.codigo = m.codigo
where e.id = l.entidade_id and e.tipo = 'pf'
  and l.descricao = m.descricao
  and l.categoria_id = (select id from categoria where codigo = '2');
