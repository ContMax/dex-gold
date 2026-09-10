-- =====================================================================
-- Portal Financeiro — BPO Dex Gold
-- 9002_dados_reais.sql — trocar os PLACEHOLDER de 0006_seed.sql pelos dados reais
--
-- Faixa 9000–9999: território do cliente.
-- Fonte: consulta ao CNPJ 44.439.352/0001-13 em 10/09/2026.
-- =====================================================================
--
-- ⚠ O NOME 'Dex Gold' NÃO PODE MUDAR.
--
-- Ele é chave de busca literal em ~25 lugares: `seed/demo.sql`,
-- `tests/smoke.sql`, `tests/smoke_financeiro.sql` (todos com
-- `where nome = 'Dex Gold'`) e `src/hooks/useEntidade.tsx:24`, que é quem
-- escolhe a entidade pré-selecionada no seletor.
--
-- Trocar `nome` pela razão social faria o seletor não encontrar nada e cair no
-- `entidades[0]` — que é a PESSOA FÍSICA DO SÓCIO. O operador abriria o sistema
-- vendo o financeiro pessoal em vez do da empresa, sem perceber.
--
-- Por isso a razão social vai em `observacao`, que é coluna já existente
-- (0001_base.sql), e `nome` continua sendo o apelido operacional.
-- =====================================================================

-- ---------------------------------------------------------------- PJ principal
update entidade
   set documento  = '44439352000113',   -- só dígitos: entidade_documento_formato exige 14 para pj
       regime     = 'simples',          -- opção pelo Simples desde 01/12/2021
       observacao = 'Dex Gold Comercio de Joias LTDA'
                 || ' · CNPJ 44.439.352/0001-13'
                 || ' · IE/RS 024/0574281 e 096/3889788'
                 || ' · Simples Nacional desde 01/12/2021'
                 || ' · CNAE 47.83-1-01 (comércio varejista de artigos de joalheria)'
                 || ' · Av. Farroupilha 4201, casa 46, Marechal Rondon, Canoas/RS, CEP 92020-475'
                 || ' · sócio-administrador Gabriel Valter Oliveira Ocampo'
 where tipo = 'pj'
   and nome = 'Dex Gold';

-- ---------------------------------------------------------------- PF do sócio
-- O CPF continua nulo: ainda não informado. A constraint permite null, mas a
-- regra do teto de isenção mensal (fn_acumulado_mes) precisa dele para funcionar.
update entidade
   set nome = 'Gabriel Valter Oliveira Ocampo'
 where tipo = 'pf'
   and nome = 'Sócio — pessoa física';

-- ---------------------------------------------------------------- segunda empresa
-- Entidade genérica criada em 0006_seed.sql só para destravar o desenho de
-- multi-entidade. Sai do seletor até existir uma segunda empresa de verdade —
-- useEntidade filtra por `ativa = true`. Não é apagada: nada em produção se
-- apaga, e reativá-la é um update.
update entidade
   set ativa = false
 where tipo = 'pj'
   and nome = 'Segunda empresa — a definir';
