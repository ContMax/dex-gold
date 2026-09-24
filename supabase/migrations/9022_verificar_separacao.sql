-- =====================================================================
-- Portal Financeiro — BPO Dex Gold
-- 9022_verificar_separacao.sql — provar que 9018–9021 valem
--
-- Faixa 9000–9999: território do cliente.
-- =====================================================================
--
-- Mesmo formato da 9017: tudo roda num sub-bloco que termina levantando
-- '__ok_9022__'. O handler captura só essa exceção, e o rollback do sub-bloco
-- desfaz as duas empresas de teste, contas, pessoa, compras, alertas,
-- lançamentos, baixas e a transferência. Qualquer outra exceção sobe e FALHA
-- a migration. Não deixa dado.
--
-- Roda sem JWT (db push), então a guarda de operador deixa passar — o que
-- também prova que ela não trava o próprio banco nem o pg_cron. O bloqueio
-- do autenticado sem cadastro é conferido à mão, pelo app.
-- =====================================================================

do $$
declare
  v_a       uuid;
  v_b       uuid;
  v_conta_a uuid;
  v_conta_b uuid;
  v_pessoa  uuid;
  v_ca1     uuid;
  v_ca2     uuid;
  v_leva_b  uuid;
  v_lan     uuid;
  v_tr      uuid;
  v_n       numeric;
  v_ok      boolean;
  f         record;
begin
  if not exists (select 1 from entidade) then
    raise notice '9022: nenhuma entidade cadastrada — verificação pulada.';
    return;
  end if;

  begin
    insert into entidade (tipo, nome)
    select tipo, '__verificacao_9022__ A' from entidade order by created_at limit 1
    returning id into v_a;

    insert into entidade (tipo, nome)
    select tipo, '__verificacao_9022__ B' from entidade order by created_at limit 1
    returning id into v_b;

    insert into conta (entidade_id, nome, data_inicial)
    values (v_a, '__verificacao_9022__ A', current_date)
    returning id into v_conta_a;

    insert into conta (entidade_id, nome, data_inicial)
    values (v_b, '__verificacao_9022__ B', current_date)
    returning id into v_conta_b;

    insert into pessoa (cpf, nome) values ('99999999999', '__verificacao_9022__')
    returning id into v_pessoa;

    ---------------------------------------------------------------- 1
    -- Teto por empresa: R$ 20.000 em A e R$ 20.000 em B, mesmo CPF e mês.
    -- Com o teto de R$ 35.000, A enxerga só os seus R$ 20.000.
    insert into compra (entidade_id, pessoa_id, data, valor_pago, forma_pagamento)
    values (v_a, v_pessoa, current_date, 20000, 'pix') returning id into v_ca1;

    insert into compra (entidade_id, pessoa_id, data, valor_pago, forma_pagamento)
    values (v_b, v_pessoa, current_date, 20000, 'pix');

    v_n := fn_acumulado_mes(v_a, v_pessoa, current_date, null);
    if v_n <> 20000 then
      raise exception 'fn_acumulado_mes somou outra empresa: % em vez de 20000', v_n;
    end if;

    if fn_avaliar_compra(v_ca1) <> 0 then
      raise exception 'fn_avaliar_compra bloqueou por teto usando compra de outra empresa';
    end if;

    ---------------------------------------------------------------- 2
    -- Segunda compra em A estoura o teto de A: bloqueio, e o alerta é de A.
    insert into compra (entidade_id, pessoa_id, data, valor_pago, forma_pagamento)
    values (v_a, v_pessoa, current_date, 20000, 'pix') returning id into v_ca2;

    if fn_avaliar_compra(v_ca2) < 1 then
      raise exception 'fn_avaliar_compra NAO bloqueou acumulado de 40000 dentro da mesma empresa';
    end if;

    if exists (select 1 from alerta where compra_id = v_ca2 and entidade_id is distinct from v_a) then
      raise exception 'alerta da compra NAO herdou a empresa da compra';
    end if;

    ---------------------------------------------------------------- 3
    -- Alerta de leva herda a empresa da leva.
    insert into leva (entidade_id, numero) values (v_b, 1) returning id into v_leva_b;
    insert into alerta (regra, severidade, leva_id, mensagem)
    values ('__verificacao_9022__', 'aviso', v_leva_b, 'teste');

    if not exists (select 1 from alerta where leva_id = v_leva_b and entidade_id = v_b) then
      raise exception 'alerta da leva NAO herdou a empresa da leva';
    end if;

    ---------------------------------------------------------------- 4
    -- Alerta sem compra, leva nem apuração não diz de quem é: recusado.
    begin
      insert into alerta (regra, severidade, mensagem) values ('__verificacao_9022__', 'aviso', 'orfao');
      raise exception 'alerta.entidade_id NOT NULL NAO recusou alerta sem origem';
    exception when not_null_violation then null;
    end;

    ---------------------------------------------------------------- 5
    -- Painel: cada empresa conta só os próprios alertas.
    select alertas_bloqueio >= 1 and alertas_aviso = 0 into v_ok
    from vw_painel_financeiro where entidade_id = v_a;
    if not coalesce(v_ok, false) then
      raise exception 'vw_painel_financeiro de A NAO contou (so) os alertas de A';
    end if;

    select alertas_bloqueio = 0 and alertas_aviso = 1 into v_ok
    from vw_painel_financeiro where entidade_id = v_b;
    if not coalesce(v_ok, false) then
      raise exception 'vw_painel_financeiro de B contou alerta de outra empresa';
    end if;

    ---------------------------------------------------------------- 6
    -- Baixa de título de A na conta de B: recusada. Na conta de A: passa.
    insert into lancamento (entidade_id, natureza, descricao, vencimento, competencia, valor)
    values (v_a, 'pagar', '__verificacao_9022__', current_date,
            date_trunc('month', current_date)::date, 100)
    returning id into v_lan;

    begin
      insert into baixa (lancamento_id, conta_id, data, valor) values (v_lan, v_conta_b, current_date, 100);
      raise exception 'fn_trg_baixa_mesma_entidade NAO impediu baixa na conta de outra empresa';
    exception when check_violation then null;
    end;

    insert into baixa (lancamento_id, conta_id, data, valor) values (v_lan, v_conta_a, current_date, 40);

    begin
      update baixa set conta_id = v_conta_b where lancamento_id = v_lan;
      raise exception 'fn_trg_baixa_mesma_entidade NAO impediu mover baixa para conta de outra empresa';
    exception when check_violation then null;
    end;

    ---------------------------------------------------------------- 7
    -- Transferência entre empresas continua funcionando: cada lado na sua conta.
    v_tr := fn_transferir(v_conta_a, v_conta_b, current_date, 50, '__verificacao_9022__');

    if (select count(*)
          from transferencia t
          join lancamento l on l.id in (t.lancamento_saida_id, t.lancamento_entrada_id)
          join baixa bx     on bx.lancamento_id = l.id
          join conta c      on c.id = bx.conta_id and c.entidade_id = l.entidade_id
         where t.id = v_tr) <> 2 then
      raise exception 'fn_transferir NAO gerou uma baixa por lado, cada uma na conta da propria empresa';
    end if;

    ---------------------------------------------------------------- 8
    -- Nenhuma função security definer de public executável por anon, fora as
    -- quatro de papel (abertas de propósito, 9005) e funções de trigger.
    for f in
      select p.oid::regprocedure as assinatura
        from pg_proc p
       where p.pronamespace = 'public'::regnamespace
         and p.prosecdef
         and p.prokind = 'f'
         and p.prorettype not in ('trigger'::regtype, 'event_trigger'::regtype)
         and p.proname not in ('fn_papel_atual', 'is_admin', 'pode_supervisionar', 'pode_operar')
    loop
      if has_function_privilege('anon', f.assinatura, 'execute') then
        raise exception '% continua executavel por anon', f.assinatura;
      end if;
    end loop;

    raise exception '__ok_9022__';
  exception when raise_exception then
    if sqlerrm <> '__ok_9022__' then
      raise;
    end if;
  end;

  raise notice 'separacao por entidade: alerta, baixa, teto mensal e guarda de operador estao valendo.';
end $$;
