-- =====================================================================
-- Portal Financeiro — BPO Dex Gold
-- 9048_demandas_fixas.sql — demandas fixas mensais (modelos + geração)
--
-- Faixa 9000–9999: território do cliente.
-- =====================================================================
--
-- Fase 3 do módulo de demandas (22/10/2026). Um modelo descreve uma tarefa
-- que se repete todo mês ("Conciliar extrato", dia 5); o banco cria a
-- demanda do mês a partir dele.
--
--   · demanda_modelo — só a ContMax (admin/operador) lê e escreve. Não se
--     apaga: desativa (as demandas geradas apontam para ele).
--   · prazo: `dia` do mês (cai no último dia se o mês for menor) ou, com
--     `dia_util`, o N-ésimo dia útil — só fim de semana conta; feriado
--     fica de fora nesta versão. Mês com menos dias úteis cai no último.
--   · fn_gerar_demandas_mes(competência) — idempotente: uma demanda por
--     modelo por mês (unique (modelo_id, competencia)). Roda todo dia às
--     06:00 de Brasília pelo pg_cron, e também quando um modelo é criado
--     ou reativado. Modelo criado depois do prazo do mês só começa no mês
--     seguinte (não nasce demanda já atrasada).
--   · responsável que foi desativado ou desligado da empresa: a demanda
--     nasce sem responsável, em vez de travar a geração das outras.
--   · a demanda gerada é uma demanda comum: editar, cancelar ou concluir
--     não mexe no modelo, e mudar o modelo não mexe nas já geradas.
-- =====================================================================

-- ---------------------------------------------------------------------
-- 1. Modelo
-- ---------------------------------------------------------------------

create table demanda_modelo (
  id             uuid primary key default gen_random_uuid(),
  titulo         text not null,
  descricao      text,
  entidade_id    uuid references entidade(id) on delete restrict,
  responsavel_id uuid references usuario(id) on delete restrict,
  prioridade     prioridade_demanda not null default 'normal',
  dia            smallint not null,
  dia_util       boolean not null default false,
  ativo          boolean not null default true,
  criado_por     uuid references usuario(id) on delete restrict default auth.uid(),
  created_at     timestamptz not null default now(),
  updated_at     timestamptz not null default now(),
  constraint demanda_modelo_titulo_preenchido check (btrim(titulo) <> ''),
  constraint demanda_modelo_dia check (dia between 1 and case when dia_util then 23 else 31 end)
);

comment on table demanda_modelo is
  'Demanda fixa mensal (9048). Gera uma demanda por mês via fn_gerar_demandas_mes. Não se apaga: desativa.';

create trigger demanda_modelo_touch before update on demanda_modelo
  for each row execute function fn_touch_updated_at();

alter table demanda
  add column modelo_id   uuid references demanda_modelo(id) on delete restrict,
  add column competencia date,
  add constraint demanda_modelo_competencia check ((modelo_id is null) = (competencia is null)),
  add constraint demanda_competencia_inicio_mes check (competencia = date_trunc('month', competencia)::date),
  add constraint demanda_modelo_mes_unico unique (modelo_id, competencia);

-- ---------------------------------------------------------------------
-- 2. Prazo do mês
-- ---------------------------------------------------------------------

create or replace function fn_prazo_modelo(p_competencia date, p_dia smallint, p_dia_util boolean)
returns date
language sql
immutable
set search_path = public, pg_temp
as $$
  with mes as (
    select d::date as dia, row_number() over (order by d) as n
    from generate_series(date_trunc('month', p_competencia), date_trunc('month', p_competencia) + interval '1 month - 1 day', interval '1 day') d
    where not p_dia_util or extract(isodow from d) < 6
  )
  select coalesce((select dia from mes where n = p_dia), (select max(dia) from mes));
$$;

revoke execute on function fn_prazo_modelo(date, smallint, boolean) from public;
grant execute on function fn_prazo_modelo(date, smallint, boolean) to authenticated, service_role;

-- ---------------------------------------------------------------------
-- 3. Regras do modelo (mesmas da demanda para o responsável)
-- ---------------------------------------------------------------------

create or replace function fn_trg_demanda_modelo_regras()
returns trigger
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_resp usuario%rowtype;
begin
  if tg_op = 'INSERT' then
    if auth.uid() is not null then new.criado_por := auth.uid(); end if;
  else
    new.criado_por := old.criado_por;
    new.created_at := old.created_at;
  end if;

  new.titulo := btrim(new.titulo);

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

revoke execute on function fn_trg_demanda_modelo_regras() from public, anon, authenticated;

create trigger demanda_modelo_regras before insert or update on demanda_modelo
  for each row execute function fn_trg_demanda_modelo_regras();

-- ---------------------------------------------------------------------
-- 4. Geração
-- ---------------------------------------------------------------------

-- Hoje em Brasília: o servidor roda em UTC, e às 22h do dia 31 já seria o
-- mês seguinte.
create or replace function fn_hoje_brasilia()
returns date
language sql
stable
set search_path = public, pg_temp
as $$
  select (now() at time zone 'America/Sao_Paulo')::date;
$$;

revoke execute on function fn_hoje_brasilia() from public;
grant execute on function fn_hoje_brasilia() to authenticated, service_role;

create or replace function fn_gerar_demandas_mes(p_competencia date default null, p_modelo uuid default null)
returns integer
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_mes date := date_trunc('month', coalesce(p_competencia, fn_hoje_brasilia()))::date;
  v_qtd integer;
begin
  perform fn_exigir_operador();

  insert into demanda (titulo, descricao, entidade_id, responsavel_id, criado_por, prioridade, prazo, modelo_id, competencia)
  select m.titulo || ' — ' || to_char(v_mes, 'MM/YYYY'),
         m.descricao,
         m.entidade_id,
         case when u.ativo
               and (u.papel in ('admin', 'operador')
                    or exists (select 1 from usuario_entidade ue where ue.usuario_id = u.id and ue.entidade_id = m.entidade_id))
              then m.responsavel_id end,
         m.criado_por,
         m.prioridade,
         p.prazo,
         m.id,
         v_mes
  from demanda_modelo m
  cross join lateral (select fn_prazo_modelo(v_mes, m.dia, m.dia_util) as prazo) p
  left join usuario u on u.id = m.responsavel_id
  where m.ativo
    and (p_modelo is null or m.id = p_modelo)
    and (m.created_at at time zone 'America/Sao_Paulo')::date <= p.prazo
  on conflict (modelo_id, competencia) do nothing;

  get diagnostics v_qtd = row_count;
  return v_qtd;
end;
$$;

comment on function fn_gerar_demandas_mes is
  'Cria a demanda do mês de cada modelo ativo (9048). Idempotente. Sem competência, usa o mês corrente de Brasília.';

revoke execute on function fn_gerar_demandas_mes(date, uuid) from public, anon;
grant execute on function fn_gerar_demandas_mes(date, uuid) to authenticated, service_role;

-- Modelo criado ou reativado já gera o mês corrente (se o prazo não passou).
create or replace function fn_trg_demanda_modelo_gerar()
returns trigger
language plpgsql
security definer
set search_path = public, pg_temp
as $$
begin
  if new.ativo and (tg_op = 'INSERT' or not old.ativo) then
    perform fn_gerar_demandas_mes(null, new.id);
  end if;
  return new;
end;
$$;

revoke execute on function fn_trg_demanda_modelo_gerar() from public, anon, authenticated;

create trigger demanda_modelo_gerar after insert or update of ativo on demanda_modelo
  for each row execute function fn_trg_demanda_modelo_gerar();

-- ---------------------------------------------------------------------
-- 5. RLS
-- ---------------------------------------------------------------------

alter table demanda_modelo enable row level security;

create policy demanda_modelo_sel on demanda_modelo for select using (pode_operar());
create policy demanda_modelo_ins on demanda_modelo for insert with check (pode_operar());
create policy demanda_modelo_upd on demanda_modelo for update using (pode_operar()) with check (pode_operar());
-- Sem policy de delete: modelo desativa.

-- ---------------------------------------------------------------------
-- 6. Todo dia às 06:00 de Brasília (09:00 UTC)
-- ---------------------------------------------------------------------

create extension if not exists pg_cron with schema pg_catalog;

select cron.unschedule(jobid) from cron.job where jobname = 'demandas-fixas';
select cron.schedule('demandas-fixas', '0 9 * * *', 'select public.fn_gerar_demandas_mes()');
