-- =====================================================================
-- Portal Financeiro — BPO Dex Gold
-- 9081_remessa_situacao_manual.sql — situação da remessa trocada à mão
--
-- Faixa 9000–9999: território do cliente.
-- =====================================================================
--
-- Pedido do usuário (04/12/2026): no histórico, trocar Montada / Enviada /
-- Parada. A tabela remessa só tem policy de leitura (9065), então a escrita é
-- por função, só admin/operador. Só a situação e a data de envio mudam: o
-- "Enviado" das compras fica como está.
-- A data de envio é guardada ao sair de "enviada", para um clique errado não
-- apagar a data antiga (a tela só a mostra quando a situação é enviada).
-- =====================================================================

create or replace function fn_situacao_remessa(p_remessa uuid, p_situacao text, p_enviada_em date default null)
returns void
language plpgsql
security definer
set search_path = public, pg_temp
as $$
begin
  perform fn_exigir_operador();

  update remessa
     set situacao = p_situacao,
         enviada_em = case when p_situacao = 'enviada'
           then coalesce(p_enviada_em, enviada_em, (now() at time zone 'America/Sao_Paulo')::date)
           else enviada_em end
   where id = p_remessa;
  if not found then
    raise exception 'Remessa não encontrada.';
  end if;
end;
$$;

revoke execute on function fn_situacao_remessa(uuid, text, date) from public, anon;
grant execute on function fn_situacao_remessa(uuid, text, date) to authenticated, service_role;

comment on function fn_situacao_remessa(uuid, text, date) is
  'Troca manual da situação da remessa (montada, enviada, parada) e da data de envio (9081).';
