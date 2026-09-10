-- =====================================================================
-- Portal Financeiro — BPO Dex Gold
-- 9007_promover_terceiro_admin.sql — promover o terceiro administrador
--
-- Faixa 9000–9999: território do cliente.
-- =====================================================================
--
-- A terceira conta foi criada no painel (Add user > Create new user, com senha
-- e auto-confirm) depois que a 9003 rodou. Como `fn_promover_admins_iniciais()`
-- teve o execute revogado de `anon` e de `authenticated` pela 9004, ela só pode
-- ser chamada por administração do banco — SQL Editor ou migration.
--
-- ESTA MIGRATION É UMA ASSERÇÃO, NÃO SÓ UMA CHAMADA
--
-- `raise notice` não aparece na saída do `supabase db push` — testado. Então o
-- jeito de a migration *provar* que funcionou é falhar quando não funcionou:
-- se os três não ficarem admin ativos, ela levanta exceção, a transação volta
-- atrás e a migration não entra no histórico. Push verde = três administradores.
--
-- PRÓXIMA VEZ NÃO PRECISA DE MIGRATION. Com a conta já criada no painel, basta
-- rodar no SQL Editor:
--
--   select fn_promover_admins_iniciais();
--
-- Esta migration existe porque era o caminho disponível para fechar o assunto
-- agora, não porque promover admin deva custar uma migration.
-- =====================================================================

do $$
declare
  v_total integer;
  v_faltando text[];
begin
  v_total := fn_promover_admins_iniciais();

  if v_total < 3 then
    select coalesce(array_agg(e), '{}') into v_faltando
      from unnest(array[
             'fernandov.guedes@gmail.com',
             'rodolfo01042003@gmail.com',
             'desenvolvimentocontmax@gmail.com'
           ]) e
     where not exists (select 1 from auth.users u where lower(u.email) = e);

    raise exception
      'Esperava 3 administradores ativos, encontrei %. Sem conta em auth.users: [%]. '
      'Confira se o e-mail digitado no painel bate exatamente com a lista.',
      v_total, array_to_string(v_faltando, ', ');
  end if;
end $$;
