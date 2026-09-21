-- =====================================================================
-- Portal Financeiro — BPO Dex Gold
-- 9017_verificar_venda_balcao.sql — provar que a 9016 vale
--
-- Faixa 9000–9999: território do cliente.
-- =====================================================================
--
-- Quarta vez neste formato (9010, 9012, 9014), com uma diferença: aqui o
-- teste gera lançamento e baixa, e apagar isso à mão seria frágil. Tudo roda
-- dentro de um sub-bloco que termina levantando '__ok_9017__'; o handler
-- captura só essa exceção, e o rollback do sub-bloco desfaz venda, título,
-- baixa e a conta/empresa de teste. Qualquer outra exceção sobe e FALHA a
-- migration. Não deixa dado — só a sequência do `numero`, que é reposta no fim.
-- =====================================================================

do $$
declare
  v_ent    uuid;
  v_ent2   uuid;
  v_conta  uuid;
  v_conta2 uuid;
  v_id     uuid;
  v_id2    uuid;
  v_lan    record;
  v_n      integer;
  v_total  numeric;
begin
  select id into v_ent from entidade order by created_at limit 1;
  if v_ent is null then
    raise notice '9017: nenhuma entidade cadastrada — verificação pulada.';
    return;
  end if;

  begin
    -- Conta e segunda empresa só existem dentro deste bloco.
    insert into conta (entidade_id, nome, data_inicial)
    values (v_ent, '__verificacao_9017__', current_date)
    returning id into v_conta;

    insert into entidade (tipo, nome)
    select tipo, '__verificacao_9017__' from entidade where id = v_ent
    returning id into v_ent2;

    insert into conta (entidade_id, nome, data_inicial)
    values (v_ent2, '__verificacao_9017__ B', current_date)
    returning id into v_conta2;

    ---------------------------------------------------------------- 1
    begin
      insert into venda_balcao (entidade_id, a_prazo) values (v_ent, true);
      raise exception 'venda_balcao_prazo_coerente NAO impediu a prazo sem vencimento';
    exception when check_violation then null;
    end;

    ---------------------------------------------------------------- 2
    begin
      insert into venda_balcao (entidade_id, vencimento) values (v_ent, current_date + 10);
      raise exception 'venda_balcao_prazo_coerente NAO impediu vencimento a vista';
    exception when check_violation then null;
    end;

    ---------------------------------------------------------------- 3
    begin
      insert into venda_balcao (entidade_id, a_prazo, vencimento) values (v_ent, true, current_date - 1);
      raise exception 'venda_balcao_prazo_coerente NAO impediu vencimento antes da data';
    exception when check_violation then null;
    end;

    ---------------------------------------------------------------- 4
    begin
      insert into venda_balcao (entidade_id, situacao) values (v_ent, 'cancelada');
      raise exception 'venda_balcao_cancelada_exige_motivo NAO exigiu motivo';
    exception when check_violation then null;
    end;

    ---------------------------------------------------------------- 5
    begin
      insert into venda_balcao (entidade_id, nf_saida) values (v_ent, '12A');
      raise exception 'venda_balcao_nf_formato NAO impediu letra na NF';
    exception when check_violation then null;
    end;

    ---------------------------------------------------------------- 6
    begin
      insert into venda_balcao (entidade_id, forma_recebimento) values (v_ent, 'cheque');
      raise exception 'venda_balcao_forma_valida NAO impediu forma desconhecida';
    exception when check_violation then null;
    end;

    ---------------------------------------------------------------- 7
    begin
      insert into venda_balcao (entidade_id, conta_id) values (v_ent, v_conta2);
      raise exception 'fn_trg_venda_balcao_edicao NAO impediu conta de outra empresa';
    exception when check_violation then null;
    end;

    ---------------------------------------------------------------- 8
    -- Confirmar sem itens.
    insert into venda_balcao (entidade_id) values (v_ent) returning id into v_id;
    begin
      update venda_balcao set situacao = 'confirmada' where id = v_id;
      raise exception 'fn_trg_venda_balcao_lancamento NAO impediu venda sem itens';
    exception when check_violation then null;
    end;

    ---------------------------------------------------------------- 9
    -- Desconto que zera a venda.
    insert into venda_balcao_item (venda_balcao_id, descricao, quantidade, valor_unitario)
    values (v_id, 'Item de teste', 1, 10);
    update venda_balcao set desconto = 10 where id = v_id;
    begin
      update venda_balcao set situacao = 'confirmada' where id = v_id;
      raise exception 'fn_trg_venda_balcao_lancamento NAO impediu desconto que zera a venda';
    exception when check_violation then null;
    end;

    ---------------------------------------------------------------- 10
    -- À vista: 2 × 50 + 1 × 15,50 − 5,50 = 110,00, título 1.2 já baixado.
    insert into venda_balcao (entidade_id, conta_id, forma_recebimento, desconto)
    values (v_ent, v_conta, 'dinheiro', 5.50)
    returning id into v_id;
    insert into venda_balcao_item (venda_balcao_id, descricao, quantidade, valor_unitario) values
      (v_id, 'Anel', 2, 50),
      (v_id, 'Conserto de corrente', 1, 15.50);
    update venda_balcao set situacao = 'confirmada' where id = v_id;

    select l.*, cat.codigo as cat_codigo into v_lan
    from lancamento l join categoria cat on cat.id = l.categoria_id
    where l.venda_balcao_id = v_id and not l.cancelado;

    if v_lan.id is null then
      raise exception 'confirmar a venda NAO gerou lancamento';
    end if;
    if v_lan.natureza <> 'receber' or v_lan.cat_codigo <> '1.2' then
      raise exception 'lancamento da venda veio % / categoria %', v_lan.natureza, v_lan.cat_codigo;
    end if;
    if v_lan.valor <> 110.00 then
      raise exception 'lancamento da venda veio com valor % (esperado 110,00)', v_lan.valor;
    end if;
    if v_lan.vencimento <> current_date then
      raise exception 'venda a vista venceu em % (esperado hoje)', v_lan.vencimento;
    end if;
    if (select situacao from vw_lancamento where id = v_lan.id) <> 'quitado' then
      raise exception 'venda a vista NAO nasceu quitada';
    end if;
    if not exists (select 1 from baixa where lancamento_id = v_lan.id and conta_id = v_conta and valor = 110.00) then
      raise exception 'baixa a vista NAO caiu na conta escolhida';
    end if;

    select total into v_total from vw_venda_balcao where id = v_id;
    if v_total <> 110.00 then
      raise exception 'vw_venda_balcao.total veio % (esperado 110,00)', v_total;
    end if;

    ---------------------------------------------------------------- 11
    -- Reconfirmar não duplica.
    update venda_balcao set situacao = 'confirmada' where id = v_id;
    select count(*) into v_n from lancamento where venda_balcao_id = v_id and not cancelado;
    if v_n <> 1 then
      raise exception 'reconfirmar gerou % lancamentos', v_n;
    end if;

    ---------------------------------------------------------------- 12
    begin
      insert into venda_balcao_item (venda_balcao_id, descricao, quantidade, valor_unitario)
      values (v_id, 'Depois', 1, 1);
      raise exception 'fn_trg_venda_balcao_item_trava NAO travou item em venda confirmada';
    exception when check_violation then null;
    end;

    ---------------------------------------------------------------- 13
    begin
      update venda_balcao set desconto = 0 where id = v_id;
      raise exception 'fn_trg_venda_balcao_edicao NAO travou desconto em venda confirmada';
    exception when check_violation then null;
    end;

    -- NF continua editável depois de confirmada.
    update venda_balcao set nf_saida = '123' where id = v_id;

    ---------------------------------------------------------------- 14
    begin
      update venda_balcao set situacao = 'rascunho' where id = v_id;
      raise exception 'fn_trg_venda_balcao_edicao NAO impediu voltar para rascunho';
    exception when check_violation then null;
    end;

    ---------------------------------------------------------------- 15
    -- Cancelar: a baixa automática sai e o título é cancelado.
    update venda_balcao set situacao = 'cancelada', cancelada_motivo = 'teste' where id = v_id;
    if exists (select 1 from lancamento where venda_balcao_id = v_id and not cancelado) then
      raise exception 'cancelar a venda NAO cancelou o titulo';
    end if;
    if exists (select 1 from baixa where lancamento_id = v_lan.id) then
      raise exception 'cancelar a venda NAO removeu a baixa automatica';
    end if;

    begin
      update venda_balcao set observacao = 'x' where id = v_id;
      raise exception 'fn_trg_venda_balcao_edicao NAO travou venda cancelada';
    exception when check_violation then null;
    end;

    ---------------------------------------------------------------- 16
    -- A prazo: título aberto, vencimento informado, sem baixa.
    insert into venda_balcao (entidade_id, a_prazo, vencimento, forma_recebimento)
    values (v_ent, true, current_date + 30, 'boleto')
    returning id into v_id2;
    insert into venda_balcao_item (venda_balcao_id, descricao, quantidade, valor_unitario)
    values (v_id2, 'Pingente', 1, 300);
    update venda_balcao set situacao = 'confirmada' where id = v_id2;

    select * into v_lan from lancamento where venda_balcao_id = v_id2 and not cancelado;
    if v_lan.vencimento <> current_date + 30 then
      raise exception 'venda a prazo venceu em % (esperado hoje + 30)', v_lan.vencimento;
    end if;
    if exists (select 1 from baixa where lancamento_id = v_lan.id) then
      raise exception 'venda a prazo NAO deveria nascer baixada';
    end if;

    ---------------------------------------------------------------- 17
    -- Baixa lançada à mão impede o cancelamento.
    insert into baixa (lancamento_id, conta_id, data, valor) values (v_lan.id, v_conta, current_date, 100);
    begin
      update venda_balcao set situacao = 'cancelada', cancelada_motivo = 'teste' where id = v_id2;
      raise exception 'cancelamento NAO respeitou a baixa manual';
    exception when check_violation then null;
    end;

    raise exception '__ok_9017__';
  exception when raise_exception then
    if sqlerrm <> '__ok_9017__' then
      raise;
    end if;
  end;

  -- O rollback não devolve número de sequência: sem venda real ainda, a
  -- primeira venda de verdade volta a ser a nº 1.
  if not exists (select 1 from venda_balcao) then
    perform setval(pg_get_serial_sequence('venda_balcao', 'numero'), 1, false);
  end if;

  raise notice 'venda_balcao: constraints, travas, titulo a vista/a prazo e cancelamento estao valendo.';
end $$;
