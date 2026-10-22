-- =====================================================================
-- Portal Financeiro — BPO Dex Gold
-- 9047_demanda_dono_alcance.sql — dono não move demanda para fora do alcance
--
-- Faixa 9000–9999: território do cliente.
-- =====================================================================
--
-- Achado da revisão de segurança da 9046 (22/10/2026): demanda_upd checa
-- só que o dono continua enxergando a demanda — e ele enxerga a que criou
-- ou recebeu, qualquer que seja a empresa. Com isso ele podia trocar a
-- empresa para uma fora do alcance dele, ou para interna (nula). O insert
-- já barrava isso (demanda_ins); agora o update também, no trigger.
--
-- fn_trg_demanda_regras é a da 9046 com um bloco a mais (marcado abaixo).
-- =====================================================================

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
    -- Quem cria é quem está logado; o banco (cron da 9048) informa à mão.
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
    -- 9047: a mesma regra do insert vale para trocar a empresa.
    if v_papel = 'dono' and new.entidade_id is distinct from old.entidade_id
       and (new.entidade_id is null or not fn_pode_ver_entidade(new.entidade_id)) then
      raise exception 'Você só pode mover a demanda para uma empresa sua.' using errcode = 'insufficient_privilege';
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
