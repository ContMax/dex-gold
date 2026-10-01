-- =====================================================================
-- Portal Financeiro — BPO Dex Gold
-- 9040_protecao_dados.sql — histórico financeiro não some em cascata
--
-- Faixa 9000–9999: território do cliente.
-- =====================================================================
--
-- Saiu da auditoria de 01/10/2026 (segurança e perda de informação).
--
--   · ON DELETE CASCADE → RESTRICT nas chaves que guardam histórico:
--       baixa → lancamento          (apagar o título levava os pagamentos)
--       conciliacao → baixa, extrato_item  (e com eles a conciliação)
--       apuracao → compra, apuracao_historico → apuracao
--       alerta → compra, apuracao, leva    ("alerta nunca é apagado")
--     Agora o banco recusa o delete do pai enquanto houver filho. O portal
--     não apaga nenhum desses; quem apagava era o Table Editor/API, em
--     silêncio. Para tirar algo de verdade, apaga-se o filho antes, de
--     propósito. Item sem valor próprio (compra_item, venda_balcao_item,
--     *_contato, documento, venda_nota, atendimento_midia) continua em cascata.
--     O cancelamento de venda (9016) já recusa baixa conciliada, então não muda.
--   · fn_apuracao_historico vira security definer: apuracao_historico não tem
--     policy de INSERT (é imutável), e o trigger como invoker batia no RLS —
--     corrigir peso ou teor de uma apuração dava erro em vez de gravar.
--   · search_path fixo nas 5 funções que o advisor apontava. Nenhuma é
--     security definer; é higiene.
-- =====================================================================

alter table baixa
  drop constraint baixa_lancamento_id_fkey,
  add constraint baixa_lancamento_id_fkey
    foreign key (lancamento_id) references lancamento(id) on delete restrict;

alter table conciliacao
  drop constraint conciliacao_baixa_id_fkey,
  add constraint conciliacao_baixa_id_fkey
    foreign key (baixa_id) references baixa(id) on delete restrict,
  drop constraint conciliacao_extrato_item_id_fkey,
  add constraint conciliacao_extrato_item_id_fkey
    foreign key (extrato_item_id) references extrato_item(id) on delete restrict;

alter table apuracao
  drop constraint apuracao_compra_id_fkey,
  add constraint apuracao_compra_id_fkey
    foreign key (compra_id) references compra(id) on delete restrict;

alter table apuracao_historico
  drop constraint apuracao_historico_apuracao_id_fkey,
  add constraint apuracao_historico_apuracao_id_fkey
    foreign key (apuracao_id) references apuracao(id) on delete restrict;

alter table alerta
  drop constraint alerta_compra_id_fkey,
  add constraint alerta_compra_id_fkey
    foreign key (compra_id) references compra(id) on delete restrict,
  drop constraint alerta_apuracao_id_fkey,
  add constraint alerta_apuracao_id_fkey
    foreign key (apuracao_id) references apuracao(id) on delete restrict,
  drop constraint alerta_leva_id_fkey,
  add constraint alerta_leva_id_fkey
    foreign key (leva_id) references leva(id) on delete restrict;

-- ------------------------------------------------------- histórico de apuração
alter function fn_apuracao_historico() security definer;
alter function fn_apuracao_historico() set search_path = public, pg_temp;
revoke execute on function fn_apuracao_historico() from public, anon, authenticated;

-- ------------------------------------------------------- search_path
alter function fn_brl(numeric) set search_path = public, pg_temp;
alter function fn_pct(numeric, integer) set search_path = public, pg_temp;
alter function fn_touch_updated_at() set search_path = public, pg_temp;
alter function fn_trg_cliente_codigo() set search_path = public, pg_temp;
alter function fn_trg_fornecedor_codigo() set search_path = public, pg_temp;
