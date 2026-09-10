-- =====================================================================
-- Portal Financeiro — BPO Dex Gold
-- 9001_usuarios_admin.sql — os administradores iniciais
--
-- Faixa 9000–9999: território do cliente.
-- =====================================================================
--
-- POR QUE ESTA MIGRATION EXISTE
--
-- Há um impasse de origem no controle de acesso. A policy `usuario_ins`
-- (0005_rls.sql) exige `is_admin()`, que lê `public.usuario` — que começa
-- vazia. Logo, o PRIMEIRO administrador não pode ser criado pelo app.
--
-- Migration resolve porque roda como `postgres`, dono da tabela, e o RLS está
-- em `ENABLE` (não `FORCE`) — o dono passa por cima das policies. Esse é mais
-- um motivo para nunca trocar por `force row level security`.
--
-- A PEGADINHA QUE FAZ O APP LOGAR VAZIO
--
-- Não basta a conta existir em `auth.users`. `public.usuario` não tem coluna de
-- e-mail: sua PK é o próprio `auth.users.id`, por FK com `on delete cascade`
-- (0001_base.sql:121-131). E `fn_papel_atual()` faz
-- `where u.id = auth.uid() and u.ativo` (0001_base.sql:143).
--
-- Sem a linha aqui, ou com `ativo = false`, `pode_operar()` é falso, TODA policy
-- de select nega, e o app entra mostrando tudo zerado — sem erro, sem toast, sem
-- nada no console. É o modo de falha mais caro do schema inteiro.
--
-- O QUE ESTA MIGRATION NÃO FAZ
--
-- Não cria conta. Quem cria é o convite pelo painel (Authentication > Users >
-- Invite user), que preenche `auth.users` e `auth.identities` do jeito que o
-- GoTrue espera. Cravar senha aqui poria credencial no git — e o hash inserido
-- à mão escapa da política de senha do GoTrue.
--
-- Ordem: convidar as três contas no painel, DEPOIS aplicar esta migration.
-- Se alguma ainda não existir, ela apenas não é inserida; basta reexecutar.
-- =====================================================================

insert into public.usuario (id, nome, papel, ativo)
select u.id,
       -- O convite do painel costuma não preencher metadata; a parte antes do @
       -- serve de nome provisório e cada um corrige depois em Cadastros.
       coalesce(nullif(u.raw_user_meta_data ->> 'nome', ''), split_part(u.email, '@', 1)),
       'admin'::papel_usuario,
       true
  from auth.users u
 where lower(u.email) in (
         'fernandov.guedes@gmail.com',
         'rodolfo01042003@gmail.com',
         'desenvolvimentocontmax@gmail.com'
       )
    on conflict (id) do update
       set papel = 'admin',
           ativo = true;

-- Relatório no log do `db push`. Sem isto, uma conta ainda não convidada passa
-- despercebida — a migration não falha, ela apenas não insere. E o sintoma
-- depois é a pessoa logar e ver tudo vazio, sem erro.
do $$
declare
  v_esperados text[] := array[
    'fernandov.guedes@gmail.com',
    'rodolfo01042003@gmail.com',
    'desenvolvimentocontmax@gmail.com'
  ];
  v_faltando text[];
  v_ok       int;
begin
  select count(*) into v_ok
    from public.usuario x
    join auth.users u on u.id = x.id
   where lower(u.email) = any (v_esperados)
     and x.papel = 'admin'
     and x.ativo;

  select coalesce(array_agg(e), '{}') into v_faltando
    from unnest(v_esperados) e
   where not exists (select 1 from auth.users u where lower(u.email) = e);

  raise notice 'Administradores ativos: % de %', v_ok, array_length(v_esperados, 1);

  if array_length(v_faltando, 1) > 0 then
    raise warning 'SEM CONTA NO AUTH (convide no painel e reaplique esta migration): %',
      array_to_string(v_faltando, ', ');
  end if;
end $$;
