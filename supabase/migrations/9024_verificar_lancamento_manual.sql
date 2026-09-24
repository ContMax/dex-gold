-- =====================================================================
-- Portal Financeiro — BPO Dex Gold
-- 9024_verificar_lancamento_manual.sql — provar que a 9023 vale, e que a
--                                        guarda de operador da 9020/9021
--                                        barra quem não tem cadastro
--
-- Faixa 9000–9999: território do cliente.
-- =====================================================================
--
-- Mesmo formato da 9017/9022 (sub-bloco que termina em '__ok_9024__' e é
-- desfeito pelo rollback), com uma novidade: as regras da 9023 só valem para
-- escrita vinda do app, então o teste ASSUME O PAPEL do app. Ele faz
-- `set local role authenticated` e injeta o JWT de um admin real de
-- `public.usuario`. Nada é gravado em nome dele: tudo é desfeito.
--
-- Depois troca o JWT por um `sub` que não existe em `usuario` — o autenticado
-- sem cadastro que a 9021 fecha — e confere que ele é barrado.
-- =====================================================================

do $$
declare
  v_admin   uuid;
  v_a       uuid;
  v_b       uuid;
  v_conta_a uuid;
  v_conta_b uuid;
  v_pessoa  uuid;
  v_cat_d   uuid;   -- despesa (pagar)
  v_cat_r   uuid;   -- receita (receber)
  v_lan     uuid;
  v_lan2    uuid;
  v_tr      uuid;
  v_comp    date;
  v_n       numeric;
begin
  select id into v_admin from usuario where ativo and papel = 'admin' order by created_at limit 1;
  if v_admin is null or not exists (select 1 from entidade) then
    raise notice '9024: sem admin ou sem entidade — verificação pulada.';
    return;
  end if;

  select id into v_cat_d from categoria where codigo = '2.3';   -- Despesas operacionais
  select id into v_cat_r from categoria where codigo = '1.9';   -- Outras receitas

  begin
    -- Fixtures como dono do banco.
    insert into entidade (tipo, nome)
    select tipo, '__verificacao_9024__ A' from entidade order by created_at limit 1
    returning id into v_a;
    insert into entidade (tipo, nome)
    select tipo, '__verificacao_9024__ B' from entidade order by created_at limit 1
    returning id into v_b;
    insert into conta (entidade_id, nome, data_inicial)
    values (v_a, '__verificacao_9024__ A', current_date) returning id into v_conta_a;
    insert into conta (entidade_id, nome, data_inicial)
    values (v_b, '__verificacao_9024__ B', current_date) returning id into v_conta_b;
    insert into pessoa (cpf, nome) values ('99999999998', '__verificacao_9024__')
    returning id into v_pessoa;
    insert into compra (entidade_id, pessoa_id, data, valor_pago, forma_pagamento)
    values (v_a, v_pessoa, current_date, 1234, 'pix');

    -- A partir daqui, o app, logado como admin.
    perform set_config('request.jwt.claims',
      json_build_object('sub', v_admin, 'role', 'authenticated')::text, true);
    set local role authenticated;

    ---------------------------------------------------------------- 1
    begin
      insert into lancamento (entidade_id, natureza, descricao, vencimento, competencia, valor)
      values (v_a, 'pagar', 'sem categoria', current_date, current_date, 10);
      raise exception '9023 NAO exigiu categoria';
    exception when check_violation then null;
    end;

    ---------------------------------------------------------------- 2
    begin
      insert into lancamento (entidade_id, natureza, categoria_id, descricao, vencimento, competencia, valor)
      values (v_a, 'pagar', v_cat_r, 'receita em a pagar', current_date, current_date, 10);
      raise exception '9023 NAO impediu categoria de natureza trocada';
    exception when check_violation then null;
    end;

    ---------------------------------------------------------------- 3
    begin
      insert into lancamento (entidade_id, natureza, categoria_id, descricao, vencimento, competencia, valor, automatico)
      values (v_a, 'pagar', v_cat_d, 'automatico digitado', current_date, current_date, 10, true);
      raise exception '9023 NAO impediu usuario de criar lancamento automatico';
    exception when check_violation then null;
    end;

    ---------------------------------------------------------------- 4
    begin
      insert into lancamento (entidade_id, natureza, categoria_id, descricao, vencimento, competencia, valor, conta_prevista_id)
      values (v_a, 'pagar', v_cat_d, 'conta de outra empresa', current_date, current_date, 10, v_conta_b);
      raise exception '9023 NAO impediu conta prevista de outra empresa';
    exception when check_violation then null;
    end;

    ---------------------------------------------------------------- 5
    -- Válido, com competência no meio do mês: grava no dia 1.
    insert into lancamento (entidade_id, natureza, categoria_id, descricao, vencimento, competencia, valor, criado_por)
    values (v_a, 'pagar', v_cat_d, '__verificacao_9024__', current_date,
            date_trunc('month', current_date)::date + 14, 100, v_admin)
    returning id, competencia into v_lan, v_comp;
    if v_comp <> date_trunc('month', current_date)::date then
      raise exception '9023 NAO normalizou competencia para o dia 1: %', v_comp;
    end if;

    ---------------------------------------------------------------- 6
    begin
      update lancamento set entidade_id = v_b where id = v_lan;
      raise exception '9023 NAO impediu trocar a empresa do lancamento';
    exception when check_violation then null;
    end;

    ---------------------------------------------------------------- 7
    -- Com baixa de 40: valor não desce abaixo de 40, e não cancela.
    insert into baixa (lancamento_id, conta_id, data, valor, criado_por)
    values (v_lan, v_conta_a, current_date, 40, v_admin);

    begin
      update lancamento set valor = 30 where id = v_lan;
      raise exception '9023 NAO impediu valor abaixo do ja baixado';
    exception when check_violation then null;
    end;

    update lancamento set valor = 50, descricao = '__verificacao_9024__ editado' where id = v_lan;

    begin
      update lancamento set cancelado = true, cancelado_motivo = 'teste' where id = v_lan;
      raise exception '9023 NAO impediu cancelar lancamento com baixa';
    exception when check_violation then null;
    end;

    ---------------------------------------------------------------- 8
    -- Sem baixa: cancela com motivo; depois de cancelado, não muda mais.
    insert into lancamento (entidade_id, natureza, categoria_id, descricao, vencimento, competencia, valor)
    values (v_a, 'receber', v_cat_r, '__verificacao_9024__ 2', current_date, current_date, 10)
    returning id into v_lan2;

    update lancamento set cancelado = true, cancelado_motivo = 'teste' where id = v_lan2;

    begin
      update lancamento set descricao = 'mudou' where id = v_lan2;
      raise exception '9023 NAO travou lancamento cancelado';
    exception when check_violation then null;
    end;

    ---------------------------------------------------------------- 9
    -- Automático (da transferência) não se edita pelo app — mas a própria
    -- fn_transferir, que roda como dono, continua escrevendo.
    v_tr := fn_transferir(v_conta_a, v_conta_b, current_date, 25, '__verificacao_9024__');

    begin
      update lancamento set descricao = 'mudou'
      where id = (select lancamento_saida_id from transferencia where id = v_tr);
      raise exception '9023 NAO travou edicao de lancamento automatico';
    exception when check_violation then null;
    end;

    ---------------------------------------------------------------- 10
    -- Admin enxerga o acumulado; autenticado sem cadastro, não.
    if fn_acumulado_mes(v_a, v_pessoa, current_date, null) <> 1234 then
      raise exception 'fn_acumulado_mes NAO respondeu para admin';
    end if;

    perform set_config('request.jwt.claims',
      json_build_object('sub', gen_random_uuid(), 'role', 'authenticated')::text, true);

    v_n := fn_acumulado_mes(v_a, v_pessoa, current_date, null);
    if v_n <> 0 then
      raise exception 'fn_acumulado_mes respondeu % para usuario sem cadastro', v_n;
    end if;

    begin
      perform fn_transferir(v_conta_a, v_conta_b, current_date, 1, 'intruso');
      raise exception 'fn_transferir NAO barrou usuario sem cadastro';
    exception when insufficient_privilege then null;
    end;

    reset role;
    perform set_config('request.jwt.claims', '', true);

    raise exception '__ok_9024__';
  exception when raise_exception then
    if sqlerrm <> '__ok_9024__' then
      raise;
    end if;
  end;

  reset role;
  perform set_config('request.jwt.claims', '', true);

  raise notice 'lancamento manual: regras da 9023 e guarda de operador valendo pelo papel do app.';
end $$;
