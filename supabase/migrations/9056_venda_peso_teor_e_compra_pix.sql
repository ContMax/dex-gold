-- =====================================================================
-- Portal Financeiro — BPO Dex Gold
-- 9056_venda_peso_teor_e_compra_pix.sql — peso e teor na venda; compra em PIX
--
-- Faixa 9000–9999: território do cliente.
-- =====================================================================
--
-- Decidido em 30/10/2026:
--
--   · A venda passa a ter peso e teor por item, como a compra tem
--     (compra.peso_bruto_g, compra_item). Vêm da NF-e de saída: o teor da
--     descrição ("Joia de ouro 18k", "OURO 18K", "PRATA"); o peso da unidade
--     do item (GR/KG), do texto "(7 GR)" da descrição ou, quando o item é
--     "1 UN" (L'FEMME), do peso que o Bling copia do cadastro do produto para
--     a nota. As regras moram em supabase/functions/_shared/nfe/regras.ts.
--     Item sem peso fica nulo: nada aqui exige peso.
--   · Peso e teor podem ser gravados depois da venda confirmada (ou cancelada):
--     não mexem em valor nem em título. A trava dos itens (9016) passa a
--     deixar só essas duas colunas mudarem.
--   · As vendas de antes desta migration são completadas pela varredura do
--     Bling (bling-sincronizar), algumas por hora: fn_bling_vendas_a_completar
--     diz quais faltam, fn_bling_completar_venda grava. pesos_lidos_em marca
--     a venda já lida, achando peso ou não.
--   · Compra: o Bling da L'FEMME grava "01 – Dinheiro" em toda nota de
--     entrada, e a compra é paga por PIX. Dinheiro sozinho na nota passou a
--     entrar como PIX (_shared/nfe/xml.ts, formaDoTPag). Aqui, as compras já
--     importadas da nota em dinheiro viram PIX. A forma é só informativa:
--     não move título, baixa nem conta.
-- =====================================================================

-- ---------------------------------------------------------------------
-- Colunas
-- ---------------------------------------------------------------------
alter table venda_balcao_item
  add column if not exists peso_g  numeric(10,3) check (peso_g > 0),
  add column if not exists teor_id smallint references teor (id);

comment on column venda_balcao_item.peso_g is
  'Gramas do item, da NF-e ou do cadastro do produto no Bling (9056). Nulo quando a nota não diz.';
comment on column venda_balcao_item.teor_id is
  'Teor lido da descrição do item na NF-e (9056). Nulo quando a descrição não diz.';

alter table venda_balcao
  add column if not exists pesos_lidos_em timestamptz;

comment on column venda_balcao.pesos_lidos_em is
  'Quando peso e teor dos itens foram lidos da NF-e (9056). Nulo: a varredura do Bling ainda vai tentar.';

-- ---------------------------------------------------------------------
-- Trava dos itens: peso e teor podem mudar depois de confirmada
-- ---------------------------------------------------------------------
create or replace function fn_trg_venda_balcao_item_trava()
returns trigger
language plpgsql
set search_path = public, pg_temp
as $$
declare
  v_situacao text;
  v_numero   integer;
begin
  -- Só peso e teor: não mexem em valor nem no título, valem em qualquer situação.
  if tg_op = 'UPDATE'
     and new.venda_balcao_id = old.venda_balcao_id
     and new.descricao       = old.descricao
     and new.quantidade      = old.quantidade
     and new.valor_unitario  = old.valor_unitario then
    return new;
  end if;

  select situacao, numero into v_situacao, v_numero
  from venda_balcao
  where id = coalesce(new.venda_balcao_id, old.venda_balcao_id);

  if found and v_situacao <> 'rascunho' then
    raise exception 'Venda nº % não está mais em rascunho: os itens não podem mudar.', v_numero
      using errcode = 'check_violation';
  end if;

  if tg_op = 'DELETE' then
    return old;
  end if;
  return new;
end;
$$;

-- ---------------------------------------------------------------------
-- Importação da NF-e de saída, com peso e teor
-- ---------------------------------------------------------------------
-- Igual à 9032 (com a guarda de operador de produção), mais peso_g/teor_id por
-- item. Venda com peso em todos os itens já nasce lida; as outras a varredura
-- ainda tenta completar pelo cadastro do produto.
create or replace function fn_importar_venda_nfe(
  p_entidade uuid,
  p_cliente  jsonb,
  p_venda    jsonb,
  p_itens    jsonb
)
returns uuid
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_doc     text := nullif(regexp_replace(coalesce(p_cliente ->> 'documento', ''), '\D', '', 'g'), '');
  v_cliente uuid;
  v_venda   uuid;
  v_item    jsonb;
begin
  perform fn_exigir_operador();

  if jsonb_typeof(p_itens) <> 'array' or jsonb_array_length(p_itens) = 0 then
    raise exception 'A nota não tem itens para a venda.';
  end if;

  if v_doc is not null then
    select c.id into v_cliente from cliente c where c.documento = v_doc;
    if v_cliente is null then
      insert into cliente (tipo_pessoa, documento, nome, cep, logradouro, numero, complemento, bairro, cidade, uf)
      values (
        case when length(v_doc) = 14 then 'pj' else 'pf' end::tipo_pessoa,
        v_doc,
        coalesce(nullif(btrim(p_cliente ->> 'nome'), ''), 'Cliente ' || v_doc),
        nullif(p_cliente ->> 'cep', ''),
        nullif(p_cliente ->> 'logradouro', ''),
        nullif(p_cliente ->> 'numero', ''),
        nullif(p_cliente ->> 'complemento', ''),
        nullif(p_cliente ->> 'bairro', ''),
        nullif(p_cliente ->> 'cidade', ''),
        nullif(upper(p_cliente ->> 'uf'), '')
      )
      returning id into v_cliente;
    end if;
  end if;

  insert into venda_balcao (
    entidade_id, cliente_id, data, forma_recebimento, a_prazo, vencimento, desconto,
    nf_saida, nf_saida_chave, observacao, situacao, criado_por
  ) values (
    p_entidade,
    v_cliente,
    (p_venda ->> 'data')::date,
    coalesce(p_venda ->> 'forma_recebimento', 'outro'),
    coalesce((p_venda ->> 'a_prazo')::boolean, false),
    (p_venda ->> 'vencimento')::date,
    coalesce((p_venda ->> 'desconto')::numeric, 0),
    nullif(p_venda ->> 'nf_saida', ''),
    nullif(p_venda ->> 'nf_saida_chave', ''),
    nullif(p_venda ->> 'observacao', ''),
    'rascunho',
    auth.uid()
  )
  returning id into v_venda;

  for v_item in select * from jsonb_array_elements(p_itens) loop
    insert into venda_balcao_item (venda_balcao_id, descricao, quantidade, valor_unitario, peso_g, teor_id)
    values (
      v_venda, v_item ->> 'descricao', (v_item ->> 'quantidade')::numeric, (v_item ->> 'valor_unitario')::numeric,
      nullif((v_item ->> 'peso_g')::numeric, 0), (v_item ->> 'teor_id')::smallint
    );
  end loop;

  update venda_balcao
  set situacao = 'confirmada',
      pesos_lidos_em = case when not exists (
        select 1 from venda_balcao_item
        where venda_balcao_id = v_venda and peso_g is null and descricao <> 'Frete e acréscimos da NF-e'
      ) then now() end
  where id = v_venda;
  return v_venda;
end;
$$;

revoke all on function fn_importar_venda_nfe(uuid, jsonb, jsonb, jsonb) from public, anon;
grant execute on function fn_importar_venda_nfe(uuid, jsonb, jsonb, jsonb) to authenticated, service_role;

-- ---------------------------------------------------------------------
-- Completar as vendas já importadas (varredura do Bling)
-- ---------------------------------------------------------------------
create or replace function fn_bling_vendas_a_completar(p_entidade uuid, p_limite integer default 20)
returns table (venda_id uuid, chave text, bling_id bigint)
language sql
stable
security definer
set search_path = public, pg_temp
as $$
  select v.id, v.nf_saida_chave, b.bling_id
  from venda_balcao v
  left join lateral (
    select n.bling_id from integracao.bling_nota n
    where n.venda_balcao_id = v.id
    order by n.processada_em desc nulls last
    limit 1
  ) b on true
  where v.entidade_id = p_entidade
    and v.situacao = 'confirmada'
    and v.nf_saida_chave is not null
    and v.pesos_lidos_em is null
  order by v.data desc, v.id
  limit greatest(p_limite, 0);
$$;

revoke all on function fn_bling_vendas_a_completar(uuid, integer) from public, anon, authenticated;
grant execute on function fn_bling_vendas_a_completar(uuid, integer) to service_role;

-- Os itens da nota casam com os da venda por descrição e quantidade, na ordem:
-- foram gravados a partir da mesma nota. Só preenche o que está vazio.
create or replace function fn_bling_completar_venda(p_venda uuid, p_itens jsonb)
returns integer
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_n integer := 0;
begin
  with novos as (
    select e ->> 'descricao' as descricao,
           (e ->> 'quantidade')::numeric as quantidade,
           nullif((e ->> 'peso_g')::numeric, 0) as peso_g,
           (e ->> 'teor_id')::smallint as teor_id,
           row_number() over (partition by e ->> 'descricao', (e ->> 'quantidade')::numeric order by o) as k
    from jsonb_array_elements(coalesce(p_itens, '[]'::jsonb)) with ordinality as x(e, o)
  ),
  atuais as (
    select i.id, i.descricao, i.quantidade,
           row_number() over (partition by i.descricao, i.quantidade order by i.created_at, i.id) as k
    from venda_balcao_item i
    where i.venda_balcao_id = p_venda
  ),
  feitos as (
    update venda_balcao_item i
    set peso_g  = coalesce(i.peso_g, n.peso_g),
        teor_id = coalesce(i.teor_id, n.teor_id)
    from atuais a
    join novos n on n.descricao = a.descricao and n.quantidade = a.quantidade and n.k = a.k
    where i.id = a.id
      and ((i.peso_g is null and n.peso_g is not null) or (i.teor_id is null and n.teor_id is not null))
    returning i.id
  )
  select count(*) into v_n from feitos;

  update venda_balcao set pesos_lidos_em = now() where id = p_venda and pesos_lidos_em is null;
  return v_n;
end;
$$;

revoke all on function fn_bling_completar_venda(uuid, jsonb) from public, anon, authenticated;
grant execute on function fn_bling_completar_venda(uuid, jsonb) to service_role;

-- ---------------------------------------------------------------------
-- View: peso e teores da venda
-- ---------------------------------------------------------------------
-- Igual à 9016, com três colunas novas no fim. A linha de frete da importação
-- não tem peso nem teor e não conta como item sem peso.
create or replace view vw_venda_balcao
with (security_invoker = true) as
select
  v.id,
  v.numero,
  v.entidade_id,
  v.cliente_id,
  c.nome as cliente_nome,
  c.documento as cliente_documento,
  v.data,
  v.competencia,
  v.forma_recebimento,
  v.a_prazo,
  v.vencimento,
  v.conta_id,
  v.nf_saida,
  v.nf_saida_chave,
  v.observacao,
  v.situacao,
  v.cancelada_motivo,
  v.created_at,
  coalesce(it.qtd_itens, 0::bigint) as qtd_itens,
  it.resumo_itens,
  coalesce(it.bruto, 0::numeric) as total_bruto,
  v.desconto,
  round(coalesce(it.bruto, 0::numeric) - v.desconto, 2) as total,
  tl.id as lancamento_id,
  tl.situacao as titulo_situacao,
  tl.saldo as titulo_saldo,
  it.peso_g,
  it.teores,
  coalesce(it.itens_sem_peso, 0::bigint) as itens_sem_peso
from venda_balcao v
left join cliente c on c.id = v.cliente_id
left join lateral (
  select count(*) as qtd_itens,
         sum(i.valor_total) as bruto,
         string_agg(i.descricao, ', ' order by i.created_at) as resumo_itens,
         sum(i.peso_g) as peso_g,
         string_agg(distinct t.rotulo, ' + ') as teores,
         count(*) filter (where i.peso_g is null and i.descricao <> 'Frete e acréscimos da NF-e') as itens_sem_peso
  from venda_balcao_item i
  left join teor t on t.id = i.teor_id
  where i.venda_balcao_id = v.id
) it on true
left join lateral (
  select vl.id, vl.situacao, vl.saldo
  from lancamento l
  join vw_lancamento vl on vl.id = l.id
  where l.venda_balcao_id = v.id
  order by l.cancelado, l.created_at desc
  limit 1
) tl on true;

-- ---------------------------------------------------------------------
-- Compras importadas em dinheiro → PIX
-- ---------------------------------------------------------------------
update compra
set forma_pagamento = 'pix'
where forma_pagamento = 'dinheiro'
  and nf_entrada_chave is not null;

-- ---------------------------------------------------------------------
-- Verificação: desfeita pelo rollback do sub-bloco.
-- ---------------------------------------------------------------------
do $$
declare
  v_ent   uuid;
  v_venda uuid;
  v_velha uuid;
  v_item  uuid;
  v_n     integer;
  r       record;
begin
  begin
    insert into entidade (tipo, nome) values ('pj', '__verificacao_9056__') returning id into v_ent;

    -- importação com peso e teor; o frete não conta como item sem peso
    v_venda := fn_importar_venda_nfe(v_ent, null,
      jsonb_build_object('data', current_date, 'nf_saida', '560', 'nf_saida_chave', '43261099999999000191550010000005601000005605'),
      '[{"descricao":"Joia de ouro 18k","quantidade":1,"valor_unitario":900,"peso_g":7.5,"teor_id":18},
        {"descricao":"Frete e acréscimos da NF-e","quantidade":1,"valor_unitario":20,"peso_g":null,"teor_id":null}]'::jsonb);
    select * into r from vw_venda_balcao where id = v_venda;
    if r.situacao <> 'confirmada' then raise exception 'venda de teste ficou %', r.situacao; end if;
    if r.peso_g <> 7.5 or r.teores <> '18k' or r.itens_sem_peso <> 0 then
      raise exception 'view: peso %, teores %, sem peso %', r.peso_g, r.teores, r.itens_sem_peso;
    end if;
    if (select pesos_lidos_em from venda_balcao where id = v_venda) is null then
      raise exception 'venda com peso em todos os itens não nasceu lida';
    end if;

    -- venda antiga sem peso: entra na fila, é completada e sai da fila
    v_velha := fn_importar_venda_nfe(v_ent, null,
      jsonb_build_object('data', current_date - 1, 'nf_saida', '561', 'nf_saida_chave', '43261099999999000191550010000005611000005610'),
      '[{"descricao":"Joia de ouro 18k","quantidade":1,"valor_unitario":500},
        {"descricao":"Joia de ouro 18k","quantidade":1,"valor_unitario":600}]'::jsonb);
    if not exists (select 1 from fn_bling_vendas_a_completar(v_ent) where venda_id = v_velha) then
      raise exception 'venda sem peso não entrou na fila';
    end if;
    if exists (select 1 from fn_bling_vendas_a_completar(v_ent) where venda_id = v_venda) then
      raise exception 'venda já lida voltou para a fila';
    end if;
    v_n := fn_bling_completar_venda(v_velha,
      '[{"descricao":"Joia de ouro 18k","quantidade":1,"peso_g":3,"teor_id":18},
        {"descricao":"Joia de ouro 18k","quantidade":1,"peso_g":4,"teor_id":18}]'::jsonb);
    if v_n <> 2 then raise exception 'completar gravou % itens', v_n; end if;
    if (select peso_g from vw_venda_balcao where id = v_velha) <> 7 then raise exception 'peso completado não fecha'; end if;
    if exists (select 1 from fn_bling_vendas_a_completar(v_ent) where venda_id = v_velha) then
      raise exception 'venda completada continua na fila';
    end if;

    -- depois de confirmada, valor continua travado
    select id into v_item from venda_balcao_item where venda_balcao_id = v_velha limit 1;
    begin
      update venda_balcao_item set valor_unitario = 1 where id = v_item;
      raise exception 'valor do item mudou em venda confirmada';
    exception when check_violation then null;
    end;

    if has_function_privilege('authenticated', 'fn_bling_completar_venda(uuid, jsonb)', 'execute')
       or has_function_privilege('anon', 'fn_bling_vendas_a_completar(uuid, integer)', 'execute') then
      raise exception 'funções da varredura alcançáveis fora da service_role';
    end if;

    if exists (select 1 from compra where forma_pagamento = 'dinheiro' and nf_entrada_chave is not null) then
      raise exception 'sobrou compra importada em dinheiro';
    end if;

    raise exception '__ok_9056__';
  exception when raise_exception then
    if sqlerrm <> '__ok_9056__' then
      raise;
    end if;
  end;
end $$;
