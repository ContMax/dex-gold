-- =====================================================================
-- Portal Financeiro — BPO Dex Gold
-- 9041_papel_so_dois.sql — o tipo papel_usuario passa a ter só dois valores
--
-- Faixa 9000–9999: território do cliente.
-- =====================================================================
--
-- Decidido com o usuário (01/10/2026): só existem dois logins, e o banco
-- não deve nem oferecer outros.
--
--   · admin    — o portal inteiro.
--   · operador — só leitura: vê o Dashboard.
--
-- A 9039 tinha deixado 'supervisor' e 'consulta' no enum, barrados por uma
-- constraint. Eles ainda apareciam como opção no Table Editor. Postgres não
-- remove valor de enum, então o tipo é recriado:
--
--   · papel_usuario vira papel_usuario_antigo; nasce papel_usuario com os
--     dois valores; a coluna usuario.papel é convertida; o tipo antigo sai.
--   · fn_papel_atual() e fn_cadastrar_usuario() citam o tipo na assinatura,
--     então são recriadas, com as mesmas permissões de antes.
--   · usuario_papel_valido sai: o próprio tipo já não aceita outro valor.
--   · pode_operar()/pode_supervisionar() continuam só admin (9039), e a
--     leitura continua em pode_consultar(). Nada muda em acesso.
-- =====================================================================

alter table usuario drop constraint if exists usuario_papel_valido;
alter table usuario alter column papel drop default;

alter type papel_usuario rename to papel_usuario_antigo;
create type papel_usuario as enum ('admin', 'operador');

-- As duas funções que citam o tipo na assinatura saem antes da troca.
-- pode_*/is_admin chamam fn_papel_atual() pelo nome e voltam a achá-la
-- quando ela é recriada, nesta mesma transação.
drop function fn_papel_atual();
drop function fn_cadastrar_usuario(text, text, papel_usuario_antigo);

alter table usuario
  alter column papel type papel_usuario using papel::text::papel_usuario;
alter table usuario alter column papel set default 'operador';

drop type papel_usuario_antigo;

create function fn_papel_atual()
returns papel_usuario
language sql
stable
security definer
set search_path = public, pg_temp
as $$
  select u.papel from usuario u where u.id = auth.uid() and u.ativo;
$$;

revoke execute on function fn_papel_atual() from public;
grant execute on function fn_papel_atual() to anon, authenticated, service_role;

create function fn_cadastrar_usuario(p_email text, p_nome text, p_papel papel_usuario)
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
  select u.id into v_id from auth.users u where lower(u.email) = lower(btrim(p_email));
  if v_id is null then raise exception 'Não existe login com o e-mail %. Crie antes em Authentication → Users → Add user.', p_email; end if;
  insert into usuario (id, nome, papel, ativo) values (v_id, coalesce(nullif(btrim(p_nome), ''), p_email), p_papel, true)
  on conflict (id) do update set nome = excluded.nome, papel = excluded.papel, ativo = true;
  return v_id;
end;
$$;

revoke execute on function fn_cadastrar_usuario(text, text, papel_usuario) from public, anon;
grant execute on function fn_cadastrar_usuario(text, text, papel_usuario) to authenticated, service_role;
