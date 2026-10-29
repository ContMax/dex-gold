-- =====================================================================
-- Portal Financeiro — BPO Dex Gold
-- 9054_demandas_notificacoes.sql — fixa gera no mês corrente + avisos
--
-- Faixa 9000–9999: território do cliente.
-- =====================================================================
--
-- Pedido do usuário (29/10/2026):
--
--   · Demanda fixa vale já no mês em que é criada, como um lembrete: a 9048
--     empurrava para o mês seguinte o modelo criado depois do prazo, e a
--     fixa parecia não funcionar. Agora nasce no mês corrente, atrasada se
--     o dia já passou. Reativar um modelo também gera o mês corrente.
--
--   · Notificações no portal (sino), para o responsável e para quem criou a
--     demanda. Nascem da linha do tempo (trigger em demanda_evento) e de um
--     cron diário de prazo (hoje / atrasada). Quem fez a ação não recebe
--     aviso dela; cron e geração de fixa não têm autor, e avisam todos.
--
--   · notificacao: cada um só lê as suas e só pode marcar lida_em (grant de
--     coluna). Ninguém insere nem apaga pela API — só os triggers e o cron,
--     security definer. RLS enable, nunca force (mesmo motivo do alerta).
-- =====================================================================

-- ---------------------------------------------------------------------
-- 1. Fixa gera no mês corrente, mesmo depois do prazo
-- ---------------------------------------------------------------------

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
         fn_prazo_modelo(v_mes, m.dia, m.dia_util),
         m.id,
         v_mes
  from demanda_modelo m
  left join usuario u on u.id = m.responsavel_id
  where m.ativo
    and (p_modelo is null or m.id = p_modelo)
  on conflict (modelo_id, competencia) do nothing;

  get diagnostics v_qtd = row_count;
  return v_qtd;
end;
$$;

comment on function fn_gerar_demandas_mes is
  'Cria a demanda do mês de cada modelo ativo (9048, 9054: também quando o prazo do mês já passou). Idempotente. Sem competência, usa o mês corrente de Brasília.';

revoke execute on function fn_gerar_demandas_mes(date, uuid) from public, anon;
grant execute on function fn_gerar_demandas_mes(date, uuid) to authenticated, service_role;

-- ---------------------------------------------------------------------
-- 2. Notificação
-- ---------------------------------------------------------------------

create table notificacao (
  id          uuid primary key default gen_random_uuid(),
  usuario_id  uuid not null references usuario(id) on delete restrict,
  demanda_id  uuid not null references demanda(id) on delete restrict,
  tipo        text not null,
  texto       text not null,
  autor_id    uuid references usuario(id) on delete restrict,
  referencia  date,
  lida_em     timestamptz,
  created_at  timestamptz not null default now(),
  constraint notificacao_tipo check (tipo in ('atribuida', 'responsavel', 'situacao', 'prazo', 'comentario', 'anexo', 'prazo_hoje', 'atrasada'))
);

comment on table notificacao is
  'Aviso do sino (9054). Nasce de trigger em demanda_evento e do cron demandas-prazos. Pela API, só se lê a própria e se marca lida_em.';

create index notificacao_usuario_idx on notificacao (usuario_id, created_at desc);
create index notificacao_nao_lida_idx on notificacao (usuario_id) where lida_em is null;
create index notificacao_demanda_idx on notificacao (demanda_id);
-- Aviso de prazo: um por pessoa, por demanda, por dia.
create unique index notificacao_prazo_unico on notificacao (usuario_id, demanda_id, tipo, referencia) where referencia is not null;

alter table notificacao enable row level security;

create policy notificacao_sel on notificacao for select using (usuario_id = auth.uid());
create policy notificacao_upd on notificacao for update using (usuario_id = auth.uid()) with check (usuario_id = auth.uid());
-- Sem insert/delete: só trigger e cron escrevem.

revoke all on notificacao from anon;
revoke insert, update, delete, truncate, references, trigger on notificacao from authenticated;
grant select on notificacao to authenticated;
grant update (lida_em) on notificacao to authenticated;

-- ---------------------------------------------------------------------
-- 3. Quem recebe: cada evento da linha do tempo
-- ---------------------------------------------------------------------

create or replace function fn_rotulo_situacao_demanda(p text)
returns text
language sql
immutable
set search_path = public, pg_temp
as $$
  select case p
    when 'pendente' then 'Pendente'
    when 'em_andamento' then 'Em andamento'
    when 'concluida' then 'Concluída'
    when 'cancelada' then 'Cancelada'
    else p
  end;
$$;

revoke execute on function fn_rotulo_situacao_demanda(text) from public, anon, authenticated;

create or replace function fn_trg_demanda_evento_notificar()
returns trigger
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_eu    uuid := auth.uid();
  v_d     demanda%rowtype;
  v_quem  text;
  v_titulo text;
begin
  select * into v_d from demanda where id = new.demanda_id;
  if not found then return new; end if;

  v_quem := case when v_eu is null then 'ContMax' else fn_nome_usuario(v_eu) end;
  v_titulo := '“' || v_d.titulo || '”';

  -- Atribuição: só o responsável (na criação ou na troca).
  if new.tipo in ('criada', 'responsavel') and v_d.responsavel_id is not null then
    insert into notificacao (usuario_id, demanda_id, tipo, texto, autor_id)
    select u.id, v_d.id, 'atribuida',
           case when new.tipo = 'criada' and v_d.modelo_id is not null and v_eu is null
                then 'Demanda fixa ' || v_titulo || ' chegou' || coalesce(', prazo ' || to_char(v_d.prazo, 'DD/MM'), '') || '.'
                else v_quem || ' atribuiu ' || v_titulo || ' a você.' end,
           v_eu
    from usuario u
    where u.id = v_d.responsavel_id and u.ativo and u.id is distinct from v_eu;
  end if;

  if new.tipo = 'criada' then return new; end if;

  -- O resto: responsável e criador, menos quem fez (e, na troca, menos o novo
  -- responsável, que já recebeu o aviso de atribuição).
  insert into notificacao (usuario_id, demanda_id, tipo, texto, autor_id)
  select distinct u.id, v_d.id, new.tipo::text,
         case new.tipo
           when 'situacao'    then v_quem || ' mudou ' || v_titulo || ' para ' || fn_rotulo_situacao_demanda(new.para) || '.'
           when 'responsavel' then v_quem || ' passou ' || v_titulo || ' para ' || coalesce(new.para, 'ninguém') || '.'
           when 'prazo'       then v_quem || ' mudou o prazo de ' || v_titulo || ' para ' || coalesce(new.para, 'sem prazo') || '.'
           when 'comentario'  then v_quem || ' comentou em ' || v_titulo || ': ' ||
                                   case when length(new.texto) > 80 then left(new.texto, 80) || '…' else new.texto end
           when 'anexo'       then v_quem || case when new.para = 'removido' then ' removeu ' else ' anexou ' end ||
                                   coalesce(new.texto, 'um arquivo') || ' em ' || v_titulo || '.'
         end,
         v_eu
  from usuario u
  where u.id in (v_d.responsavel_id, v_d.criado_por)
    and u.ativo
    and u.id is distinct from v_eu
    and not (new.tipo = 'responsavel' and u.id = v_d.responsavel_id);

  return new;
end;
$$;

revoke execute on function fn_trg_demanda_evento_notificar() from public, anon, authenticated;

create trigger demanda_evento_notificar after insert on demanda_evento
  for each row execute function fn_trg_demanda_evento_notificar();

-- ---------------------------------------------------------------------
-- 4. Prazo hoje / atrasada — todo dia às 06:05 de Brasília
-- ---------------------------------------------------------------------

create or replace function fn_avisar_prazos_demandas()
returns integer
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_hoje date := fn_hoje_brasilia();
  v_qtd integer;
begin
  perform fn_exigir_operador();

  insert into notificacao (usuario_id, demanda_id, tipo, texto, referencia)
  select distinct u.id, d.id,
         case when d.prazo = v_hoje then 'prazo_hoje' else 'atrasada' end,
         case when d.prazo = v_hoje then 'O prazo de “' || d.titulo || '” é hoje.'
              else '“' || d.titulo || '” está atrasada (prazo ' || to_char(d.prazo, 'DD/MM') || ').' end,
         v_hoje
  from demanda d
  cross join lateral (values (d.responsavel_id), (d.criado_por)) r(uid)
  join usuario u on u.id = r.uid and u.ativo
  where d.situacao in ('pendente', 'em_andamento')
    and d.prazo in (v_hoje, v_hoje - 1)
  on conflict (usuario_id, demanda_id, tipo, referencia) where referencia is not null do nothing;

  get diagnostics v_qtd = row_count;
  return v_qtd;
end;
$$;

comment on function fn_avisar_prazos_demandas is
  'Avisa no sino as demandas abertas com prazo hoje e as que venceram ontem (9054). Idempotente por dia.';

revoke execute on function fn_avisar_prazos_demandas() from public, anon, authenticated;
grant execute on function fn_avisar_prazos_demandas() to service_role;

select cron.unschedule(jobid) from cron.job where jobname = 'demandas-prazos';
select cron.schedule('demandas-prazos', '5 9 * * *', 'select public.fn_avisar_prazos_demandas()');

-- ---------------------------------------------------------------------
-- 5. A fixa que já existe ganha a demanda deste mês
-- ---------------------------------------------------------------------

select fn_gerar_demandas_mes();
