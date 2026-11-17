-- 9076 — Remessa numerada por empresa a partir de 1 (17/11/2026).
--
-- A L'FEMME passou a enviar remessa à Aurora, como a Dex Gold. A 9071 fez a
-- numeração começar em 10 (`coalesce(max(numero), 9)`) porque as levas 1–9 da Dex
-- ainda não estavam no banco; desde a 9073 elas estão, então a Dex segue de 11+1.
-- Sem o 9, a primeira remessa da L'FEMME é a nº 1. Resto da função igual à 9074.

do $$
declare v_def text;
begin
  v_def := pg_get_functiondef('public.fn_registrar_remessa(uuid, uuid[])'::regprocedure);
  if position('coalesce(max(numero), 9) + 1' in v_def) = 0 then
    raise exception '9076: fn_registrar_remessa não tem o trecho esperado da 9071.';
  end if;
  execute replace(v_def, 'coalesce(max(numero), 9) + 1', 'coalesce(max(numero), 0) + 1');
end;
$$;
