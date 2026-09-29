-- =====================================================================
-- Portal Financeiro — BPO Dex Gold
-- 9031_integracao_bling.sql — conexão OAuth com o Bling (API v3)
--
-- Faixa 9000–9999: território do cliente.
-- =====================================================================
--
-- Cada empresa tem a própria conta no Bling e, nela, um aplicativo PRIVADO
-- (aplicativo privado só enxerga a conta em que foi criado). Por isso a
-- conexão é por entidade: uma linha aqui = uma conta Bling autorizada.
--
-- Quem fala com o Bling são as Edge Functions `bling-autorizacao` e
-- `bling-notas`. O Client ID/Secret de cada aplicativo mora nos secrets do
-- Supabase, como BLING_<chave>_CLIENT_ID e BLING_<chave>_CLIENT_SECRET —
-- `chave` é a coluna abaixo. Nunca no banco, nunca no repo.
--
-- Os tokens moram no schema `integracao`, que NÃO está em [api] schemas:
-- o PostgREST não o enxerga, e anon/authenticated não têm USAGE. O único
-- caminho até eles são as funções `fn_bling_*` abaixo, executáveis só por
-- `service_role` — quer dizer, só pelas Edge Functions.
--
-- A tela recebe a situação da conexão por `fn_bling_situacao()`, que nunca
-- devolve token.
-- =====================================================================

create schema if not exists integracao;
revoke all on schema integracao from public, anon, authenticated;

create table integracao.bling_conexao (
  entidade_id        uuid primary key references public.entidade (id),
  chave              text not null unique,
  access_token       text,
  refresh_token      text,
  access_expira_em   timestamptz,
  refresh_expira_em  timestamptz,
  escopo             text,
  conectado_em       timestamptz,
  conectado_por      uuid references public.usuario (id),
  renovado_em        timestamptz,
  ultimo_erro        text,
  created_at         timestamptz not null default now(),
  updated_at         timestamptz not null default now(),

  constraint bling_conexao_chave_formato check (chave ~ '^[A-Z0-9_]+$'),
  constraint bling_conexao_tokens_juntos check ((access_token is null) = (refresh_token is null))
);

create trigger bling_conexao_touch before update on integracao.bling_conexao
  for each row execute function public.fn_touch_updated_at();

comment on table integracao.bling_conexao is
  'Uma conta Bling autorizada por entidade. Tokens nunca saem daqui para o navegador.';
comment on column integracao.bling_conexao.chave is
  'Sufixo dos secrets do aplicativo: BLING_<chave>_CLIENT_ID / BLING_<chave>_CLIENT_SECRET.';
comment on column integracao.bling_conexao.refresh_expira_em is
  'O refresh token do Bling vale 30 dias. Passou disso sem uso, só autorizando de novo.';

-- `state` do OAuth: prova de que o retorno do Bling é resposta a um pedido
-- feito por um admin logado, e diz de qual empresa ele é. Vale 15 minutos
-- e é consumido uma vez só.
create table integracao.bling_estado (
  state       uuid primary key default gen_random_uuid(),
  entidade_id uuid not null references integracao.bling_conexao (entidade_id) on delete cascade,
  usuario_id  uuid not null references public.usuario (id),
  voltar_para text not null,
  criado_em   timestamptz not null default now()
);

-- Defesa em profundidade: mesmo que o schema seja exposto um dia por engano,
-- RLS ligado e sem policy nenhuma = ninguém lê.
alter table integracao.bling_conexao enable row level security;
alter table integracao.bling_estado  enable row level security;

-- As duas contas Bling do grupo, casadas pelo CNPJ (o id da entidade muda
-- de ambiente para ambiente; o CNPJ não). Num stack local sem essas
-- empresas, não entra nada — e é o certo.
insert into integracao.bling_conexao (entidade_id, chave)
select e.id, v.chave
from (values ('44439352000113', 'DEXGOLD'), ('54589103000168', 'LFEMME')) as v (documento, chave)
join public.entidade e on e.documento = v.documento
on conflict (entidade_id) do nothing;

-- ---------------------------------------------------------------------
-- Funções das Edge Functions (só service_role)
-- ---------------------------------------------------------------------

-- Abre o pedido de autorização. Só admin conecta conta — é credencial da
-- empresa inteira, no mesmo nível de conta bancária.
create or replace function fn_bling_iniciar(p_entidade uuid, p_usuario uuid, p_voltar_para text)
returns table (state uuid, chave text)
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_chave text;
begin
  if not exists (select 1 from usuario u where u.id = p_usuario and u.ativo and u.papel = 'admin') then
    raise exception 'Só administrador conecta o Bling.' using errcode = 'insufficient_privilege';
  end if;

  select c.chave into v_chave from integracao.bling_conexao c where c.entidade_id = p_entidade;
  if v_chave is null then
    raise exception 'Esta empresa não tem aplicativo Bling configurado.';
  end if;

  delete from integracao.bling_estado where criado_em < now() - interval '15 minutes';

  return query
  insert into integracao.bling_estado (entidade_id, usuario_id, voltar_para)
  values (p_entidade, p_usuario, p_voltar_para)
  returning bling_estado.state, v_chave;
end;
$$;

-- Consome o `state` do retorno. Devolve nada se for desconhecido, vencido
-- ou já usado — e a Edge Function recusa.
create or replace function fn_bling_consumir_estado(p_state uuid)
returns table (entidade_id uuid, usuario_id uuid, chave text, voltar_para text)
language plpgsql
security definer
set search_path = public, pg_temp
as $$
begin
  return query
  with consumido as (
    delete from integracao.bling_estado s
    where s.state = p_state
    returning s.entidade_id, s.usuario_id, s.voltar_para, s.criado_em
  )
  select k.entidade_id, k.usuario_id, c.chave, k.voltar_para
  from consumido k
  join integracao.bling_conexao c on c.entidade_id = k.entidade_id
  where k.criado_em >= now() - interval '15 minutes';
end;
$$;

-- Grava tokens novos: na autorização (p_usuario preenchido) e em cada
-- renovação (p_usuario nulo). O Bling pode girar o refresh token a cada
-- renovação; se não mandar um novo, fica o anterior.
create or replace function fn_bling_gravar_tokens(
  p_entidade      uuid,
  p_access_token  text,
  p_refresh_token text,
  p_expira_seg    integer,
  p_escopo        text,
  p_usuario       uuid default null
)
returns void
language plpgsql
security definer
set search_path = public, pg_temp
as $$
begin
  update integracao.bling_conexao c set
    access_token      = p_access_token,
    refresh_token     = coalesce(p_refresh_token, c.refresh_token),
    access_expira_em  = now() + make_interval(secs => coalesce(p_expira_seg, 21600)),
    refresh_expira_em = case when p_refresh_token is not null then now() + interval '30 days' else c.refresh_expira_em end,
    escopo            = coalesce(p_escopo, c.escopo),
    conectado_em      = case when p_usuario is not null then now() else c.conectado_em end,
    conectado_por     = coalesce(p_usuario, c.conectado_por),
    renovado_em       = case when p_usuario is null then now() else c.renovado_em end,
    ultimo_erro       = null
  where c.entidade_id = p_entidade;

  if not found then
    raise exception 'Conexão Bling não encontrada para a empresa.';
  end if;
end;
$$;

create or replace function fn_bling_credenciais(p_entidade uuid)
returns table (chave text, access_token text, refresh_token text, access_expira_em timestamptz)
language sql
stable
security definer
set search_path = public, pg_temp
as $$
  select c.chave, c.access_token, c.refresh_token, c.access_expira_em
  from integracao.bling_conexao c
  where c.entidade_id = p_entidade;
$$;

-- Refresh recusado pelo Bling (revogado, vencido): apaga os tokens e deixa
-- o motivo, para a tela pedir nova autorização em vez de falhar calada.
create or replace function fn_bling_desconectar(p_entidade uuid, p_motivo text)
returns void
language sql
security definer
set search_path = public, pg_temp
as $$
  update integracao.bling_conexao set
    access_token = null, refresh_token = null,
    access_expira_em = null, refresh_expira_em = null,
    ultimo_erro = p_motivo
  where entidade_id = p_entidade;
$$;

revoke all on function fn_bling_iniciar(uuid, uuid, text)                          from public, anon, authenticated;
revoke all on function fn_bling_consumir_estado(uuid)                              from public, anon, authenticated;
revoke all on function fn_bling_gravar_tokens(uuid, text, text, integer, text, uuid) from public, anon, authenticated;
revoke all on function fn_bling_credenciais(uuid)                                  from public, anon, authenticated;
revoke all on function fn_bling_desconectar(uuid, text)                            from public, anon, authenticated;

grant execute on function fn_bling_iniciar(uuid, uuid, text)                          to service_role;
grant execute on function fn_bling_consumir_estado(uuid)                              to service_role;
grant execute on function fn_bling_gravar_tokens(uuid, text, text, integer, text, uuid) to service_role;
grant execute on function fn_bling_credenciais(uuid)                                  to service_role;
grant execute on function fn_bling_desconectar(uuid, text)                            to service_role;

-- ---------------------------------------------------------------------
-- Função da tela: situação da conexão, sem token nenhum
-- ---------------------------------------------------------------------
create or replace function fn_bling_situacao()
returns table (
  entidade_id       uuid,
  conectado         boolean,
  conectado_em      timestamptz,
  renovado_em       timestamptz,
  refresh_expira_em timestamptz,
  ultimo_erro       text
)
language sql
stable
security definer
set search_path = public, pg_temp
as $$
  select c.entidade_id,
         c.refresh_token is not null and coalesce(c.refresh_expira_em > now(), false),
         c.conectado_em, c.renovado_em, c.refresh_expira_em, c.ultimo_erro
  from integracao.bling_conexao c
  where fn_pode_executar();
$$;

revoke all on function fn_bling_situacao() from public, anon;
grant execute on function fn_bling_situacao() to authenticated, service_role;

-- ---------------------------------------------------------------------
-- Verificação: desfeita pelo rollback do sub-bloco.
-- ---------------------------------------------------------------------
do $$
declare
  v_ent   uuid;
  v_adm   uuid;
  v_state uuid;
  v_n     integer;
begin
  select u.id into v_adm from usuario u where u.papel = 'admin' and u.ativo limit 1;
  if v_adm is null then
    raise notice '9031: nenhum admin — verificação pulada.';
    return;
  end if;

  begin
    insert into entidade (tipo, nome) values ('pj', '__verificacao_9031__') returning id into v_ent;
    insert into integracao.bling_conexao (entidade_id, chave) values (v_ent, 'VERIFICACAO_9031');

    select s.state into v_state from fn_bling_iniciar(v_ent, v_adm, 'https://exemplo.invalid') s;

    select count(*) into v_n from fn_bling_consumir_estado(v_state);
    if v_n <> 1 then raise exception 'state válido não foi consumido'; end if;

    select count(*) into v_n from fn_bling_consumir_estado(v_state);
    if v_n <> 0 then raise exception 'state foi aceito duas vezes'; end if;

    perform fn_bling_gravar_tokens(v_ent, 'a1', 'r1', 21600, 'escopo', v_adm);
    perform fn_bling_gravar_tokens(v_ent, 'a2', null, 21600, null);
    if (select refresh_token from integracao.bling_conexao where entidade_id = v_ent) <> 'r1' then
      raise exception 'renovação sem refresh novo apagou o anterior';
    end if;
    if not (select conectado from fn_bling_situacao() where entidade_id = v_ent) then
      raise exception 'conexão com tokens não aparece como conectada';
    end if;

    perform fn_bling_desconectar(v_ent, 'teste');
    if (select conectado from fn_bling_situacao() where entidade_id = v_ent) then
      raise exception 'conexão desconectada continua conectada';
    end if;

    if has_function_privilege('authenticated', 'fn_bling_credenciais(uuid)', 'execute')
       or has_function_privilege('anon', 'fn_bling_situacao()', 'execute')
       or has_schema_privilege('authenticated', 'integracao', 'usage') then
      raise exception 'token alcançável fora da service_role';
    end if;

    raise exception '__ok_9031__';
  exception when raise_exception then
    if sqlerrm <> '__ok_9031__' then
      raise;
    end if;
  end;
end $$;
