-- =====================================================================
-- Portal Financeiro — BPO Dex Gold
-- 9004_restringir_promover_admins.sql — fechar a RPC aberta pela 9003
--
-- Faixa 9000–9999: território do cliente.
-- =====================================================================
--
-- O QUE ESTAVA ERRADO
--
-- A 9003 criou `fn_promover_admins_iniciais()` em `public`, sem tocar em
-- permissão. Duas coisas se somam aí:
--
--   1. No Postgres, `EXECUTE` de função nova vai para `PUBLIC` por padrão, e o
--      Supabase concede execute a `anon` e `authenticated` no schema `public`.
--   2. O PostgREST expõe como RPC toda função dos schemas publicados.
--
-- Resultado: `POST /rest/v1/rpc/fn_promover_admins_iniciais` respondia 200 para
-- chamador ANÔNIMO — verificado contra o projeto, não deduzido. E como a função
-- é SECURITY DEFINER, ela roda como o dono e passa por cima do RLS para
-- escrever em `public.usuario` com `papel = 'admin'`.
--
-- POR QUE ISSO IMPORTA MESMO SÓ PROMOVENDO E-MAILS FIXOS
--
-- Sozinha, a função não escala privilégio de quem chama: ela só promove três
-- e-mails cravados. O problema é a combinação com o cadastro público aberto
-- (`disable_signup: false` neste projeto). Um dos três e-mails ainda não tem
-- conta em `auth.users`. Quem registrasse esse e-mail e em seguida chamasse a
-- RPC viraria administrador do sistema financeiro.
--
-- A função continua existindo, porque a necessidade dela é real: promover
-- contas de bootstrap sem precisar de uma migration nova a cada vez. O que muda
-- é quem pode chamá-la — só administração do banco (SQL Editor, migration),
-- nunca a API pública.
-- =====================================================================

revoke all on function fn_promover_admins_iniciais() from public;
revoke all on function fn_promover_admins_iniciais() from anon;
revoke all on function fn_promover_admins_iniciais() from authenticated;

comment on function fn_promover_admins_iniciais() is
  'Promove a admin ativo as contas de bootstrap que já existem em auth.users. '
  'Idempotente. NÃO é exposta na API: execute revogado de anon e authenticated '
  'porque é SECURITY DEFINER e escreve papel de administrador. '
  'Chame pelo SQL Editor: select fn_promover_admins_iniciais();';
