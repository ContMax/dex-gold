-- =====================================================================
-- Portal Financeiro — BPO Dex Gold
-- 9039_dois_papeis.sql — só dois papéis: admin escreve, operador lê
--
-- Faixa 9000–9999: território do cliente.
-- =====================================================================
--
-- Decidido com o usuário (01/10/2026): o portal tem dois logins.
--
--   · admin    — tudo, como sempre.
--   · operador — só leitura, o que era o 'consulta' (9036/9037). Funções
--                serão liberadas ao operador aos poucos, uma a uma.
--
-- Como:
--   · pode_operar() e pode_supervisionar() passam a ser só admin. Toda escrita
--     (policies de insert/update/delete e fn_exigir_operador) já passa por
--     elas ou por is_admin(), então o operador é recusado pelo banco em tudo
--     que grava. A leitura continua em pode_consultar() — qualquer ativo.
--   · Liberar algo ao operador no futuro: trocar a policy ou a guarda daquela
--     escrita específica para fn_papel_atual() in ('admin', 'operador') — não
--     devolver o operador a pode_operar(), que abriria tudo de uma vez.
--   · 'supervisor' e 'consulta' ficam no enum (Postgres não remove valor de
--     enum sem recriar o tipo), mas a constraint usuario_papel_valido não
--     deixa usá-los. Quem estava neles vira operador.
--   · Login novo (trigger da 9038) e default da coluna: operador.
-- =====================================================================

create or replace function pode_operar()
returns boolean
language sql
stable
security definer
set search_path = public, pg_temp
as $$
  select coalesce(fn_papel_atual() = 'admin', false);
$$;

create or replace function pode_supervisionar()
returns boolean
language sql
stable
security definer
set search_path = public, pg_temp
as $$
  select coalesce(fn_papel_atual() = 'admin', false);
$$;

update usuario set papel = 'operador' where papel in ('supervisor', 'consulta');

alter table usuario alter column papel set default 'operador';
alter table usuario drop constraint if exists usuario_papel_valido;
alter table usuario add constraint usuario_papel_valido check (papel in ('admin', 'operador'));

create or replace function fn_usuario_de_login()
returns trigger
language plpgsql
security definer
set search_path = public, pg_temp
as $$
begin
  insert into usuario (id, nome, papel, ativo)
  values (
    new.id,
    coalesce(nullif(btrim(new.raw_user_meta_data ->> 'nome'), ''), split_part(new.email, '@', 1), new.id::text),
    'operador',
    true
  )
  on conflict (id) do nothing;
  return new;
end;
$$;

revoke execute on function fn_usuario_de_login() from public, anon, authenticated;

create or replace function fn_cadastrar_usuario(p_email text, p_nome text, p_papel papel_usuario)
returns uuid
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare v_id uuid;
begin
  if not (coalesce(auth.jwt() ->> 'role', '') in ('', 'service_role') or is_admin()) then
    raise exception 'Só administrador cadastra usuário.' using errcode = 'insufficient_privilege';
  end if;
  if p_papel not in ('admin', 'operador') then
    raise exception 'Papel % não existe mais: use admin ou operador.', p_papel;
  end if;
  select u.id into v_id from auth.users u where lower(u.email) = lower(btrim(p_email));
  if v_id is null then raise exception 'Não existe login com o e-mail %. Crie antes em Authentication → Users → Add user.', p_email; end if;
  insert into usuario (id, nome, papel, ativo) values (v_id, coalesce(nullif(btrim(p_nome), ''), p_email), p_papel, true)
  on conflict (id) do update set nome = excluded.nome, papel = excluded.papel, ativo = true;
  return v_id;
end;
$$;
