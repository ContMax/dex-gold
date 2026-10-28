-- =====================================================================
-- Portal Financeiro — BPO Dex Gold
-- 9051_metal_outros.sql — o metal "outros", para o teor Outros metais
--
-- Faixa 9000–9999: território do cliente.
-- =====================================================================
--
-- Decidido com o usuário (28/10/2026): a compra ganha um campo "Outros
-- metais", que funciona como a Prata (9050): só gramas, soma no peso da
-- nota, fora do ouro puro.
--
-- Esta migration só cria o valor do enum. O Postgres não deixa usar um
-- valor novo de enum na mesma transação que o criou, então o teor em si
-- nasce na 9052, aplicada depois e em outra transação.
-- =====================================================================

alter type metal add value if not exists 'outros';
