-- =====================================================================
-- Portal Financeiro — BPO Dex Gold
-- 9027_transferencia.sql — transferência entre contas e empresas com
--                           categoria certa, lista e cancelamento
--
-- Faixa 9000–9999: território do cliente.
-- =====================================================================
--
-- CATEGORIA
--
-- fn_transferir gravava a categoria '3' nos dois lados — inclusive no lado a
-- receber, sendo '3' de natureza `pagar`. Agora cada lado recebe uma folha
-- com a natureza certa, e a relação entre as empresas decide qual:
--
--   origem → destino          saída (pagar)             entrada (receber)
--   mesma empresa             3.4 Transf. — saída       3.3 Transf. — entrada
--   PF do sócio → PJ          3.4 Transf. — saída       3.1 Aporte do sócio
--   PJ → PF do sócio          3.2 Retirada do sócio     3.3 Transf. — entrada
--   PJ → PJ                   3.4 Transf. — saída       3.3 Transf. — entrada
--
-- Todas são não operacionais: movem caixa, não entram no DRE.
--
-- CANCELAMENTO
--
-- fn_cancelar_transferencia cancela os dois lançamentos (com motivo) e marca
-- a transferência. As baixas ficam — vw_saldo_conta, vw_fluxo_caixa e
-- vw_baixa_pendente já ignoram baixa de lançamento cancelado —, então o
-- saldo volta sem apagar histórico. Recusa se alguma das baixas já foi
-- conciliada com o extrato: aí o dinheiro andou de verdade no banco.
-- É ato de supervisão, como todo desfazer no projeto.
-- =====================================================================

-- ---------------------------------------------------------------- categorias
insert into categoria (codigo, nome, natureza, operacional) values
  ('3.3', 'Transferência entre contas — entrada', 'receber', false),
  ('3.4', 'Transferência entre contas — saída',   'pagar',   false)
on conflict (codigo) do nothing;

update categoria c set pai_id = p.id
from categoria p
where c.codigo in ('3.3', '3.4') and p.codigo = '3' and c.pai_id is null;

-- ---------------------------------------------------------------- tabela
alter table transferencia
  add column cancelada        boolean     not null default false,
  add column cancelada_motivo text,
  add column cancelada_em     timestamptz,
  add column cancelada_por    uuid references usuario (id),
  add constraint transferencia_cancelada_exige_motivo check (
    not cancelada or cancelada_motivo is not null
  );

-- ---------------------------------------------------------------- transferir
-- Corpo da 9021 (que já tinha a guarda e o criado_por), com a categoria por
-- lado, descrição padrão pelo tipo de movimento e validações com mensagem.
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
  v_tipo_o tipo_entidade; v_tipo_d tipo_entidade;
  v_cat_saida uuid; v_cat_entrada uuid;
  v_saida uuid; v_entrada uuid; v_tr uuid;
  v_desc  text;
  v_user  uuid := auth.uid();
  v_comp  date := date_trunc('month', p_data::timestamp)::date;
begin
  perform fn_exigir_operador();

  if p_conta_origem = p_conta_destino then
    raise exception 'Origem e destino são a mesma conta.' using errcode = 'check_violation';
  end if;
  if coalesce(p_valor, 0) <= 0 then
    raise exception 'O valor da transferência precisa ser maior que zero.' using errcode = 'check_violation';
  end if;

  select c.entidade_id, e.tipo into v_ent_o, v_tipo_o
  from conta c join entidade e on e.id = c.entidade_id
  where c.id = p_conta_origem and c.ativa;
  select c.entidade_id, e.tipo into v_ent_d, v_tipo_d
  from conta c join entidade e on e.id = c.entidade_id
  where c.id = p_conta_destino and c.ativa;
  if v_ent_o is null or v_ent_d is null then
    raise exception 'Conta de origem ou destino não encontrada ou inativa.';
  end if;

  if v_ent_o <> v_ent_d and v_tipo_o = 'pj' and v_tipo_d = 'pf' then
    select id into v_cat_saida from categoria where codigo = '3.2';
    v_desc := 'Retirada do sócio';
  else
    select id into v_cat_saida from categoria where codigo = '3.4';
  end if;

  if v_ent_o <> v_ent_d and v_tipo_o = 'pf' and v_tipo_d = 'pj' then
    select id into v_cat_entrada from categoria where codigo = '3.1';
    v_desc := 'Aporte do sócio';
  else
    select id into v_cat_entrada from categoria where codigo = '3.3';
  end if;

  v_desc := coalesce(nullif(trim(p_descricao), ''), v_desc,
                     case when v_ent_o = v_ent_d then 'Transferência entre contas'
                          else 'Transferência entre empresas' end);

  insert into lancamento (entidade_id, natureza, categoria_id, descricao,
                          emissao, vencimento, competencia, valor,
                          contraparte_entidade_id, automatico, criado_por)
  values (v_ent_o, 'pagar', v_cat_saida, v_desc, p_data, p_data, v_comp, p_valor,
          nullif(v_ent_d, v_ent_o), true, v_user)
  returning id into v_saida;

  insert into lancamento (entidade_id, natureza, categoria_id, descricao,
                          emissao, vencimento, competencia, valor,
                          contraparte_entidade_id, transferencia_par_id, automatico, criado_por)
  values (v_ent_d, 'receber', v_cat_entrada, v_desc, p_data, p_data, v_comp, p_valor,
          nullif(v_ent_o, v_ent_d), v_saida, true, v_user)
  returning id into v_entrada;

  update lancamento set transferencia_par_id = v_entrada where id = v_saida;

  insert into baixa (lancamento_id, conta_id, data, valor, criado_por)
  values (v_saida, p_conta_origem, p_data, p_valor, v_user),
         (v_entrada, p_conta_destino, p_data, p_valor, v_user);

  insert into transferencia (conta_origem_id, conta_destino_id, data, valor,
                             descricao, lancamento_saida_id, lancamento_entrada_id, criado_por)
  values (p_conta_origem, p_conta_destino, p_data, p_valor, v_desc, v_saida, v_entrada, v_user)
  returning id into v_tr;

  return v_tr;
end;
$$;

-- ---------------------------------------------------------------- cancelar
create or replace function fn_cancelar_transferencia(p_transferencia uuid, p_motivo text)
returns void
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  t record;
  v_motivo text := nullif(trim(p_motivo), '');
begin
  -- Supervisão, ou o próprio banco (sem JWT) / service_role.
  if not (pode_supervisionar() or coalesce(auth.jwt() ->> 'role', '') in ('', 'service_role')) then
    raise exception 'Só supervisão cancela transferência.' using errcode = 'insufficient_privilege';
  end if;

  if v_motivo is null then
    raise exception 'Informe o motivo do cancelamento.' using errcode = 'check_violation';
  end if;

  select * into t from transferencia where id = p_transferencia for update;
  if not found then
    raise exception 'Transferência não encontrada.';
  end if;
  if t.cancelada then
    raise exception 'Esta transferência já está cancelada.' using errcode = 'check_violation';
  end if;

  if exists (
    select 1 from baixa b join conciliacao k on k.baixa_id = b.id
    where b.lancamento_id in (t.lancamento_saida_id, t.lancamento_entrada_id)
  ) then
    raise exception 'Transferência já conciliada com o extrato não pode ser cancelada. Desfaça a conciliação antes.'
      using errcode = 'check_violation';
  end if;

  update lancamento
     set cancelado = true, cancelado_motivo = 'Transferência cancelada: ' || v_motivo
   where id in (t.lancamento_saida_id, t.lancamento_entrada_id);

  update transferencia
     set cancelada = true, cancelada_motivo = v_motivo,
         cancelada_em = now(), cancelada_por = auth.uid()
   where id = t.id;
end;
$$;

revoke all on function fn_transferir(uuid, uuid, date, numeric, text) from public, anon;
grant execute on function fn_transferir(uuid, uuid, date, numeric, text) to authenticated, service_role;
revoke all on function fn_cancelar_transferencia(uuid, text) from public, anon;
grant execute on function fn_cancelar_transferencia(uuid, text) to authenticated, service_role;

-- ---------------------------------------------------------------- lista
-- Uma linha por transferência, com as duas pontas resolvidas. A tela filtra
-- por `origem_entidade_id` OU `destino_entidade_id`.
create or replace view vw_transferencia
with (security_invoker = true) as
select
  t.id,
  t.data,
  t.valor,
  t.descricao,
  t.cancelada,
  t.cancelada_motivo,
  t.cancelada_em,
  t.created_at,
  co.id          as origem_conta_id,
  co.nome        as origem_conta_nome,
  co.banco       as origem_banco,
  eo.id          as origem_entidade_id,
  eo.nome        as origem_entidade_nome,
  cd.id          as destino_conta_id,
  cd.nome        as destino_conta_nome,
  cd.banco       as destino_banco,
  ed.id          as destino_entidade_id,
  ed.nome        as destino_entidade_nome,
  exists (
    select 1 from baixa b join conciliacao k on k.baixa_id = b.id
    where b.lancamento_id in (t.lancamento_saida_id, t.lancamento_entrada_id)
  )              as conciliada
from transferencia t
join conta co    on co.id = t.conta_origem_id
join entidade eo on eo.id = co.entidade_id
join conta cd    on cd.id = t.conta_destino_id
join entidade ed on ed.id = cd.entidade_id;

-- ---------------------------------------------------------------- verificação
-- Formato da 9017/9022: desfeita pelo rollback do sub-bloco.
do $$
declare
  v_pj   uuid; v_pf uuid;
  v_pj1  uuid; v_pj2 uuid; v_pf1 uuid;
  v_tr   uuid;
  v_s    text; v_e text;
  v_saldo numeric;
begin
  begin
    insert into entidade (tipo, nome) values ('pj', '__verificacao_9027__ PJ') returning id into v_pj;
    insert into entidade (tipo, nome) values ('pf', '__verificacao_9027__ PF') returning id into v_pf;
    insert into conta (entidade_id, nome, data_inicial) values (v_pj, '__v9027__ PJ 1', current_date) returning id into v_pj1;
    insert into conta (entidade_id, nome, data_inicial) values (v_pj, '__v9027__ PJ 2', current_date) returning id into v_pj2;
    insert into conta (entidade_id, nome, data_inicial) values (v_pf, '__v9027__ PF 1', current_date) returning id into v_pf1;

    -- Categoria por lado: (origem, destino) → (saída, entrada)
    v_tr := fn_transferir(v_pj1, v_pj2, current_date, 100);
    select cs.codigo, ce.codigo into v_s, v_e
    from transferencia t
    join lancamento ls on ls.id = t.lancamento_saida_id   join categoria cs on cs.id = ls.categoria_id
    join lancamento le on le.id = t.lancamento_entrada_id join categoria ce on ce.id = le.categoria_id
    where t.id = v_tr;
    if (v_s, v_e) <> ('3.4', '3.3') then raise exception 'mesma empresa: % / %', v_s, v_e; end if;

    v_tr := fn_transferir(v_pf1, v_pj1, current_date, 1000);
    select cs.codigo, ce.codigo into v_s, v_e
    from transferencia t
    join lancamento ls on ls.id = t.lancamento_saida_id   join categoria cs on cs.id = ls.categoria_id
    join lancamento le on le.id = t.lancamento_entrada_id join categoria ce on ce.id = le.categoria_id
    where t.id = v_tr;
    if (v_s, v_e) <> ('3.4', '3.1') then raise exception 'PF -> PJ: % / %', v_s, v_e; end if;

    v_tr := fn_transferir(v_pj1, v_pf1, current_date, 300);
    select cs.codigo, ce.codigo into v_s, v_e
    from transferencia t
    join lancamento ls on ls.id = t.lancamento_saida_id   join categoria cs on cs.id = ls.categoria_id
    join lancamento le on le.id = t.lancamento_entrada_id join categoria ce on ce.id = le.categoria_id
    where t.id = v_tr;
    if (v_s, v_e) <> ('3.2', '3.3') then raise exception 'PJ -> PF: % / %', v_s, v_e; end if;
    if (select descricao from transferencia where id = v_tr) <> 'Retirada do sócio' then
      raise exception 'descricao padrao da retirada errada';
    end if;

    -- Saldo da PJ 1: −100 + 1000 − 300 = 600
    select saldo_sistema into v_saldo from vw_saldo_conta where conta_id = v_pj1;
    if v_saldo <> 600 then raise exception 'saldo PJ1 antes de cancelar: %', v_saldo; end if;

    -- Cancelar a retirada devolve os 300 à PJ 1.
    perform fn_cancelar_transferencia(v_tr, 'teste');
    select saldo_sistema into v_saldo from vw_saldo_conta where conta_id = v_pj1;
    if v_saldo <> 900 then raise exception 'saldo PJ1 depois de cancelar: %', v_saldo; end if;
    if not (select cancelada from vw_transferencia where id = v_tr) then
      raise exception 'vw_transferencia nao mostrou a transferencia como cancelada';
    end if;

    begin
      perform fn_cancelar_transferencia(v_tr, 'de novo');
      raise exception 'fn_cancelar_transferencia NAO recusou cancelar duas vezes';
    exception when check_violation then null;
    end;

    begin
      perform fn_transferir(v_pj1, v_pj1, current_date, 1);
      raise exception 'fn_transferir NAO recusou origem = destino';
    exception when check_violation then null;
    end;

    raise exception '__ok_9027__';
  exception when raise_exception then
    if sqlerrm <> '__ok_9027__' then
      raise;
    end if;
  end;
end $$;
