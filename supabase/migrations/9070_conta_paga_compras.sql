-- =====================================================================
-- Portal Financeiro — BPO Dex Gold
-- 9070_conta_paga_compras.sql — a conta de onde saem os pagamentos das compras
--
-- Faixa 9000–9999: território do cliente.
-- =====================================================================
--
-- A compra de ouro nasce paga (fn_trg_compra_lancamento): a baixa ia para a
-- primeira conta ativa da empresa (created_at) — na Dex, o Itaú. O usuário vai
-- pagar os clientes pela Nubank PJ da Dex (13/11/2026). A conta marcada como
-- `paga_compras` passa a receber essas baixas; sem marcada, continua a primeira.
-- Compras passadas não mudam: foram pagas pelo Itaú.
-- =====================================================================

alter table conta add column if not exists paga_compras boolean not null default false;

comment on column conta.paga_compras is
  'Conta de onde saem os pagamentos das compras de ouro desta empresa (9070). No máximo uma ativa por empresa.';

create unique index if not exists conta_paga_compras_uma_por_empresa
  on conta (entidade_id) where paga_compras and ativa;

-- Igual à versão viva, mudando só a escolha da conta.
create or replace function fn_trg_compra_lancamento()
returns trigger
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare v_cat uuid; v_lan uuid; v_conta uuid; v_nome text; v_pj boolean := new.cliente_id is not null;
begin
  if new.situacao <> 'confirmada' then return null; end if;
  if exists (select 1 from lancamento where compra_id = new.id and not cancelado) then return null; end if;
  select id into v_cat from categoria where codigo = case when v_pj then '2.6' else '2.1' end;
  if v_pj then select nome into v_nome from cliente where id = new.cliente_id;
  else select nome into v_nome from pessoa where id = new.pessoa_id; end if;
  insert into lancamento (entidade_id, natureza, categoria_id, descricao, documento, emissao, vencimento, competencia, valor,
    compra_id, pessoa_id, cliente_id, automatico, criado_por)
  values (new.entidade_id, 'pagar', v_cat,
    case when v_pj then 'Compra — ' else 'Compra de ouro — ' end || coalesce(v_nome, 'vendedor não identificado') || coalesce(' · NF ' || new.nf_entrada, ''),
    new.nf_entrada, new.data, new.data, new.competencia, new.valor_pago, new.id, new.pessoa_id, new.cliente_id, true, new.criado_por)
  returning id into v_lan;
  select id into v_conta from conta where entidade_id = new.entidade_id and ativa
  order by paga_compras desc, created_at limit 1;
  if v_conta is not null then
    insert into baixa (lancamento_id, conta_id, data, valor, criado_por) values (v_lan, v_conta, new.data, new.valor_pago, new.criado_por);
  end if;
  return null;
end;
$$;
