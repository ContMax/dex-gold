-- =====================================================================
-- Portal Financeiro — BPO Dex Gold
-- 9044_papel_dono_funcionario.sql — dois papéis novos para o cliente logar
--
-- Faixa 9000–9999: território do cliente.
-- =====================================================================
--
-- Decidido com o usuário (22/10/2026): o portal passa a ter quatro logins.
--
--   · admin       — ContMax: o portal inteiro, inclusive Cadastros.
--   · operador    — ContMax: grava todo o financeiro, menos Cadastros.
--   · dono        — sócio do cliente: lê o financeiro, abre demandas.
--   · funcionario — funcionário do cliente: só as demandas dele.
--
-- Esta migration só acrescenta os valores. Valor novo de enum não pode ser
-- usado na mesma transação em que nasce, então o que os usa vem na 9045 —
-- aplicar as duas em transações separadas.
-- =====================================================================

alter type papel_usuario add value if not exists 'dono';
alter type papel_usuario add value if not exists 'funcionario';
