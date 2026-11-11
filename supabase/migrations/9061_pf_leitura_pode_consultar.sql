-- =====================================================================
-- Portal Financeiro — BPO Dex Gold
-- 9061_pf_leitura_pode_consultar.sql — corrige a guarda das leituras da 9059
--
-- Faixa 9000–9999: território do cliente.
-- =====================================================================
--
-- fn_categorizar_extrato e fn_pf_resumo rodam como quem chama (security
-- invoker): o RLS das tabelas já filtra. A guarda fn_pode_ler() não serve
-- aqui, porque ela só é executável dentro de função security definer — o
-- usuário logado recebia "permission denied for function fn_pode_ler".
-- Troca por pode_consultar() (admin, operador, dono), que é a mesma regra
-- do RLS de lancamento/baixa/extrato_item.
-- =====================================================================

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
  if not pode_consultar() then return; end if;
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

create or replace function fn_pf_resumo(p_entidade uuid, p_de date, p_ate date)
returns jsonb
language plpgsql
stable
set search_path = public, pg_temp
as $$
declare
  v jsonb;
begin
  if not pode_consultar() then return null; end if;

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
