-- =====================================================================
-- Portal Financeiro — BPO Dex Gold
-- 9033_painel_periodo.sql — o Painel inteiro por período
--
-- Faixa 9000–9999: território do cliente.
-- =====================================================================
--
-- Pedido de 29/09/2026: o Painel mostra só o período escolhido no filtro
-- (mês, últimos N dias ou tudo). Uma chamada devolve tudo o que ele precisa:
--
--   · compras e vendas com data no período (sem canceladas);
--   · títulos com VENCIMENTO no período, por natureza, só operacionais
--     (transferência e sócio ficam fora, como no DRE): previsto, já quitado,
--     em aberto a vencer e vencido — "vencido" é saldo com vencimento antes de hoje;
--   · caixa: saldo no início, entradas, saídas, contas abertas no período e
--     saldo no fim. Saldo nunca é campo gravado: é saldo inicial das contas +
--     baixas, a mesma conta da vw_saldo_conta, só que numa data;
--   · extrato do período ainda sem conciliação e alertas abertos do período
--     (a data do alerta é a da compra que o gerou, senão a de criação).
--
-- p_de/p_ate nulos = todo o período. O fim do caixa nunca passa de hoje.
-- security invoker: lê pelas mesmas policies da tela. Execute fora de anon.
-- =====================================================================

create or replace function fn_painel_periodo(p_entidade uuid, p_de date default null, p_ate date default null)
returns table (
  compras_qtd        integer,
  compras_valor      numeric,
  compras_peso_g     numeric,
  vendas_qtd         integer,
  vendas_valor       numeric,

  receber_previsto   numeric,
  receber_quitado    numeric,
  receber_a_vencer   numeric,
  receber_vencido    numeric,
  receber_titulos    integer,
  pagar_previsto     numeric,
  pagar_quitado      numeric,
  pagar_a_vencer     numeric,
  pagar_vencido      numeric,
  pagar_titulos      integer,

  caixa_data_inicio  date,
  caixa_data_fim     date,
  saldo_inicio       numeric,
  entradas           numeric,
  saidas             numeric,
  contas_abertas     numeric,
  saldo_fim          numeric,

  extrato_a_conciliar integer,
  alertas_bloqueio   integer,
  alertas_aviso      integer
)
language sql
stable
set search_path = public, pg_temp
as $$
  with lim as (
    select coalesce(p_de, date '1900-01-01') as de,
           coalesce(p_ate, date '2999-12-31') as ate,
           least(coalesce(p_ate, current_date), current_date) as fim_caixa
  ),
  contas as (
    select c.id, c.saldo_inicial, c.data_inicial from conta c where c.entidade_id = p_entidade
  ),
  mov as (
    select b.data, case when l.natureza = 'receber' then b.valor else -b.valor end as valor
    from baixa b
    join lancamento l on l.id = b.lancamento_id and not l.cancelado
    join contas c on c.id = b.conta_id and b.data >= c.data_inicial
  ),
  tit as (
    select v.natureza, v.valor, v.saldo, v.vencimento
    from vw_lancamento v, lim
    where v.entidade_id = p_entidade and not v.cancelado and coalesce(v.operacional, true)
      and v.vencimento between lim.de and lim.ate
  )
  select
    (select count(*)::int from compra c, lim where c.entidade_id = p_entidade and c.situacao <> 'cancelada' and c.data between lim.de and lim.ate),
    (select coalesce(sum(c.valor_pago), 0) from compra c, lim where c.entidade_id = p_entidade and c.situacao <> 'cancelada' and c.data between lim.de and lim.ate),
    (select coalesce(sum(c.peso_bruto_g), 0) from compra c, lim where c.entidade_id = p_entidade and c.situacao <> 'cancelada' and c.data between lim.de and lim.ate),
    (select count(*)::int from vw_venda_balcao v, lim where v.entidade_id = p_entidade and v.situacao <> 'cancelada' and v.data between lim.de and lim.ate),
    (select coalesce(sum(v.total), 0) from vw_venda_balcao v, lim where v.entidade_id = p_entidade and v.situacao <> 'cancelada' and v.data between lim.de and lim.ate),

    (select coalesce(sum(valor), 0) from tit where natureza = 'receber'),
    (select coalesce(sum(valor - saldo), 0) from tit where natureza = 'receber'),
    (select coalesce(sum(saldo), 0) from tit where natureza = 'receber' and vencimento >= current_date),
    (select coalesce(sum(saldo), 0) from tit where natureza = 'receber' and vencimento < current_date),
    (select count(*)::int from tit where natureza = 'receber'),
    (select coalesce(sum(valor), 0) from tit where natureza = 'pagar'),
    (select coalesce(sum(valor - saldo), 0) from tit where natureza = 'pagar'),
    (select coalesce(sum(saldo), 0) from tit where natureza = 'pagar' and vencimento >= current_date),
    (select coalesce(sum(saldo), 0) from tit where natureza = 'pagar' and vencimento < current_date),
    (select count(*)::int from tit where natureza = 'pagar'),

    case when p_de is null then null else lim.de end,
    lim.fim_caixa,
    -- início: saldo no fim do dia anterior ao período (zero em "tudo")
    (select coalesce(sum(saldo_inicial), 0) from contas where data_inicial < lim.de)
      + (select coalesce(sum(valor), 0) from mov where data < lim.de),
    (select coalesce(sum(valor), 0) from mov where data between lim.de and lim.fim_caixa and valor > 0),
    (select coalesce(-sum(valor), 0) from mov where data between lim.de and lim.fim_caixa and valor < 0),
    (select coalesce(sum(saldo_inicial), 0) from contas where data_inicial between lim.de and lim.fim_caixa),
    (select coalesce(sum(saldo_inicial), 0) from contas where data_inicial <= lim.fim_caixa)
      + (select coalesce(sum(valor), 0) from mov where data <= lim.fim_caixa),

    (select count(*)::int
       from extrato_item ei
       join contas c on c.id = ei.conta_id
       where not ei.ignorado and ei.data between lim.de and lim.ate
         and not exists (select 1 from conciliacao k where k.extrato_item_id = ei.id)),
    (select count(*)::int from alerta a left join compra c on c.id = a.compra_id
       where a.entidade_id = p_entidade and a.tratado_em is null and a.severidade = 'bloqueio'
         and coalesce(c.data, a.created_at::date) between lim.de and lim.ate),
    (select count(*)::int from alerta a left join compra c on c.id = a.compra_id
       where a.entidade_id = p_entidade and a.tratado_em is null and a.severidade = 'aviso'
         and coalesce(c.data, a.created_at::date) between lim.de and lim.ate)
  from lim;
$$;

revoke all on function fn_painel_periodo(uuid, date, date) from public, anon;
grant execute on function fn_painel_periodo(uuid, date, date) to authenticated, service_role;

-- ---------------------------------------------------------------------
-- Verificação: a ponte do caixa fecha, e "tudo" bate com a vw_saldo_conta.
-- ---------------------------------------------------------------------
do $$
declare
  r   record;
  e   uuid;
begin
  for e in select id from entidade loop
    select * into r from fn_painel_periodo(e, date_trunc('month', current_date)::date,
                                           (date_trunc('month', current_date) + interval '1 month - 1 day')::date);
    if abs(r.saldo_inicio + r.entradas - r.saidas + r.contas_abertas - r.saldo_fim) > 0.005 then
      raise exception '9033: ponte do caixa não fecha para a entidade %', e;
    end if;

    select * into r from fn_painel_periodo(e);
    if abs(r.saldo_fim - (select coalesce(sum(saldo_sistema), 0) from vw_saldo_conta s where s.entidade_id = e)) > 0.005 then
      raise exception '9033: saldo de "tudo" diverge da vw_saldo_conta na entidade %', e;
    end if;
  end loop;
end $$;
