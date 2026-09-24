-- =====================================================================
-- Portal Financeiro — BPO Dex Gold
-- 9018_alerta_entidade.sql — alerta passa a pertencer a uma empresa
--
-- Faixa 9000–9999: território do cliente.
-- =====================================================================
--
-- O PROBLEMA
--
-- Cada empresa/sócio (`entidade`) tem os próprios lançamentos, e o seletor do
-- app nunca mistura uma com outra. O `alerta` era a exceção: sem
-- `entidade_id`, o Painel da L'FEMME mostrava o alerta de compra da Dex Gold,
-- e `vw_painel_financeiro` repetia a mesma contagem global em toda linha.
--
-- A SOLUÇÃO
--
-- Todo alerta já aponta para uma compra, uma leva ou uma apuração, e as três
-- sabem a empresa. Um trigger BEFORE INSERT deriva `entidade_id` daí — assim
-- os quatro emissores da 0004 (fn_avaliar_compra, fn_trg_apuracao_desvio,
-- fn_trg_lote_leva, fn_verificar_levas_sem_apuracao) não precisam ser
-- reescritos, e emissor novo não consegue esquecer a coluna: `not null`
-- recusa alerta que não diz de quem é.
-- =====================================================================

alter table alerta add column entidade_id uuid references entidade (id);

create or replace function fn_trg_alerta_entidade()
returns trigger
language plpgsql
set search_path = public, pg_temp
as $$
begin
  if new.entidade_id is null and new.compra_id is not null then
    select entidade_id into new.entidade_id from compra where id = new.compra_id;
  end if;

  if new.entidade_id is null and new.leva_id is not null then
    select entidade_id into new.entidade_id from leva where id = new.leva_id;
  end if;

  if new.entidade_id is null and new.apuracao_id is not null then
    select c.entidade_id into new.entidade_id
    from apuracao a join compra c on c.id = a.compra_id
    where a.id = new.apuracao_id;
  end if;

  return new;
end;
$$;

revoke all on function fn_trg_alerta_entidade() from public;

create trigger alerta_entidade_trg
  before insert on alerta
  for each row execute function fn_trg_alerta_entidade();

-- Backfill. Em 24/09/2026 a tabela está vazia; fica aqui para a migration
-- valer em qualquer banco.
update alerta a set entidade_id = coalesce(
  (select c.entidade_id from compra c where c.id = a.compra_id),
  (select l.entidade_id from leva l where l.id = a.leva_id),
  (select c.entidade_id from apuracao ap join compra c on c.id = ap.compra_id where ap.id = a.apuracao_id)
)
where a.entidade_id is null;

alter table alerta alter column entidade_id set not null;

create index alerta_entidade_aberto_idx on alerta (entidade_id) where tratado_em is null;

comment on column alerta.entidade_id is
  'Empresa do alerta. Preenchida pelo trigger a partir da compra, leva ou apuração.';

-- ---------------------------------------------------------------------
-- Painel: mesmas colunas, na mesma ordem (0007_financeiro_regras.sql:529).
-- Só as duas contagens de alerta ganham o filtro por empresa.
-- ---------------------------------------------------------------------
create or replace view vw_painel_financeiro
with (security_invoker = true) as
select
  e.id                        as entidade_id,
  e.nome                      as entidade_nome,
  (select coalesce(sum(saldo_sistema), 0) from vw_saldo_conta s where s.entidade_id = e.id) as saldo_hoje,
  (select coalesce(sum(saldo), 0) from vw_lancamento v
    where v.entidade_id = e.id and v.natureza = 'pagar'
      and v.situacao in ('aberto','parcial','vencido','parcial_vencido')) as a_pagar_aberto,
  (select coalesce(sum(saldo), 0) from vw_lancamento v
    where v.entidade_id = e.id and v.natureza = 'receber'
      and v.situacao in ('aberto','parcial','vencido','parcial_vencido')) as a_receber_aberto,
  (select coalesce(sum(saldo), 0) from vw_lancamento v
    where v.entidade_id = e.id and v.natureza = 'pagar'
      and v.situacao in ('vencido','parcial_vencido')) as a_pagar_vencido,
  (select coalesce(sum(saldo), 0) from vw_lancamento v
    where v.entidade_id = e.id and v.natureza = 'receber'
      and v.situacao in ('vencido','parcial_vencido')) as a_receber_vencido,
  (select coalesce(sum(saldo), 0) from vw_lancamento v
    where v.entidade_id = e.id and v.natureza = 'pagar'
      and v.vencimento between current_date and current_date + 7
      and v.situacao <> 'quitado' and not v.cancelado) as a_pagar_7_dias,
  (select coalesce(sum(linhas_nao_conciliadas), 0) from vw_saldo_conta s where s.entidade_id = e.id) as extrato_a_conciliar,
  (select count(*) from alerta a
    where a.entidade_id = e.id and a.tratado_em is null and a.severidade = 'bloqueio') as alertas_bloqueio,
  (select count(*) from alerta a
    where a.entidade_id = e.id and a.tratado_em is null and a.severidade = 'aviso') as alertas_aviso
from entidade e
where e.ativa;
