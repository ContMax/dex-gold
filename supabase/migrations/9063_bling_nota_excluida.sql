-- =====================================================================
-- Portal Financeiro — BPO Dex Gold
-- 9063_bling_nota_excluida.sql — nota excluída no Bling deixa de ser "erro"
--
-- Faixa 9000–9999: território do cliente.
-- =====================================================================
--
-- Nota que entra no registro (integracao.bling_nota) e depois é excluída no
-- Bling responde 404 em GET /nfe/{id}. Até aqui isso virava "erro", tentava 5
-- vezes e ficava vermelho em Cadastros → Integrações para sempre.
--
-- Em 12/11/2026 a L'FEMME tinha 4 assim (000143, 000151, 000152, 000158). O
-- levantamento do Bling de 20/10 a 12/11 confirmou que elas não existem mais lá:
-- 29 autorizadas, todas no portal, nenhuma em outra situação. Nenhuma tinha
-- compra nem venda aqui.
--
-- Novo estado "excluida": a Edge Function grava quando o Bling responde 404 para
-- a nota (_shared/importarNota.ts), e fn_bling_notas_a_refazer não a pega (só
-- pendente/erro). Se o Bling mandar evento da mesma nota de novo,
-- fn_bling_nota_receber a reabre como de costume.
-- =====================================================================

alter table integracao.bling_nota drop constraint if exists bling_nota_estado;
alter table integracao.bling_nota add constraint bling_nota_estado
  check (estado in ('pendente', 'importada', 'rascunho', 'ignorada', 'erro', 'cancelada', 'excluida'));

update integracao.bling_nota
   set estado = 'excluida',
       mensagem = 'Nota excluída no Bling (não existe mais lá).',
       processada_em = now()
 where estado = 'erro'
   and mensagem like 'Bling 404 em /nfe/%'
   and compra_id is null and venda_balcao_id is null;
