-- =====================================================================
-- Portal Financeiro — BPO Dex Gold
-- 9080_remessa_trava_e_exclusao.sql — compra em remessa não volta para
-- "Não enviado", e remessa pode ser excluída
--
-- Faixa 9000–9999: território do cliente.
-- =====================================================================
--
-- Pedido do usuário (03/12/2026).
--
-- 1. Em Compras, o "Vendido para" (9077) e o "Verificar enviadas" gravavam
--    enviado = false sem olhar a remessa: a compra ficava "Não" e dentro de
--    uma remessa. Agora o banco recusa, na mudança de Sim para Não (e na troca
--    do comprador de uma compra enviada), com "Essa compra já está na remessa
--    nº N". Cancelar a compra continua valendo (9062 zera enviado na cancelada).
--    Só a mudança é barrada: as que já estão "Não" dentro de remessa (leva 8
--    parada, por exemplo) ficam como estão e podem ser marcadas Sim.
--    O nome do trigger vem depois de compra_cancelada_nao_enviada e
--    compra_comprador na ordem alfabética: ele vê o valor final.
-- 2. fn_excluir_remessa: apaga a remessa (remessa_compra sai em cascata, 9065)
--    e as compras dela que não estão em outra remessa voltam para "Não"
--    (sem comprador, pelo trigger da 9077). Vale para qualquer remessa,
--    inclusive as levas importadas (decisão do usuário). Anexos ficam: são
--    da compra.
-- =====================================================================

-- ---------------------------------------------------------------------
-- 1. Trava
-- ---------------------------------------------------------------------
create or replace function fn_trg_compra_em_remessa()
returns trigger
language plpgsql
set search_path = public, pg_temp
as $$
declare
  v_onde text;
begin
  if new.situacao = 'cancelada' or not old.enviado then
    return new;
  end if;
  if new.enviado
     and new.comprador_id is not distinct from old.comprador_id
     and new.comprador_nome is not distinct from old.comprador_nome then
    return new;
  end if;

  select string_agg(format('nº %s (%s)', r.numero, coalesce(cp.nome, r.comprador_nome)), ', ' order by r.numero)
    into v_onde
  from remessa_compra rc
  join remessa r on r.id = rc.remessa_id
  left join cliente cp on cp.id = r.comprador_id
  where rc.compra_id = new.id;

  if v_onde is not null then
    raise exception 'Essa compra já está na remessa %. Para mudar, exclua a remessa no histórico.', v_onde;
  end if;
  return new;
end;
$$;

comment on function fn_trg_compra_em_remessa() is
  'Compra enviada que está em remessa não volta para "Não" nem troca de comprador (9080).';

drop trigger if exists compra_em_remessa on compra;
create trigger compra_em_remessa
  before update of enviado, situacao, comprador_id, comprador_nome on compra
  for each row
  execute function fn_trg_compra_em_remessa();

-- ---------------------------------------------------------------------
-- 2. Excluir remessa
-- ---------------------------------------------------------------------
create or replace function fn_excluir_remessa(p_remessa uuid)
returns integer
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_numero  integer;
  v_compras uuid[];
begin
  perform fn_exigir_operador();

  select r.numero, array_agg(distinct rc.compra_id)
    into v_numero, v_compras
  from remessa r
  left join remessa_compra rc on rc.remessa_id = r.id
  where r.id = p_remessa
  group by r.numero;
  if v_numero is null then
    raise exception 'Remessa não encontrada.';
  end if;

  delete from remessa where id = p_remessa;

  update compra c set enviado = false
   where c.id = any (coalesce(v_compras, '{}'))
     and c.enviado
     and not exists (select 1 from remessa_compra rc where rc.compra_id = c.id);

  return v_numero;
end;
$$;

revoke execute on function fn_excluir_remessa(uuid) from public, anon;
grant execute on function fn_excluir_remessa(uuid) to authenticated, service_role;

comment on function fn_excluir_remessa(uuid) is
  'Exclui a remessa; as compras dela que não estão em outra remessa voltam para "Não enviado" (9080).';
