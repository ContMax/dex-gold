-- =====================================================================
-- Portal Financeiro — BPO Dex Gold
-- 9003_promover_admins.sql — tornar a promoção de admin reexecutável
--
-- Faixa 9000–9999: território do cliente.
-- =====================================================================
--
-- POR QUE ESTA MIGRATION EXISTE
--
-- A 9001 promoveu a admin as contas que existiam no Auth **no momento em que
-- rodou**. Duas das três existiam; a terceira ainda não tinha sido convidada.
--
-- E migration aplicada não roda de novo: o `db push` compara versões contra
-- `supabase_migrations.schema_migrations` e pula tudo que já está lá. Nem
-- `--include-all` muda isso — essa flag inclui migrations *ausentes* do
-- histórico remoto, não reexecuta as presentes. Por isso o push respondeu
-- "Remote database is up to date".
--
-- A saída não é criar uma migration nova a cada conta que faltar. É transformar
-- a operação numa função, que fica no schema e pode ser chamada quando quiser.
--
-- USO DEPOIS DE CRIAR UMA CONTA NOVA NO PAINEL:
--
--   select fn_promover_admins_iniciais();
--
-- no SQL Editor do Supabase. Devolve quantas linhas ficaram admin ativas.
--
-- POR QUE NÃO UM TRIGGER EM auth.users
--
-- Seria mais automático, mas o cadastro público deste projeto está aberto
-- (`disable_signup: false`). Um trigger que promove por lista de e-mails
-- significaria que quem registrasse primeiro um e-mail da lista viraria admin.
-- Enquanto o signup estiver aberto, promoção explícita é a opção segura.
-- =====================================================================

create or replace function fn_promover_admins_iniciais()
returns integer
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_emails text[] := array[
    'fernandov.guedes@gmail.com',
    'rodolfo01042003@gmail.com',
    'desenvolvimentocontmax@gmail.com'
  ];
  v_faltando text[];
  v_total    integer;
begin
  insert into public.usuario (id, nome, papel, ativo)
  select u.id,
         coalesce(nullif(u.raw_user_meta_data ->> 'nome', ''), split_part(u.email, '@', 1)),
         'admin'::papel_usuario,
         true
    from auth.users u
   where lower(u.email) = any (v_emails)
      on conflict (id) do update
         set papel = 'admin',
             ativo = true;

  select count(*) into v_total
    from public.usuario x
    join auth.users u on u.id = x.id
   where lower(u.email) = any (v_emails)
     and x.papel = 'admin'
     and x.ativo;

  select coalesce(array_agg(e), '{}') into v_faltando
    from unnest(v_emails) e
   where not exists (select 1 from auth.users u where lower(u.email) = e);

  if array_length(v_faltando, 1) > 0 then
    raise warning 'Sem conta no Auth (crie no painel e chame esta função de novo): %',
      array_to_string(v_faltando, ', ');
  end if;

  return v_total;
end;
$$;

comment on function fn_promover_admins_iniciais() is
  'Promove a admin ativo as contas de bootstrap que já existem em auth.users. '
  'Idempotente — pode ser chamada quantas vezes for preciso. Devolve quantas ficaram admin.';

-- Executa uma vez agora, para pegar quem já existe.
select fn_promover_admins_iniciais();
