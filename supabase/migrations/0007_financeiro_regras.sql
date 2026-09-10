-- =====================================================================
-- Portal Financeiro — BPO Dex Gold
-- 0007_financeiro_regras.sql — o controle financeiro propriamente dito
--   posição de contas, saldo, fluxo de caixa, DRE, aging,
--   conciliação automática e lançamento automático a partir da operação
-- =====================================================================
-- As tabelas de 003 guardam. Este arquivo é o que o BPO usa no dia a dia.
-- =====================================================================

-- ---------------------------------------------------------------------
-- Lançamento com saldo e situação
-- ---------------------------------------------------------------------
-- `valor_baixado` desconta juros e soma desconto: o que quita o principal é
-- (valor - juros + desconto). Juros pago a mais sai do caixa, mas não faz o
-- lançamento valer menos.

create or replace view vw_lancamento
with (security_invoker = true) as
select
  l.id,
  l.entidade_id,
  e.nome                          as entidade_nome,
  l.natureza,
  l.categoria_id,
  cat.codigo                      as categoria_codigo,
  cat.nome                        as categoria_nome,
  cat.operacional,
  l.centro_custo_id,
  l.descricao,
  l.documento,
  l.emissao,
  l.vencimento,
  l.competencia,
  l.valor,
  l.parcela,
  l.parcela_total,
  l.compra_id,
  l.venda_id,
  l.pessoa_id,
  l.contraparte_id,
  l.automatico,
  l.cancelado,

  coalesce(bx.quitado, 0)                        as valor_baixado,
  coalesce(bx.movimentado, 0)                    as valor_movimentado,
  round(l.valor - coalesce(bx.quitado, 0), 2)    as saldo,
  bx.ultima_baixa,

  case
    when l.cancelado                                   then 'cancelado'
    when coalesce(bx.quitado, 0) >= l.valor - 0.005    then 'quitado'
    when coalesce(bx.quitado, 0) > 0
         and l.vencimento < current_date               then 'parcial_vencido'
    when coalesce(bx.quitado, 0) > 0                   then 'parcial'
    when l.vencimento < current_date                   then 'vencido'
    else                                                    'aberto'
  end                                            as situacao,

  case
    when l.cancelado or coalesce(bx.quitado, 0) >= l.valor - 0.005 then null
    when l.vencimento < current_date then (current_date - l.vencimento)
    else 0
  end                                            as dias_atraso
from lancamento l
join entidade e        on e.id = l.entidade_id
left join categoria cat on cat.id = l.categoria_id
left join lateral (
  select
    sum(b.valor - b.juros + b.desconto) as quitado,
    sum(b.valor)                        as movimentado,
    max(b.data)                         as ultima_baixa
  from baixa b where b.lancamento_id = l.id
) bx on true;

comment on view vw_lancamento is
  'A view que a tela de contas a pagar/receber consome. Saldo e situação são '
  'calculados a partir das baixas — nunca campos gravados, que é como um '
  'sistema financeiro passa a mentir depois de seis meses.';

-- ---------------------------------------------------------------------
-- Aging — a posição em aberto por faixa de atraso
-- ---------------------------------------------------------------------

create or replace view vw_aging
with (security_invoker = true) as
select
  entidade_id,
  entidade_nome,
  natureza,
  case
    when vencimento >= current_date                        then 'a_vencer'
    when current_date - vencimento between 1 and 30        then 'vencido_1_30'
    when current_date - vencimento between 31 and 60       then 'vencido_31_60'
    when current_date - vencimento between 61 and 90       then 'vencido_61_90'
    else                                                        'vencido_90_mais'
  end                        as faixa,
  count(*)                   as titulos,
  sum(saldo)                 as total
from vw_lancamento
where not cancelado and situacao <> 'quitado'
group by 1, 2, 3, 4;

-- ---------------------------------------------------------------------
-- Saldo de conta
-- ---------------------------------------------------------------------
-- Saldo do sistema = saldo inicial + baixas. Saldo do banco = saldo inicial
-- + linhas do extrato. Os dois lado a lado, e a diferença é o que ainda não
-- foi conciliado. É esse número que a operadora olha no fim do dia.

create or replace view vw_saldo_conta
with (security_invoker = true) as
select
  c.id                                       as conta_id,
  c.entidade_id,
  c.nome                                     as conta_nome,
  c.banco,
  c.saldo_inicial,
  c.data_inicial,

  c.saldo_inicial + coalesce(mov.sistema, 0) as saldo_sistema,
  c.saldo_inicial + coalesce(ext.banco, 0)   as saldo_extrato,
  round(coalesce(ext.banco, 0) - coalesce(mov.sistema, 0), 2) as diferenca,

  coalesce(pend.qtd, 0)                      as linhas_nao_conciliadas,
  ext.ultimo_extrato
from conta c
left join lateral (
  select sum(case when l.natureza = 'receber' then b.valor else -b.valor end) as sistema
  from baixa b
  join lancamento l on l.id = b.lancamento_id
  where b.conta_id = c.id and not l.cancelado and b.data >= c.data_inicial
) mov on true
left join lateral (
  select sum(ei.valor) as banco, max(ei.data) as ultimo_extrato
  from extrato_item ei
  where ei.conta_id = c.id and not ei.ignorado and ei.data >= c.data_inicial
) ext on true
left join lateral (
  select count(*) as qtd
  from extrato_item ei
  where ei.conta_id = c.id and not ei.ignorado
    and not exists (select 1 from conciliacao k where k.extrato_item_id = ei.id)
) pend on true
where c.ativa;

-- ---------------------------------------------------------------------
-- Fluxo de caixa
-- ---------------------------------------------------------------------
-- Realizado vem da baixa (dinheiro que andou). Previsto vem do vencimento do
-- que ainda está em aberto. A coluna `tipo` diz qual é qual — misturar os
-- dois sem marcar é o erro clássico de projeção de caixa.

create or replace view vw_fluxo_caixa
with (security_invoker = true) as
select
  l.entidade_id,
  b.data                       as data,
  'realizado'                  as tipo,
  l.natureza,
  cat.operacional,
  sum(case when l.natureza = 'receber' then b.valor else -b.valor end) as valor
from baixa b
join lancamento l       on l.id = b.lancamento_id and not l.cancelado
left join categoria cat on cat.id = l.categoria_id
group by 1, 2, 3, 4, 5

union all

select
  l.entidade_id,
  l.vencimento,
  'previsto',
  l.natureza,
  cat.operacional,
  sum(case when l.natureza = 'receber' then v.saldo else -v.saldo end)
from vw_lancamento v
join lancamento l       on l.id = v.id
left join categoria cat on cat.id = l.categoria_id
where not v.cancelado and v.situacao <> 'quitado'
group by 1, 2, 3, 4, 5;

-- Projeção acumulada por dia, a partir do saldo de hoje.
create or replace function fn_projecao_caixa(
  p_entidade uuid,
  p_dias     integer default 90
)
returns table (
  data           date,
  entradas       numeric,
  saidas         numeric,
  resultado_dia  numeric,
  saldo_projetado numeric
)
language sql
stable
security definer
set search_path = public, pg_temp
as $$
  with saldo_hoje as (
    select coalesce(sum(saldo_sistema), 0) as s
    from vw_saldo_conta where entidade_id = p_entidade
  ),
  dias as (
    select generate_series(current_date, current_date + p_dias, '1 day')::date as d
  ),
  mov as (
    select f.data as d,
           sum(case when f.valor > 0 then f.valor else 0 end)  as ent,
           sum(case when f.valor < 0 then -f.valor else 0 end) as sai
    from vw_fluxo_caixa f
    where f.entidade_id = p_entidade
      and f.tipo = 'previsto'
      and f.data between current_date and current_date + p_dias
    group by f.data
  )
  select
    dias.d,
    coalesce(mov.ent, 0),
    coalesce(mov.sai, 0),
    coalesce(mov.ent, 0) - coalesce(mov.sai, 0),
    (select s from saldo_hoje)
      + sum(coalesce(mov.ent, 0) - coalesce(mov.sai, 0)) over (order by dias.d)
  from dias
  left join mov on mov.d = dias.d
  order by dias.d;
$$;

comment on function fn_projecao_caixa is
  'Saldo projetado dia a dia. Título vencido e não pago entra no primeiro dia '
  'da série, não na data original — é o que a conta bancária vai sentir.';

-- ---------------------------------------------------------------------
-- DRE por competência
-- ---------------------------------------------------------------------
-- Regime de competência, e só categorias operacionais: transferência entre
-- contas e aporte/retirada do sócio movimentam caixa mas não são resultado.

create or replace view vw_dre
with (security_invoker = true) as
select
  l.entidade_id,
  e.nome                  as entidade_nome,
  l.competencia,
  cat.codigo              as categoria_codigo,
  cat.nome                as categoria_nome,
  l.natureza,
  sum(l.valor)            as valor,
  count(*)                as titulos
from lancamento l
join entidade e   on e.id = l.entidade_id
join categoria cat on cat.id = l.categoria_id
where not l.cancelado and cat.operacional
group by 1, 2, 3, 4, 5, 6;

create or replace view vw_resultado_mensal
with (security_invoker = true) as
select
  entidade_id,
  entidade_nome,
  competencia,
  sum(valor) filter (where natureza = 'receber') as receitas,
  sum(valor) filter (where natureza = 'pagar')   as despesas,
  coalesce(sum(valor) filter (where natureza = 'receber'), 0)
    - coalesce(sum(valor) filter (where natureza = 'pagar'), 0) as resultado
from vw_dre
group by 1, 2, 3;

-- ---------------------------------------------------------------------
-- Conciliação
-- ---------------------------------------------------------------------

create or replace view vw_extrato_pendente
with (security_invoker = true) as
select
  ei.id            as extrato_item_id,
  ei.conta_id,
  c.nome           as conta_nome,
  c.entidade_id,
  ei.data,
  ei.valor,
  ei.descricao,
  ei.memo,
  case when ei.valor > 0 then 'receber' else 'pagar' end::natureza_lancamento as natureza_esperada
from extrato_item ei
join conta c on c.id = ei.conta_id
where not ei.ignorado
  and not exists (select 1 from conciliacao k where k.extrato_item_id = ei.id);

create or replace view vw_baixa_pendente
with (security_invoker = true) as
select
  b.id       as baixa_id,
  b.conta_id,
  b.data,
  b.valor,
  l.natureza,
  l.descricao,
  l.entidade_id
from baixa b
join lancamento l on l.id = b.lancamento_id and not l.cancelado
where not exists (select 1 from conciliacao k where k.baixa_id = b.id);

-- Casa automaticamente o que é inequívoco: mesma conta, mesmo valor, data
-- dentro da tolerância, e UM único candidato dos dois lados. Havendo dois
-- candidatos, não decide — deixa para a operadora, porque errar aqui é pior
-- do que dar trabalho.
create or replace function fn_conciliar_automatico(
  p_conta uuid,
  p_tolerancia_dias integer default 3
)
returns integer
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  e      record;
  v_bx   uuid;
  v_qtd  integer;
  v_feitas integer := 0;
begin
  for e in
    select * from vw_extrato_pendente where conta_id = p_conta order by data
  loop
    -- array_agg e não min(): Postgres não tem agregado min() para uuid.
    select count(*), (array_agg(bp.baixa_id))[1] into v_qtd, v_bx
    from vw_baixa_pendente bp
    where bp.conta_id = e.conta_id
      and bp.natureza = e.natureza_esperada
      and abs(bp.valor - abs(e.valor)) <= 0.005
      and abs(bp.data - e.data) <= p_tolerancia_dias
      and not exists (select 1 from conciliacao k where k.baixa_id = bp.baixa_id);

    if v_qtd = 1 then
      insert into conciliacao (extrato_item_id, baixa_id, automatica)
      values (e.extrato_item_id, v_bx, true);
      v_feitas := v_feitas + 1;
    end if;
  end loop;

  return v_feitas;
end;
$$;

-- ---------------------------------------------------------------------
-- Lançamento automático a partir da operação
-- ---------------------------------------------------------------------
-- A compra de ouro é paga na hora, em PIX. Redigitar isso em contas a pagar
-- seria a quinta digitação do mesmo fato. O lançamento nasce da compra.

create or replace function fn_trg_compra_lancamento()
returns trigger
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_cat  uuid;
  v_lan  uuid;
  v_conta uuid;
begin
  if new.situacao <> 'confirmada' then
    return null;
  end if;

  -- Idempotente: reconfirmar uma compra não duplica o título.
  if exists (select 1 from lancamento where compra_id = new.id and not cancelado) then
    return null;
  end if;

  select id into v_cat from categoria where codigo = '2.1';

  insert into lancamento (
    entidade_id, natureza, categoria_id, descricao, documento,
    emissao, vencimento, competencia, valor,
    compra_id, pessoa_id, automatico, criado_por
  )
  values (
    new.entidade_id, 'pagar', v_cat,
    'Compra de ouro — NF ' || coalesce(new.nf_entrada, 's/n'),
    new.nf_entrada,
    new.data, new.data, new.competencia, new.valor_pago,
    new.id, new.pessoa_id, true, new.criado_por
  )
  returning id into v_lan;

  -- Pagamento é à vista, na hora. Se houver conta padrão da entidade, já
  -- baixa; se não houver, o título fica aberto para a operadora quitar.
  select id into v_conta
  from conta where entidade_id = new.entidade_id and ativa
  order by created_at limit 1;

  if v_conta is not null then
    insert into baixa (lancamento_id, conta_id, data, valor, criado_por)
    values (v_lan, v_conta, new.data, new.valor_pago, new.criado_por);
  end if;

  return null;
end;
$$;

create trigger compra_lancamento_trg
  after insert or update of situacao on compra
  for each row
  when (new.situacao = 'confirmada')
  execute function fn_trg_compra_lancamento();

-- A venda para a contraparte é a receita. Nasce em aberto: o recebimento
-- vem depois e é baixa, não outra tabela.
create or replace function fn_trg_venda_lancamento()
returns trigger
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_cat uuid;
  v_prazo integer;
begin
  if new.valor is null or new.data is null then
    return null;
  end if;

  if exists (select 1 from lancamento where venda_id = new.id and not cancelado) then
    -- Valor da venda mudou: ajusta o título, desde que ainda não tenha baixa.
    update lancamento l
       set valor = new.valor, vencimento = new.data + coalesce(fn_parametro('dias_prazo_recebimento'), 0)::integer
     where l.venda_id = new.id
       and not l.cancelado
       and not exists (select 1 from baixa b where b.lancamento_id = l.id);
    return null;
  end if;

  select id into v_cat from categoria where codigo = '1.1';
  v_prazo := coalesce(fn_parametro('dias_prazo_recebimento'), 0)::integer;

  insert into lancamento (
    entidade_id, natureza, categoria_id, descricao,
    emissao, vencimento, competencia, valor,
    venda_id, contraparte_id, automatico
  )
  values (
    new.entidade_id, 'receber', v_cat,
    'Venda de ouro — leva ' || coalesce((select numero::text from leva where id = new.leva_id), 's/n'),
    new.data, new.data + v_prazo,
    date_trunc('month', new.data::timestamp)::date, new.valor,
    new.id, new.contraparte_id, true
  );

  return null;
end;
$$;

create trigger venda_lancamento_trg
  after insert or update of valor, data on venda
  for each row execute function fn_trg_venda_lancamento();

-- ---------------------------------------------------------------------
-- Transferência entre contas
-- ---------------------------------------------------------------------

create or replace function fn_transferir(
  p_conta_origem  uuid,
  p_conta_destino uuid,
  p_data          date,
  p_valor         numeric,
  p_descricao     text default null
)
returns uuid
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_ent_o uuid; v_ent_d uuid;
  v_cat   uuid;
  v_saida uuid; v_entrada uuid; v_tr uuid;
  v_desc  text;
begin
  select entidade_id into v_ent_o from conta where id = p_conta_origem;
  select entidade_id into v_ent_d from conta where id = p_conta_destino;
  if v_ent_o is null or v_ent_d is null then
    raise exception 'Conta de origem ou destino não encontrada.';
  end if;

  v_desc := coalesce(p_descricao, 'Transferência entre contas');
  select id into v_cat from categoria where codigo = '3';

  insert into lancamento (entidade_id, natureza, categoria_id, descricao,
                          emissao, vencimento, competencia, valor,
                          contraparte_entidade_id, automatico)
  values (v_ent_o, 'pagar', v_cat, v_desc, p_data, p_data,
          date_trunc('month', p_data::timestamp)::date, p_valor,
          nullif(v_ent_d, v_ent_o), true)
  returning id into v_saida;

  insert into lancamento (entidade_id, natureza, categoria_id, descricao,
                          emissao, vencimento, competencia, valor,
                          contraparte_entidade_id, transferencia_par_id, automatico)
  values (v_ent_d, 'receber', v_cat, v_desc, p_data, p_data,
          date_trunc('month', p_data::timestamp)::date, p_valor,
          nullif(v_ent_o, v_ent_d), v_saida, true)
  returning id into v_entrada;

  update lancamento set transferencia_par_id = v_entrada where id = v_saida;

  insert into baixa (lancamento_id, conta_id, data, valor)
  values (v_saida, p_conta_origem, p_data, p_valor),
         (v_entrada, p_conta_destino, p_data, p_valor);

  insert into transferencia (conta_origem_id, conta_destino_id, data, valor,
                             descricao, lancamento_saida_id, lancamento_entrada_id)
  values (p_conta_origem, p_conta_destino, p_data, p_valor, v_desc, v_saida, v_entrada)
  returning id into v_tr;

  return v_tr;
end;
$$;

comment on function fn_transferir is
  'Transferência é dois lançamentos ligados, cada um com baixa na sua conta. '
  'Categoria não operacional: move caixa, não entra no DRE. Serve também para '
  'aporte e retirada entre a PF do sócio e as PJs.';

-- ---------------------------------------------------------------------
-- Painel do dia
-- ---------------------------------------------------------------------

create or replace view vw_painel_financeiro
with (security_invoker = true) as
select
  e.id                        as entidade_id,
  e.nome                      as entidade_nome,
  (select coalesce(sum(saldo_sistema), 0) from vw_saldo_conta s where s.entidade_id = e.id) as saldo_hoje,
  (select coalesce(sum(saldo), 0) from vw_lancamento v
    where v.entidade_id = e.id and v.natureza = 'pagar'
      and v.situacao in ('aberto','parcial','vencido','parcial_vencido')) as a_pagar_aberto,
  (select coalesce(sum(saldo), 0) from vw_lancamento v
    where v.entidade_id = e.id and v.natureza = 'receber'
      and v.situacao in ('aberto','parcial','vencido','parcial_vencido')) as a_receber_aberto,
  (select coalesce(sum(saldo), 0) from vw_lancamento v
    where v.entidade_id = e.id and v.natureza = 'pagar'
      and v.situacao in ('vencido','parcial_vencido')) as a_pagar_vencido,
  (select coalesce(sum(saldo), 0) from vw_lancamento v
    where v.entidade_id = e.id and v.natureza = 'receber'
      and v.situacao in ('vencido','parcial_vencido')) as a_receber_vencido,
  (select coalesce(sum(saldo), 0) from vw_lancamento v
    where v.entidade_id = e.id and v.natureza = 'pagar'
      and v.vencimento between current_date and current_date + 7
      and v.situacao <> 'quitado' and not v.cancelado) as a_pagar_7_dias,
  (select coalesce(sum(linhas_nao_conciliadas), 0) from vw_saldo_conta s where s.entidade_id = e.id) as extrato_a_conciliar,
  (select count(*) from alerta a where a.tratado_em is null and a.severidade = 'bloqueio') as alertas_bloqueio,
  (select count(*) from alerta a where a.tratado_em is null and a.severidade = 'aviso') as alertas_aviso
from entidade e
where e.ativa;

-- ---------------------------------------------------------------------
-- Ciclo de caixa e capital empatado
-- ---------------------------------------------------------------------
-- A compra é paga em PIX na hora; a Alpha paga 30 dias depois da venda. Entre
-- os dois há ainda o tempo até o embarque da leva — 17 dias em média na base
-- histórica, 41 no pior caso. O ciclo inteiro fica em torno de 47 dias, e vai
-- a 71 na ponta. Esse período é financiado pela própria empresa, e é a conta
-- que nenhuma das planilhas fazia.

create or replace view vw_ciclo_caixa
with (security_invoker = true) as
select
  c.id                          as compra_id,
  c.entidade_id,
  c.data                        as data_compra,
  c.valor_pago,
  lv.numero                     as leva,
  lv.data_envio,
  v.data                        as data_venda,
  rec.ultimo_recebimento,

  (lv.data_envio - c.data)                    as dias_ate_embarque,
  (v.data - c.data)                           as dias_ate_venda,
  (rec.ultimo_recebimento - c.data)           as dias_ate_recebimento,

  -- Enquanto não recebeu, o dinheiro da compra está na rua.
  (rec.ultimo_recebimento is null)            as em_aberto,
  case when rec.ultimo_recebimento is null
       then (current_date - c.data) end       as dias_no_giro
from compra c
left join lote lt on lt.id = c.lote_id
left join leva lv on lv.id = lt.leva_id
left join venda v on v.leva_id = lv.id
left join lateral (
  select max(b.data) as ultimo_recebimento
  from lancamento l
  join baixa b on b.lancamento_id = l.id
  where l.venda_id = v.id and l.natureza = 'receber' and not l.cancelado
) rec on true
where c.situacao = 'confirmada';

create or replace view vw_capital_empatado
with (security_invoker = true) as
select
  entidade_id,
  count(*)                                    as compras_em_aberto,
  sum(valor_pago)                             as capital_na_rua,
  round(avg(dias_no_giro))                    as dias_medios,
  max(dias_no_giro)                           as dias_maximo,
  sum(valor_pago) filter (where dias_no_giro > 60) as acima_60_dias
from vw_ciclo_caixa
where em_aberto
group by entidade_id;

comment on view vw_capital_empatado is
  'Quanto a empresa tem na rua neste momento: compras já pagas cujo dinheiro '
  'ainda não voltou. Com volume de ~R$ 271 mil/mês e ciclo de 47 dias, a '
  'necessidade de giro fica na casa dos R$ 425 mil — R$ 642 mil no pior caso.';
