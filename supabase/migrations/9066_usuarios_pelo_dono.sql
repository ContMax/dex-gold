-- =====================================================================
-- Portal Financeiro — BPO Dex Gold
-- 9066_usuarios_pelo_dono.sql — o dono também cadastra logins
--
-- Faixa 9000–9999: território do cliente.
-- =====================================================================
--
-- Até aqui login novo nascia no painel do Supabase (Add user) e só o admin
-- ajustava papel e empresas em Cadastros → Usuários. Desde 13/11/2026 a tela cria
-- o login pela Edge Function `usuarios` (auth.admin.createUser, service role), e
-- o DONO também cadastra — funcionário ou dono, só das empresas dele.
--
--   · fn_empresas_do_usuario(uid): as empresas que um login alcança. Admin e
--     operador: todas as ativas. Dono/funcionário: as de usuario_entidade; dono
--     SEM nenhuma linha (os donos de hoje veem tudo por pode_consultar) vale
--     todas as ativas. Interna: só a service_role (Edge Function) executa.
--   · fn_usuarios(): admin vê todos (como na 9045); dono vê os funcionários e
--     donos que alcançam alguma empresa dele, e a si mesmo. Os demais, erro.
--
-- As gravações do dono passam pela Edge Function (que confere as regras e grava
-- com a service role); as policies de usuario/usuario_entidade continuam só admin.
-- =====================================================================

create or replace function fn_empresas_do_usuario(p_usuario uuid)
returns uuid[]
language sql
stable
security definer
set search_path = public, pg_temp
as $$
  select case
    when u.papel in ('admin', 'operador') or (u.papel = 'dono' and not exists (select 1 from usuario_entidade x where x.usuario_id = u.id))
      then (select coalesce(array_agg(e.id order by e.id), '{}') from entidade e where e.ativa)
    else (select coalesce(array_agg(x.entidade_id order by x.entidade_id), '{}') from usuario_entidade x where x.usuario_id = u.id)
  end
  from usuario u
  where u.id = p_usuario and u.ativo;
$$;

revoke execute on function fn_empresas_do_usuario(uuid) from public, anon, authenticated;
grant execute on function fn_empresas_do_usuario(uuid) to service_role;

create or replace function fn_usuarios()
returns table(id uuid, nome text, email text, papel papel_usuario, ativo boolean, ultimo_acesso timestamptz, entidades uuid[])
language plpgsql
stable
security definer
set search_path = public, pg_temp
as $$
declare
  v_papel   papel_usuario := fn_papel_atual();
  v_minhas  uuid[];
begin
  if v_papel is distinct from 'admin' and v_papel is distinct from 'dono' then
    raise exception 'Só administrador ou dono vê a lista de usuários.' using errcode = 'insufficient_privilege';
  end if;
  if v_papel = 'dono' then
    v_minhas := fn_empresas_do_usuario(auth.uid());
  end if;
  return query
    select u.id, u.nome, a.email::text, u.papel, u.ativo, a.last_sign_in_at,
           coalesce(array_agg(ue.entidade_id order by ue.entidade_id) filter (where ue.entidade_id is not null), '{}')
    from usuario u
    join auth.users a on a.id = u.id
    left join usuario_entidade ue on ue.usuario_id = u.id
    where v_papel = 'admin'
       or u.id = auth.uid()
       or (u.papel in ('funcionario', 'dono')
           and exists (select 1 from usuario_entidade y where y.usuario_id = u.id and y.entidade_id = any (v_minhas)))
    group by u.id, a.email, a.last_sign_in_at
    order by u.ativo desc, u.nome;
end;
$$;

revoke execute on function fn_usuarios() from public, anon;
grant execute on function fn_usuarios() to authenticated, service_role;
