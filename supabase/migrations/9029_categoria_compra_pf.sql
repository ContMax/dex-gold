-- =====================================================================
-- Portal Financeiro — BPO Dex Gold
-- 9029_categoria_compra_pf.sql — nome curto da categoria de compra
--
-- Faixa 9000–9999: território do cliente.
-- =====================================================================
--
-- "Compra de ouro de pessoa física" ocupava a coluna Categoria inteira na
-- lista de Pagar/Receber. Passa a "Compra PF". O código 2.1 não muda: é por
-- ele que fn_trg_compra_lancamento acha a categoria.
-- =====================================================================

update categoria set nome = 'Compra PF' where codigo = '2.1';
