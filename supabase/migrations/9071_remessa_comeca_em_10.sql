-- =====================================================================
-- Portal Financeiro — BPO Dex Gold
-- 9071_remessa_comeca_em_10.sql — a numeração das remessas começa no 10
--
-- Faixa 9000–9999: território do cliente.
-- =====================================================================
--
-- Pedido do usuário (13/11/2026), depois de apagar a remessa de teste nº 1:
-- a primeira remessa de verdade é a nº 10. Igual à 9065, mudando só o
-- `coalesce(max(numero), 0)` para 9.
-- =====================================================================

create or replace function fn_registrar_remessa(p_entidade uuid, p_compras uuid[])
returns integer
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_id     uuid;
  v_numero integer;
  v_fora   integer;
begin
  perform fn_exigir_operador();
  if coalesce(cardinality(p_compras), 0) = 0 then
    raise exception 'Remessa sem compras.';
  end if;
  select count(*) into v_fora
  from unnest(p_compras) as x(id)
  where not exists (select 1 from compra c where c.id = x.id and c.entidade_id = p_entidade and c.situacao = 'confirmada');
  if v_fora > 0 then
    raise exception 'Remessa com % compra(s) cancelada(s), em rascunho ou de outra empresa.', v_fora;
  end if;
  perform pg_advisory_xact_lock(hashtext('remessa:' || p_entidade::text));
  select coalesce(max(numero), 9) + 1 into v_numero from remessa where entidade_id = p_entidade;
  insert into remessa (entidade_id, numero) values (p_entidade, v_numero) returning id into v_id;
  insert into remessa_compra (remessa_id, compra_id, faltando)
    select v_id, x.id, fn_compra_faltando(x.id) from (select distinct unnest(p_compras) as id) x;
  update compra set enviado = true where id = any (p_compras) and not enviado;
  return v_numero;
end;
$$;
