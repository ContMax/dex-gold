-- =====================================================================
-- Portal Financeiro — BPO Dex Gold
-- 9019_baixa_mesma_entidade.sql — dinheiro de uma empresa não quita
--                                  título de outra
--
-- Faixa 9000–9999: território do cliente.
-- =====================================================================
--
-- A tela de baixa só oferece as contas da empresa do lançamento, mas o banco
-- aceitava qualquer `conta_id`. Uma baixa da Dex Gold na conta da L'FEMME
-- deixaria o título quitado numa empresa e o saldo mexido na outra — o
-- mesmo furo que a 9016 já fecha para a venda de balcão
-- (fn_trg_venda_balcao_edicao).
--
-- Dinheiro entre empresas é transferência (fn_transferir): dois lançamentos,
-- cada um com a baixa na conta da própria empresa. Essa função, e as baixas
-- automáticas da compra (0007) e da venda de balcão (9016), já escolhem a
-- conta certa e continuam passando.
-- =====================================================================

create or replace function fn_trg_baixa_mesma_entidade()
returns trigger
language plpgsql
set search_path = public, pg_temp
as $$
begin
  if not exists (
    select 1
    from conta c
    join lancamento l on l.entidade_id = c.entidade_id
    where c.id = new.conta_id and l.id = new.lancamento_id
  ) then
    raise exception 'A conta escolhida não é da mesma empresa do lançamento.'
      using errcode = 'check_violation';
  end if;

  return new;
end;
$$;

revoke all on function fn_trg_baixa_mesma_entidade() from public;

create trigger baixa_mesma_entidade_trg
  before insert or update of conta_id, lancamento_id on baixa
  for each row execute function fn_trg_baixa_mesma_entidade();
