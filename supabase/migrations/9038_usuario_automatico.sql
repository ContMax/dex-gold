-- =====================================================================
-- Portal Financeiro — BPO Dex Gold
-- 9038_usuario_automatico.sql — todo login novo ganha linha em usuario
--
-- Faixa 9000–9999: território do cliente.
-- =====================================================================
--
-- Antes, criar o login em Authentication → Users não bastava: era preciso
-- rodar fn_cadastrar_usuario no SQL Editor, senão o app abria vazio. Decidido
-- com o usuário (01/10/2026): a linha nasce sozinha, com o papel mais fraco.
--
--   · Trigger em auth.users: login criado → linha em usuario com papel
--     'consulta' e ativo. Só lê; para operar, trocar o papel no Table Editor
--     (ou fn_cadastrar_usuario). Nome vem de user_metadata.nome, senão do
--     e-mail.
--   · Cadastro público continua desligado — só quem tem o painel cria login.
--   · on conflict do nothing: não rebaixa quem já tem papel.
--   · Logins já existentes sem linha recebem a mesma linha agora.
--   · O default da coluna papel passa de 'operador' para 'consulta'.
-- =====================================================================

alter table usuario alter column papel set default 'consulta';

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
    'consulta',
    true
  )
  on conflict (id) do nothing;
  return new;
end;
$$;

-- Função de trigger não é RPC de ninguém.
revoke execute on function fn_usuario_de_login() from public, anon, authenticated;

drop trigger if exists trg_usuario_de_login on auth.users;
create trigger trg_usuario_de_login
  after insert on auth.users
  for each row execute function fn_usuario_de_login();

insert into usuario (id, nome, papel, ativo)
select u.id, coalesce(nullif(btrim(u.raw_user_meta_data ->> 'nome'), ''), split_part(u.email, '@', 1), u.id::text), 'consulta', true
from auth.users u
where not exists (select 1 from usuario x where x.id = u.id);
