-- =====================================================================
-- Portal Financeiro — BPO Dex Gold
-- 9021_exigir_operador_nas_funcoes.sql — o conserto de verdade que a
--                                         9005/9006 deixaram pendente
--
-- Faixa 9000–9999: território do cliente.
-- =====================================================================
--
-- A 9006 fechou as funções `security definer` para `anon`. Faltava o
-- autenticado sem linha ativa em `public.usuario`: como essas funções rodam
-- como dono e ignoram o RLS, ele executava tudo. Com o signup fechado o
-- risco caiu, mas a regra passa a estar no banco, não na configuração do
-- painel.
--
-- A guarda é fn_exigir_operador() / fn_pode_executar(), criadas na 9020
-- (onde fn_avaliar_compra já a recebeu). Aqui ela entra em:
--
--   escrevem  → fn_conciliar_automatico, fn_transferir,
--               fn_verificar_levas_sem_apuracao   (perform fn_exigir_operador)
--   leem      → fn_parametro, fn_cotacao, fn_lacunas_nf, fn_projecao_caixa
--               (where fn_pode_executar() — devolvem vazio/nulo, sem erro,
--               porque são usadas dentro de views e triggers)
--
-- E ainda:
--   · fn_projecao_caixa ficou fora da 9006 e continuava executável por
--     `anon` via PUBLIC. Fechada aqui, no mesmo padrão.
--   · fn_transferir passa a gravar `criado_por` nos lançamentos e baixas.
--   · Funções de trigger perdem o EXECUTE de PUBLIC. Trigger não depende de
--     EXECUTE; é só para não aparecerem como RPC.
--
-- Os corpos são cópia fiel das originais (0001, 0004, 0007) — só a guarda
-- e o `criado_por` mudam.
-- =====================================================================

-- ---------------------------------------------------------------------
-- Leitura (0001_base.sql:200 e :252)
-- ---------------------------------------------------------------------
create or replace function fn_parametro(p_chave text, p_data date default current_date)
returns numeric
language sql
stable
security definer
set search_path = public, pg_temp
as $$
  select p.valor
  from parametro p
  where fn_pode_executar()
    and p.chave = p_chave
    and p.vigencia_ini <= p_data
    and (p.vigencia_fim is null or p.vigencia_fim >= p_data)
  order by p.vigencia_ini desc
  limit 1;
$$;

create or replace function fn_cotacao(p_metal metal, p_data date)
returns numeric
language sql
stable
security definer
set search_path = public, pg_temp
as $$
  select c.valor_grama_fina
  from cotacao c
  where fn_pode_executar()
    and c.metal = p_metal and c.data <= p_data
  order by c.data desc
  limit 1;
$$;

-- 0004_regras_e_views.sql:593
create or replace function fn_lacunas_nf(p_entidade uuid, p_competencia date)
returns table (nf_de bigint, nf_ate bigint, faltando integer)
language sql
stable
security definer
set search_path = public, pg_temp
as $$
  with seq as (
    select nf_entrada::bigint as nf,
           lead(nf_entrada::bigint) over (order by nf_entrada::bigint) as prox
    from compra
    where fn_pode_executar()
      and entidade_id = p_entidade
      and competencia = p_competencia
      and situacao <> 'cancelada'
      and nf_entrada is not null
  )
  select nf, prox, (prox - nf - 1)::integer
  from seq
  where prox is not null and prox - nf > 1;
$$;

-- 0007_financeiro_regras.sql:183
create or replace function fn_projecao_caixa(
  p_entidade uuid,
  p_dias     integer default 90
)
returns table (
  data           date,
  entradas       numeric,
  saidas         numeric,
  resultado_dia  numeric,
  saldo_projetado numeric
)
language sql
stable
security definer
set search_path = public, pg_temp
as $$
  with saldo_hoje as (
    select coalesce(sum(saldo_sistema), 0) as s
    from vw_saldo_conta where entidade_id = p_entidade
  ),
  dias as (
    select generate_series(current_date, current_date + p_dias, '1 day')::date as d
  ),
  mov as (
    select f.data as d,
           sum(case when f.valor > 0 then f.valor else 0 end)  as ent,
           sum(case when f.valor < 0 then -f.valor else 0 end) as sai
    from vw_fluxo_caixa f
    where f.entidade_id = p_entidade
      and f.tipo = 'previsto'
      and f.data between current_date and current_date + p_dias
    group by f.data
  )
  select
    dias.d,
    coalesce(mov.ent, 0),
    coalesce(mov.sai, 0),
    coalesce(mov.ent, 0) - coalesce(mov.sai, 0),
    (select s from saldo_hoje)
      + sum(coalesce(mov.ent, 0) - coalesce(mov.sai, 0)) over (order by dias.d)
  from dias
  left join mov on mov.d = dias.d
  where fn_pode_executar()
  order by dias.d;
$$;

-- ---------------------------------------------------------------------
-- Escrita (0007_financeiro_regras.sql:307)
-- ---------------------------------------------------------------------
create or replace function fn_conciliar_automatico(
  p_conta uuid,
  p_tolerancia_dias integer default 3
)
returns integer
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  e      record;
  v_bx   uuid;
  v_qtd  integer;
  v_feitas integer := 0;
begin
  perform fn_exigir_operador();

  for e in
    select * from vw_extrato_pendente where conta_id = p_conta order by data
  loop
    -- array_agg e não min(): Postgres não tem agregado min() para uuid.
    select count(*), (array_agg(bp.baixa_id))[1] into v_qtd, v_bx
    from vw_baixa_pendente bp
    where bp.conta_id = e.conta_id
      and bp.natureza = e.natureza_esperada
      and abs(bp.valor - abs(e.valor)) <= 0.005
      and abs(bp.data - e.data) <= p_tolerancia_dias
      and not exists (select 1 from conciliacao k where k.baixa_id = bp.baixa_id);

    if v_qtd = 1 then
      insert into conciliacao (extrato_item_id, baixa_id, automatica)
      values (e.extrato_item_id, v_bx, true);
      v_feitas := v_feitas + 1;
    end if;
  end loop;

  return v_feitas;
end;
$$;

-- 0007_financeiro_regras.sql:462
create or replace function fn_transferir(
  p_conta_origem  uuid,
  p_conta_destino uuid,
  p_data          date,
  p_valor         numeric,
  p_descricao     text default null
)
returns uuid
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_ent_o uuid; v_ent_d uuid;
  v_cat   uuid;
  v_saida uuid; v_entrada uuid; v_tr uuid;
  v_desc  text;
  v_user  uuid := auth.uid();
begin
  perform fn_exigir_operador();

  select entidade_id into v_ent_o from conta where id = p_conta_origem;
  select entidade_id into v_ent_d from conta where id = p_conta_destino;
  if v_ent_o is null or v_ent_d is null then
    raise exception 'Conta de origem ou destino não encontrada.';
  end if;

  v_desc := coalesce(p_descricao, 'Transferência entre contas');
  select id into v_cat from categoria where codigo = '3';

  insert into lancamento (entidade_id, natureza, categoria_id, descricao,
                          emissao, vencimento, competencia, valor,
                          contraparte_entidade_id, automatico, criado_por)
  values (v_ent_o, 'pagar', v_cat, v_desc, p_data, p_data,
          date_trunc('month', p_data::timestamp)::date, p_valor,
          nullif(v_ent_d, v_ent_o), true, v_user)
  returning id into v_saida;

  insert into lancamento (entidade_id, natureza, categoria_id, descricao,
                          emissao, vencimento, competencia, valor,
                          contraparte_entidade_id, transferencia_par_id, automatico, criado_por)
  values (v_ent_d, 'receber', v_cat, v_desc, p_data, p_data,
          date_trunc('month', p_data::timestamp)::date, p_valor,
          nullif(v_ent_o, v_ent_d), v_saida, true, v_user)
  returning id into v_entrada;

  update lancamento set transferencia_par_id = v_entrada where id = v_saida;

  insert into baixa (lancamento_id, conta_id, data, valor, criado_por)
  values (v_saida, p_conta_origem, p_data, p_valor, v_user),
         (v_entrada, p_conta_destino, p_data, p_valor, v_user);

  insert into transferencia (conta_origem_id, conta_destino_id, data, valor,
                             descricao, lancamento_saida_id, lancamento_entrada_id)
  values (p_conta_origem, p_conta_destino, p_data, p_valor, v_desc, v_saida, v_entrada)
  returning id into v_tr;

  return v_tr;
end;
$$;

-- 0004_regras_e_views.sql:543
create or replace function fn_verificar_levas_sem_apuracao()
returns integer
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_prazo integer;
  v_qtd   integer := 0;
  lv      record;
begin
  perform fn_exigir_operador();

  v_prazo := coalesce(fn_parametro('dias_prazo_apuracao'), 45)::integer;

  for lv in
    select l.id, l.numero, l.data_envio
    from leva l
    where l.situacao = 'enviada'
      and l.data_envio < current_date - v_prazo
      and not exists (
        select 1
        from lote lt
        join compra c   on c.lote_id = lt.id
        join apuracao a on a.compra_id = c.id
        where lt.leva_id = l.id
      )
      and not exists (
        select 1 from alerta al
        where al.leva_id = l.id and al.regra = 'leva_sem_apuracao' and al.tratado_em is null
      )
  loop
    insert into alerta (regra, severidade, leva_id, mensagem, valores)
    values (
      'leva_sem_apuracao', 'aviso', lv.id,
      format('Leva %s enviada em %s e ainda sem apuração após %s dias.',
             lv.numero, to_char(lv.data_envio, 'DD/MM/YYYY'), v_prazo),
      jsonb_build_object('numero', lv.numero, 'data_envio', lv.data_envio, 'prazo', v_prazo)
    );
    v_qtd := v_qtd + 1;
  end loop;

  return v_qtd;
end;
$$;

-- ---------------------------------------------------------------------
-- Grants
-- ---------------------------------------------------------------------
-- Mesmo padrão da 9006: revogar de PUBLIC (é por ali que anon herda) e
-- conceder de volta, nominalmente, a quem deve ter.
do $$
declare
  f record;
begin
  for f in
    select p.oid::regprocedure as assinatura
      from pg_proc p
     where p.pronamespace = 'public'::regnamespace
       and p.prokind = 'f'
       and p.proname = any (array[
         'fn_parametro', 'fn_cotacao', 'fn_lacunas_nf', 'fn_projecao_caixa',
         'fn_conciliar_automatico', 'fn_transferir', 'fn_verificar_levas_sem_apuracao'
       ])
  loop
    execute format('revoke all on function %s from public',        f.assinatura);
    execute format('revoke all on function %s from anon',          f.assinatura);
    execute format('grant execute on function %s to authenticated', f.assinatura);
    execute format('grant execute on function %s to service_role',  f.assinatura);
  end loop;

  -- Funções de trigger: ninguém precisa de EXECUTE para o trigger disparar.
  for f in
    select p.oid::regprocedure as assinatura
      from pg_proc p
     where p.pronamespace = 'public'::regnamespace
       and p.prorettype = 'trigger'::regtype
  loop
    execute format('revoke all on function %s from public', f.assinatura);
    execute format('revoke all on function %s from anon',   f.assinatura);
    execute format('revoke all on function %s from authenticated', f.assinatura);
  end loop;
end $$;
