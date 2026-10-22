-- =====================================================================
-- Portal Financeiro — BPO Dex Gold
-- 9046_demandas.sql — módulo de demandas: distribuir trabalho entre os logins
--
-- Faixa 9000–9999: território do cliente.
-- =====================================================================
--
-- Decidido com o usuário (22/10/2026), nos moldes de Módulo Fiscal →
-- Demandas Fiscais do portal ContMax, sem os defeitos de lá: responsável é
-- id (não nome), quem vê o quê é garantido pelo banco (não por filtro na
-- tela), e toda mudança fica numa linha do tempo.
--
-- Quem vê (fn_demanda_visivel):
--   · admin e operador — todas.
--   · dono — as das empresas do alcance dele (usuario_entidade, 9045) e as
--     que ele criou ou de que é responsável. Demanda sem empresa é interna
--     da ContMax e o dono não vê.
--   · funcionario — só as de que é responsável ou que criou.
--
-- Quem faz:
--   · cria: admin, operador; dono só em empresa do alcance dele.
--   · altera: quem vê. O funcionário só muda a situação (e não cancela).
--   · responsável de papel dono/funcionário tem de estar ligado à empresa da
--     demanda — ninguém recebe trabalho de empresa que não enxerga.
--   · não se apaga demanda: cancela. Assim anexo e histórico nunca ficam
--     órfãos.
--
-- Linha do tempo (demanda_evento): imutável. Criação e mudança de situação,
-- responsável e prazo entram por trigger; comentário é insert do usuário;
-- anexo enviado ou removido também deixa evento.
--
-- Anexos: bucket privado `demandas`, caminho `{demanda_id}/{arquivo}`. As
-- policies do storage usam a mesma regra de quem vê a demanda.
--
-- Nomes: usuario_sel só deixa cada um ler a própria linha. fn_pessoas_demanda()
-- devolve id/nome/papel/empresas de quem o login pode ver ou atribuir.
-- =====================================================================

create type situacao_demanda as enum ('pendente', 'em_andamento', 'concluida', 'cancelada');
create type prioridade_demanda as enum ('normal', 'alta', 'urgente');
create type tipo_evento_demanda as enum ('criada', 'situacao', 'responsavel', 'prazo', 'comentario', 'anexo');

-- ---------------------------------------------------------------------
-- 1. Tabelas
-- ---------------------------------------------------------------------

create table demanda (
  id             uuid primary key default gen_random_uuid(),
  titulo         text not null,
  descricao      text,
  entidade_id    uuid references entidade(id) on delete restrict,
  responsavel_id uuid references usuario(id) on delete restrict,
  criado_por     uuid references usuario(id) on delete restrict default auth.uid(),
  situacao       situacao_demanda not null default 'pendente',
  prioridade     prioridade_demanda not null default 'normal',
  prazo          date,
  concluida_em   timestamptz,
  created_at     timestamptz not null default now(),
  updated_at     timestamptz not null default now(),
  constraint demanda_titulo_preenchido check (btrim(titulo) <> ''),
  constraint demanda_concluida_em check ((situacao = 'concluida') = (concluida_em is not null))
);

comment on table demanda is
  'Trabalho atribuído a um login (9046). entidade_id nulo = demanda interna da ContMax. Não se apaga: cancela.';

create index demanda_responsavel_idx on demanda (responsavel_id) where situacao in ('pendente', 'em_andamento');
create index demanda_entidade_idx on demanda (entidade_id);
create index demanda_criado_por_idx on demanda (criado_por);

create trigger demanda_touch before update on demanda
  for each row execute function fn_touch_updated_at();

create table demanda_evento (
  id          uuid primary key default gen_random_uuid(),
  demanda_id  uuid not null references demanda(id) on delete restrict,
  autor_id    uuid references usuario(id) on delete restrict default auth.uid(),
  tipo        tipo_evento_demanda not null,
  texto       text,
  de          text,
  para        text,
  created_at  timestamptz not null default now(),
  constraint demanda_evento_comentario_preenchido check (tipo <> 'comentario' or btrim(coalesce(texto, '')) <> '')
);

comment on table demanda_evento is
  'Linha do tempo da demanda (9046). Imutável: sem update nem delete. Só comentário entra pela API; o resto vem de trigger.';

create index demanda_evento_demanda_idx on demanda_evento (demanda_id, created_at);

create table demanda_anexo (
  id          uuid primary key default gen_random_uuid(),
  demanda_id  uuid not null references demanda(id) on delete restrict,
  caminho     text not null unique,
  nome        text not null,
  tipo_mime   text,
  tamanho     bigint,
  enviado_por uuid references usuario(id) on delete restrict default auth.uid(),
  created_at  timestamptz not null default now(),
  constraint demanda_anexo_caminho_da_demanda check (split_part(caminho, '/', 1) = demanda_id::text)
);

create index demanda_anexo_demanda_idx on demanda_anexo (demanda_id);

-- ---------------------------------------------------------------------
-- 2. Quem vê
-- ---------------------------------------------------------------------

create or replace function fn_demanda_visivel(p_entidade uuid, p_responsavel uuid, p_criado_por uuid)
returns boolean
language sql
stable
security definer
set search_path = public, pg_temp
as $$
  select case fn_papel_atual()
    when 'admin'       then true
    when 'operador'    then true
    when 'dono'        then auth.uid() in (p_responsavel, p_criado_por)
                            or (p_entidade is not null and fn_pode_ver_entidade(p_entidade))
    when 'funcionario' then auth.uid() in (p_responsavel, p_criado_por)
    else false
  end;
$$;

revoke execute on function fn_demanda_visivel(uuid, uuid, uuid) from public;
grant execute on function fn_demanda_visivel(uuid, uuid, uuid) to authenticated, service_role;

create or replace function fn_pode_ver_demanda(p_demanda uuid)
returns boolean
language sql
stable
security definer
set search_path = public, pg_temp
as $$
  select coalesce((
    select fn_demanda_visivel(d.entidade_id, d.responsavel_id, d.criado_por)
    from demanda d where d.id = p_demanda
  ), false);
$$;

revoke execute on function fn_pode_ver_demanda(uuid) from public;
grant execute on function fn_pode_ver_demanda(uuid) to authenticated, service_role;

-- Para o storage: o primeiro segmento do caminho é o id da demanda. Caminho
-- que não começa por uuid é recusado, sem erro de conversão.
create or replace function fn_pode_ver_demanda_caminho(p_caminho text)
returns boolean
language sql
stable
security definer
set search_path = public, pg_temp
as $$
  select case
    when split_part(p_caminho, '/', 1) ~ '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$'
      then fn_pode_ver_demanda(split_part(p_caminho, '/', 1)::uuid)
    else false
  end;
$$;

revoke execute on function fn_pode_ver_demanda_caminho(text) from public;
grant execute on function fn_pode_ver_demanda_caminho(text) to authenticated, service_role;

-- ---------------------------------------------------------------------
-- 3. Regras de escrita (trigger antes)
-- ---------------------------------------------------------------------

create or replace function fn_trg_demanda_regras()
returns trigger
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_papel papel_usuario := fn_papel_atual();
  v_resp  usuario%rowtype;
begin
  if tg_op = 'INSERT' then
    -- Quem cria é quem está logado; o banco (cron da 9047) informa à mão.
    if auth.uid() is not null then new.criado_por := auth.uid(); end if;
  else
    new.criado_por := old.criado_por;
    new.created_at := old.created_at;
    if v_papel = 'funcionario' then
      if (new.titulo, new.descricao, new.entidade_id, new.responsavel_id, new.prioridade, new.prazo)
         is distinct from
         (old.titulo, old.descricao, old.entidade_id, old.responsavel_id, old.prioridade, old.prazo) then
        raise exception 'Funcionário só muda a situação da demanda.' using errcode = 'insufficient_privilege';
      end if;
      if new.situacao = 'cancelada' and old.situacao <> 'cancelada' then
        raise exception 'Só a ContMax ou o dono cancela uma demanda.' using errcode = 'insufficient_privilege';
      end if;
    end if;
  end if;

  new.titulo := btrim(new.titulo);

  if new.situacao = 'concluida' then
    new.concluida_em := coalesce(case when tg_op = 'UPDATE' and old.situacao = 'concluida' then old.concluida_em end, now());
  else
    new.concluida_em := null;
  end if;

  if new.responsavel_id is not null
     and (tg_op = 'INSERT' or new.responsavel_id is distinct from old.responsavel_id or new.entidade_id is distinct from old.entidade_id) then
    select * into v_resp from usuario where id = new.responsavel_id;
    if not v_resp.ativo then
      raise exception '% está desativado e não pode receber demanda.', v_resp.nome;
    end if;
    if v_resp.papel in ('dono', 'funcionario')
       and (new.entidade_id is null
            or not exists (select 1 from usuario_entidade ue where ue.usuario_id = v_resp.id and ue.entidade_id = new.entidade_id)) then
      raise exception '% não está ligado(a) à empresa desta demanda.', v_resp.nome;
    end if;
  end if;

  return new;
end;
$$;

revoke execute on function fn_trg_demanda_regras() from public, anon, authenticated;

create trigger demanda_regras before insert or update on demanda
  for each row execute function fn_trg_demanda_regras();

-- ---------------------------------------------------------------------
-- 4. Linha do tempo (trigger depois)
-- ---------------------------------------------------------------------

create or replace function fn_nome_usuario(p_id uuid)
returns text
language sql
stable
security definer
set search_path = public, pg_temp
as $$
  select coalesce((select nome from usuario where id = p_id), 'ninguém');
$$;

revoke execute on function fn_nome_usuario(uuid) from public, anon, authenticated;

create or replace function fn_trg_demanda_historico()
returns trigger
language plpgsql
security definer
set search_path = public, pg_temp
as $$
begin
  if tg_op = 'INSERT' then
    insert into demanda_evento (demanda_id, autor_id, tipo, para)
    values (new.id, coalesce(auth.uid(), new.criado_por), 'criada', fn_nome_usuario(new.responsavel_id));
    return new;
  end if;
  if new.situacao is distinct from old.situacao then
    insert into demanda_evento (demanda_id, tipo, de, para) values (new.id, 'situacao', old.situacao::text, new.situacao::text);
  end if;
  if new.responsavel_id is distinct from old.responsavel_id then
    insert into demanda_evento (demanda_id, tipo, de, para)
    values (new.id, 'responsavel', fn_nome_usuario(old.responsavel_id), fn_nome_usuario(new.responsavel_id));
  end if;
  if new.prazo is distinct from old.prazo then
    insert into demanda_evento (demanda_id, tipo, de, para)
    values (new.id, 'prazo', to_char(old.prazo, 'DD/MM/YYYY'), to_char(new.prazo, 'DD/MM/YYYY'));
  end if;
  return new;
end;
$$;

revoke execute on function fn_trg_demanda_historico() from public, anon, authenticated;

create trigger demanda_historico after insert or update on demanda
  for each row execute function fn_trg_demanda_historico();

create or replace function fn_trg_demanda_anexo_historico()
returns trigger
language plpgsql
security definer
set search_path = public, pg_temp
as $$
begin
  if tg_op = 'INSERT' then
    insert into demanda_evento (demanda_id, tipo, texto, para) values (new.demanda_id, 'anexo', new.nome, 'enviado');
    return new;
  end if;
  insert into demanda_evento (demanda_id, tipo, texto, para) values (old.demanda_id, 'anexo', old.nome, 'removido');
  return old;
end;
$$;

revoke execute on function fn_trg_demanda_anexo_historico() from public, anon, authenticated;

create trigger demanda_anexo_historico after insert or delete on demanda_anexo
  for each row execute function fn_trg_demanda_anexo_historico();

-- ---------------------------------------------------------------------
-- 5. RLS
-- ---------------------------------------------------------------------

alter table demanda enable row level security;
alter table demanda_evento enable row level security;
alter table demanda_anexo enable row level security;

create policy demanda_sel on demanda for select
  using (fn_demanda_visivel(entidade_id, responsavel_id, criado_por));
create policy demanda_ins on demanda for insert
  with check (
    coalesce(fn_papel_atual() in ('admin', 'operador'), false)
    or (fn_papel_atual() = 'dono' and entidade_id is not null and fn_pode_ver_entidade(entidade_id))
  );
create policy demanda_upd on demanda for update
  using (fn_demanda_visivel(entidade_id, responsavel_id, criado_por))
  with check (fn_demanda_visivel(entidade_id, responsavel_id, criado_por));
-- Sem policy de delete: demanda não se apaga, cancela.

create policy demanda_evento_sel on demanda_evento for select
  using (fn_pode_ver_demanda(demanda_id));
create policy demanda_evento_ins on demanda_evento for insert
  with check (tipo = 'comentario' and autor_id = auth.uid() and fn_pode_ver_demanda(demanda_id));
-- Sem update/delete: a linha do tempo é imutável.

create policy demanda_anexo_sel on demanda_anexo for select
  using (fn_pode_ver_demanda(demanda_id));
create policy demanda_anexo_ins on demanda_anexo for insert
  with check (enviado_por = auth.uid() and fn_pode_ver_demanda(demanda_id));
create policy demanda_anexo_del on demanda_anexo for delete
  using (fn_pode_ver_demanda(demanda_id) and (enviado_por = auth.uid() or pode_operar()));

-- ---------------------------------------------------------------------
-- 6. Storage: bucket privado `demandas`
-- ---------------------------------------------------------------------

insert into storage.buckets (id, name, public, file_size_limit)
values ('demandas', 'demandas', false, 20971520)   -- 20 MB por arquivo
on conflict (id) do nothing;

create policy demandas_sel on storage.objects
  for select to authenticated
  using (bucket_id = 'demandas' and fn_pode_ver_demanda_caminho(name));

create policy demandas_ins on storage.objects
  for insert to authenticated
  with check (bucket_id = 'demandas' and fn_pode_ver_demanda_caminho(name));

create policy demandas_del on storage.objects
  for delete to authenticated
  using (bucket_id = 'demandas' and fn_pode_ver_demanda_caminho(name) and (owner_id = auth.uid()::text or pode_operar()));

-- ---------------------------------------------------------------------
-- 7. Nomes de quem aparece nas demandas
-- ---------------------------------------------------------------------

-- admin/operador: todos. dono/funcionário: a ContMax e quem divide empresa
-- com ele. Inclui desativados (o nome continua aparecendo no histórico);
-- a tela só oferece os ativos como responsável.
create or replace function fn_pessoas_demanda()
returns table(id uuid, nome text, papel papel_usuario, ativo boolean, entidades uuid[])
language sql
stable
security definer
set search_path = public, pg_temp
as $$
  with eu as (select fn_papel_atual() as papel),
  meus as (select entidade_id from usuario_entidade where usuario_id = auth.uid())
  select u.id, u.nome, u.papel, u.ativo,
         coalesce(array_agg(ue.entidade_id) filter (where ue.entidade_id is not null), '{}')
  from usuario u
  left join usuario_entidade ue on ue.usuario_id = u.id
  where (select papel from eu) is not null
    and (
      (select papel from eu) in ('admin', 'operador')
      or u.papel in ('admin', 'operador')
      or u.id = auth.uid()
      or exists (select 1 from usuario_entidade x where x.usuario_id = u.id and x.entidade_id in (select entidade_id from meus))
    )
  group by u.id
  order by u.nome;
$$;

revoke execute on function fn_pessoas_demanda() from public, anon;
grant execute on function fn_pessoas_demanda() to authenticated, service_role;
