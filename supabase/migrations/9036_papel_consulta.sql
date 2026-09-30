-- =====================================================================
-- Portal Financeiro — BPO Dex Gold
-- 9036_papel_consulta.sql — papel de login só para consulta
--
-- Faixa 9000–9999: território do cliente.
-- =====================================================================
--
-- Segundo tipo de login (30/09/2026): quem só acompanha o negócio (o dono)
-- navega entre as empresas e as PFs, mas não cria, não cadastra, não importa
-- nem concilia. As permissões estão na 9037; aqui só nasce o valor do enum —
-- valor novo de enum não pode ser usado na mesma transação em que é criado.
-- =====================================================================

alter type papel_usuario add value if not exists 'consulta';
