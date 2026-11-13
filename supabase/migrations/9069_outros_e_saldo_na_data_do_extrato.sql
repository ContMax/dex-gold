-- =====================================================================
-- Portal Financeiro — BPO Dex Gold
-- 9069_outros_e_saldo_na_data_do_extrato.sql
--
-- Faixa 9000–9999: território do cliente.
-- =====================================================================
--
-- 1. Novo lançamento a pagar da PJ fica com duas categorias só (13/11/2026):
--    "Custos e despesas" (2) e "Outros" (2.9, criada aqui).
-- 2. Conciliação: "saldo no sistema" (até hoje) contra "saldo no banco" (até o
--    último extrato) dava uma diferença sem sentido — na Dex, −233 mil quando,
--    na mesma data (31/08), a diferença era −5,8 mil. A view ganha o saldo do
--    sistema na data do último extrato. Coluna nova vai no fim (create or
--    replace view só acrescenta).
-- =====================================================================

insert into categoria (codigo, nome, natureza, operacional, pai_id, escopo)
select '2.9', 'Outros', 'pagar', true, (select id from categoria where codigo = '2'), 'pj'
where not exists (select 1 from categoria where codigo = '2.9');

create or replace view vw_saldo_conta
with (security_invoker = true) as
select c.id as conta_id,
       c.entidade_id,
       c.nome as conta_nome,
       c.banco,
       c.saldo_inicial,
       c.data_inicial,
       c.saldo_inicial + coalesce(mov.sistema, 0) as saldo_sistema,
       c.saldo_inicial + coalesce(ext.banco, 0) as saldo_extrato,
       round(coalesce(ext.banco, 0) - coalesce(mov.sistema, 0), 2) as diferenca,
       coalesce(pend.qtd, 0::bigint) as linhas_nao_conciliadas,
       ext.ultimo_extrato,
       c.saldo_inicial + coalesce(mov_ext.sistema, 0) as saldo_sistema_no_extrato
from conta c
left join lateral (
  select sum(case when l.natureza = 'receber' then b.valor else -b.valor end) as sistema
  from baixa b join lancamento l on l.id = b.lancamento_id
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
left join lateral (
  select sum(case when l.natureza = 'receber' then b.valor else -b.valor end) as sistema
  from baixa b join lancamento l on l.id = b.lancamento_id
  where b.conta_id = c.id and not l.cancelado and b.data >= c.data_inicial
    and b.data <= ext.ultimo_extrato
) mov_ext on true
where c.ativa;
