-- =====================================================================
-- Portal Financeiro — BPO Dex Gold
-- 9062_compra_cancelada_nao_enviada.sql — compra cancelada nunca fica
-- "enviada à Aurora"
--
-- Faixa 9000–9999: território do cliente.
-- =====================================================================
--
-- Regra do negócio (12/11/2026): nota cancelada não é enviada para a Aurora.
--
-- O "Verificar enviadas" de 12/11 marcou 17 compras canceladas como enviadas:
-- a planilha da Aurora lista a operação cancelada como "OPERAÇÃO CANCELADA" + NF
-- (instrução 3 deles), então a NF aparecia lá e virava Sim. O front passa a
-- ignorar as canceladas, mas a garantia fica no banco: qualquer caminho (tela,
-- Verificar enviadas, cancelamento pelo Bling, cancelamento à mão) que deixe a
-- compra cancelada leva enviado para false.
--
-- BEFORE e não CHECK: a compra enviada que depois é cancelada (no Bling ou aqui)
-- deve cancelar normalmente, perdendo a marca, e não ser recusada.
-- =====================================================================

create or replace function fn_trg_compra_cancelada_nao_enviada()
returns trigger
language plpgsql
set search_path = public, pg_temp
as $$
begin
  new.enviado := false;
  return new;
end;
$$;

comment on function fn_trg_compra_cancelada_nao_enviada() is
  'Compra cancelada nunca fica enviada à Aurora (9062).';

drop trigger if exists compra_cancelada_nao_enviada on compra;
create trigger compra_cancelada_nao_enviada
  before insert or update of situacao, enviado on compra
  for each row
  when (new.situacao = 'cancelada' and new.enviado)
  execute function fn_trg_compra_cancelada_nao_enviada();

-- As que já estão assim (17 em 12/11/2026).
update compra set enviado = false where situacao = 'cancelada' and enviado;
