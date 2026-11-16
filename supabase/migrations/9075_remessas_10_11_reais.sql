-- =====================================================================
-- Portal Financeiro — BPO Dex Gold
-- 9075_remessas_10_11_reais.sql — remessas 10 e 11 como foram de verdade
--
-- Faixa 9000–9999: território do cliente.
-- =====================================================================
--
-- Informado pelo usuário (16/11/2026):
-- - AMANDA MACHADO DA SILVA (NF 63990401) foi na remessa 11, não na 10.
-- - CAROLINE SELAU GONCALVES (NF 63990386: 2 g 18k + 41,1 g prata) não foi
--   enviada: sai da remessa 10 e volta a Enviado = Não.
-- Resultado: remessa 10 com 15 compras, remessa 11 com 16.
-- Idempotente: aplicada de novo, só confere.
-- =====================================================================

do $$
declare
  v_ent      uuid;
  v_10       uuid;
  v_11       uuid;
  v_amanda   uuid;
  v_caroline uuid;
  v_nfs      text[];
begin
  select id into v_ent from entidade where regexp_replace(coalesce(documento, ''), '\D', '', 'g') like '44439352%' and tipo = 'pj';
  select id into v_10 from remessa where entidade_id = v_ent and numero = 10;
  select id into v_11 from remessa where entidade_id = v_ent and numero = 11;
  if v_10 is null or v_11 is null then
    return; -- banco sem essas remessas
  end if;
  select id into v_amanda   from compra where entidade_id = v_ent and nf_entrada = '63990401';
  select id into v_caroline from compra where entidade_id = v_ent and nf_entrada = '63990386';

  -- 1. AMANDA vai para a 11 (com o "faltando" da hora)
  update remessa_compra set remessa_id = v_11 where compra_id = v_amanda and remessa_id = v_10;

  -- 2. CAROLINE sai da 10 e não foi enviada
  delete from remessa_compra where compra_id = v_caroline and remessa_id = v_10;
  update compra set enviado = false where id = v_caroline and enviado;

  -- 3. Conferência
  select array_agg(c.nf_entrada order by c.nf_entrada) into v_nfs
  from remessa_compra rc join compra c on c.id = rc.compra_id where rc.remessa_id = v_10;
  if v_nfs is distinct from array['63990365','63990366','63990367','63990374','63990375','63990378','63990379',
                                  '63990381','63990383','63990384','63990387','63990389','63990390','63990391','63990392'] then
    raise exception '9075: remessa 10 ficou com %', v_nfs;
  end if;

  select array_agg(c.nf_entrada order by c.nf_entrada) into v_nfs
  from remessa_compra rc join compra c on c.id = rc.compra_id where rc.remessa_id = v_11;
  if v_nfs is distinct from array['63990393','63990394','63990395','63990396','63990397','63990398','63990399','63990400',
                                  '63990401','63990405','63990406','63990407','63990409','63990410','63990411','63990412'] then
    raise exception '9075: remessa 11 ficou com %', v_nfs;
  end if;

  if exists (select 1 from remessa_compra where compra_id = v_caroline) then
    raise exception '9075: a NF 63990386 continua numa remessa.';
  end if;
  if (select enviado from compra where id = v_caroline) then
    raise exception '9075: a NF 63990386 continua como enviada.';
  end if;
end $$;
