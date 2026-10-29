-- =====================================================================
-- Portal Financeiro — BPO Dex Gold
-- 9055_nota_cancelada_no_bling.sql — nota cancelada no Bling, cancelada aqui
--
-- Faixa 9000–9999: território do cliente.
-- =====================================================================
--
-- Até aqui o automático do Bling (9042) só criava: a NF-e cancelada no Bling
-- depois de importada continuava confirmada no portal, com título e baixa
-- contando no saldo (NF 145 da L'FEMME, 29/10/2026). Decidido em 29/10/2026:
-- a nota cancelada no Bling cancela a compra ou a venda dela aqui. Ela fica
-- na lista, como cancelada, e sai dos totais, do saldo e do DRE.
--
--   · compra_cancelada_trg — compra confirmada que vira cancelada desfaz o
--     financeiro, como a venda de balcão já faz (9016): a baixa automática
--     sai e o título é cancelado. Baixa lançada à mão ou conciliada recusa,
--     e compra que já está numa leva também. Vale para qualquer cancelamento
--     de compra, não só o do Bling.
--   · fn_bling_cancelar_nota — o que as Edge Functions chamam quando a nota
--     está cancelada no Bling (webhook ou varredura). Cancela e registra em
--     integracao.bling_nota; se o banco recusar, registra o erro, e a
--     varredura tenta de novo.
-- =====================================================================

-- ---------------------------------------------------------------------
-- Compra cancelada desfaz o título
-- ---------------------------------------------------------------------
-- A baixa automática nasce na mesma transação do título (fn_trg_compra_lancamento),
-- então tem o mesmo created_at. Qualquer outra é dinheiro que alguém registrou à mão.
create or replace function fn_trg_compra_cancelada()
returns trigger
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_lan record;
  v_nf  text := coalesce(' NF ' || new.nf_entrada, '');
begin
  select id, created_at into v_lan
  from lancamento where compra_id = new.id and not cancelado;

  if v_lan.id is null then
    return null;
  end if;

  if new.lote_id is not null then
    raise exception 'A compra%já está numa leva. Tire-a da leva antes de cancelar.', v_nf || ' '
      using errcode = 'check_violation';
  end if;

  if exists (
    select 1 from baixa b join conciliacao c on c.baixa_id = b.id
    where b.lancamento_id = v_lan.id
  ) then
    raise exception 'O pagamento da compra%já foi conciliado com o extrato. Desfaça a conciliação antes de cancelar.', v_nf || ' '
      using errcode = 'check_violation';
  end if;

  if exists (
    select 1 from baixa b
    where b.lancamento_id = v_lan.id and b.created_at <> v_lan.created_at
  ) then
    raise exception 'A compra%já tem pagamento lançado em Pagar / Receber. Estorne a baixa antes de cancelar.', v_nf || ' '
      using errcode = 'check_violation';
  end if;

  delete from baixa where lancamento_id = v_lan.id;

  update lancamento
     set cancelado = true,
         cancelado_motivo = 'Compra cancelada: ' || new.cancelada_motivo
   where id = v_lan.id;

  return null;
end;
$$;

revoke all on function fn_trg_compra_cancelada() from public;

drop trigger if exists compra_cancelada_trg on compra;
create trigger compra_cancelada_trg
  after update of situacao on compra
  for each row
  when (old.situacao = 'confirmada' and new.situacao = 'cancelada')
  execute function fn_trg_compra_cancelada();

-- ---------------------------------------------------------------------
-- Registro: novo estado
-- ---------------------------------------------------------------------
alter table integracao.bling_nota drop constraint bling_nota_estado;
alter table integracao.bling_nota add constraint bling_nota_estado
  check (estado in ('pendente', 'importada', 'rascunho', 'ignorada', 'erro', 'cancelada'));

-- ---------------------------------------------------------------------
-- Nota cancelada no Bling (só service_role)
-- ---------------------------------------------------------------------
-- Acha a compra ou a venda pela chave (ou pelo registro da nota) e cancela;
-- os triggers desfazem o financeiro. Devolve o estado gravado:
--   cancelada — cancelou aqui, ou não havia nada importado da nota;
--   erro      — o banco recusou (baixa à mão, conciliação, leva): a mensagem diz
--               o quê, e a varredura tenta de novo;
--   ignorada  — nota que o automático nunca viu e que não tem compra nem venda
--               aqui: nada a fazer, e nada é registrado.
create or replace function fn_bling_cancelar_nota(
  p_entidade uuid,
  p_bling_id bigint,
  p_origem   text,
  p_tipo     smallint default null,
  p_numero   text default null,
  p_chave    text default null
)
returns text
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_visto  boolean;
  v_reg_c  uuid;
  v_reg_v  uuid;
  v_compra uuid;
  v_venda  uuid;
  v_nf     text := coalesce(nullif(ltrim(p_numero, '0'), ''), p_numero);
  v_motivo text;
  v_estado text;
  v_msg    text;
begin
  perform fn_exigir_operador();
  v_motivo := 'NF ' || coalesce(v_nf, p_bling_id::text) || ' cancelada no Bling';

  select n.compra_id, n.venda_balcao_id into v_reg_c, v_reg_v
  from integracao.bling_nota n
  where n.entidade_id = p_entidade and n.bling_id = p_bling_id;
  v_visto := found;

  select c.id into v_compra from compra c
  where c.entidade_id = p_entidade and c.situacao <> 'cancelada'
    and (c.nf_entrada_chave = p_chave or c.id = v_reg_c)
  limit 1;

  select v.id into v_venda from venda_balcao v
  where v.entidade_id = p_entidade and v.situacao <> 'cancelada'
    and (v.nf_saida_chave = p_chave or v.id = v_reg_v)
  limit 1;

  if v_compra is null and v_venda is null and not v_visto then
    return 'ignorada';
  end if;

  begin
    if v_compra is not null then
      update compra set situacao = 'cancelada', cancelada_motivo = v_motivo where id = v_compra;
      v_msg := 'Cancelada no Bling: a compra foi cancelada aqui.';
    elsif v_venda is not null then
      update venda_balcao set situacao = 'cancelada', cancelada_motivo = v_motivo where id = v_venda;
      v_msg := 'Cancelada no Bling: a venda foi cancelada aqui.';
    else
      v_msg := 'Cancelada no Bling. Não havia compra nem venda dela aqui.';
    end if;
    v_estado := 'cancelada';
  exception when others then
    v_estado := 'erro';
    v_msg := 'Cancelada no Bling, mas não deu para cancelar aqui: ' || sqlerrm;
  end;

  insert into integracao.bling_nota as n (
    entidade_id, bling_id, origem, estado, mensagem, tipo, numero, chave,
    compra_id, venda_balcao_id, tentativas, processada_em
  ) values (
    p_entidade, p_bling_id, p_origem, v_estado, v_msg, p_tipo, p_numero, p_chave,
    v_compra, v_venda, 1, now()
  )
  on conflict (entidade_id, bling_id) do update set
    origem          = excluded.origem,
    estado          = excluded.estado,
    mensagem        = excluded.mensagem,
    tipo            = coalesce(excluded.tipo, n.tipo),
    numero          = coalesce(excluded.numero, n.numero),
    chave           = coalesce(excluded.chave, n.chave),
    compra_id       = coalesce(excluded.compra_id, n.compra_id),
    venda_balcao_id = coalesce(excluded.venda_balcao_id, n.venda_balcao_id),
    tentativas      = n.tentativas + 1,
    processada_em   = now();

  return v_estado;
end;
$$;

revoke all on function fn_bling_cancelar_nota(uuid, bigint, text, smallint, text, text) from public, anon, authenticated;
grant execute on function fn_bling_cancelar_nota(uuid, bigint, text, smallint, text, text) to service_role;

-- ---------------------------------------------------------------------
-- Verificação: desfeita pelo rollback do sub-bloco.
-- ---------------------------------------------------------------------
do $$
declare
  v_ent    uuid;
  v_conta  uuid;
  v_chave  text := '43261099999999000191550010000005501000005509';
  v_chave2 text := '43261099999999000191550010000005511000005514';
  r        record;
  v_lan    uuid;
  v_est    text;
begin
  begin
    insert into entidade (tipo, nome) values ('pj', '__verificacao_9055__') returning id into v_ent;
    insert into conta (entidade_id, nome, saldo_inicial, data_inicial)
      values (v_ent, 'Conta teste', 0, current_date - 10) returning id into v_conta;
    insert into integracao.bling_conexao (entidade_id, chave) values (v_ent, 'VERIFICACAO_9055');

    -- compra confirmada com baixa automática, cancelada no Bling
    select * into r from fn_importar_compra_nfe(
      v_ent, '{"documento": "99.888.777/0001-44", "nome": "Vendedora Teste 9055"}',
      jsonb_build_object('data', current_date, 'valor_pago', 1200, 'forma_pagamento', 'dinheiro',
                         'nf_entrada', '550', 'nf_entrada_chave', v_chave, 'peso_bruto_g', 3.5));
    if r.situacao <> 'confirmada' then raise exception 'compra de teste ficou % (%)', r.situacao, r.mensagem; end if;
    perform fn_bling_nota_receber(v_ent, 901, 'webhook');
    perform fn_bling_nota_resultado(v_ent, 901, 'importada', null, 0::smallint, '000550', v_chave, r.compra_id, null);
    select id into v_lan from lancamento where compra_id = r.compra_id;
    if not exists (select 1 from baixa where lancamento_id = v_lan) then raise exception 'compra de teste sem baixa automática'; end if;

    v_est := fn_bling_cancelar_nota(v_ent, 901, 'webhook', 0::smallint, '000550', v_chave);
    if v_est <> 'cancelada' then raise exception 'cancelamento devolveu %', v_est; end if;
    if (select situacao::text from compra where id = r.compra_id) <> 'cancelada' then raise exception 'compra não foi cancelada'; end if;
    if (select cancelada_motivo from compra where id = r.compra_id) <> 'NF 550 cancelada no Bling' then
      raise exception 'motivo inesperado: %', (select cancelada_motivo from compra where id = r.compra_id);
    end if;
    if not (select cancelado from lancamento where id = v_lan) then raise exception 'título da compra não foi cancelado'; end if;
    if exists (select 1 from baixa where lancamento_id = v_lan) then raise exception 'baixa automática ficou'; end if;
    if (select estado from integracao.bling_nota where entidade_id = v_ent and bling_id = 901) <> 'cancelada' then
      raise exception 'registro da nota não ficou cancelada';
    end if;

    -- baixa lançada à mão: recusa, e o registro fica em erro
    select * into r from fn_importar_compra_nfe(
      v_ent, '{"documento": "99.888.777/0001-44"}',
      jsonb_build_object('data', current_date, 'valor_pago', 800, 'forma_pagamento', 'dinheiro',
                         'nf_entrada', '551', 'nf_entrada_chave', v_chave2, 'peso_bruto_g', 2));
    select id into v_lan from lancamento where compra_id = r.compra_id;
    delete from baixa where lancamento_id = v_lan;
    insert into baixa (lancamento_id, conta_id, data, valor, created_at)
      values (v_lan, v_conta, current_date, 800, now() + interval '1 minute');
    v_est := fn_bling_cancelar_nota(v_ent, 902, 'varredura', 0::smallint, '551', v_chave2);
    if v_est <> 'erro' then raise exception 'baixa à mão não impediu o cancelamento (%)', v_est; end if;
    if (select situacao::text from compra where id = r.compra_id) <> 'confirmada' then raise exception 'compra com baixa à mão foi cancelada'; end if;
    if not exists (select 1 from fn_bling_notas_a_refazer(v_ent) where bling_id = 902) then
      raise exception 'cancelamento recusado não volta para a fila';
    end if;

    -- nota nunca vista e sem nada aqui: nada é registrado
    if fn_bling_cancelar_nota(v_ent, 903, 'varredura', 0::smallint, '552', '43261099999999000191550010000005521000005520') <> 'ignorada' then
      raise exception 'nota desconhecida não foi ignorada';
    end if;
    if exists (select 1 from integracao.bling_nota where entidade_id = v_ent and bling_id = 903) then
      raise exception 'nota desconhecida foi registrada';
    end if;

    if has_function_privilege('anon', 'fn_bling_cancelar_nota(uuid, bigint, text, smallint, text, text)', 'execute')
       or has_function_privilege('authenticated', 'fn_bling_cancelar_nota(uuid, bigint, text, smallint, text, text)', 'execute') then
      raise exception 'fn_bling_cancelar_nota alcançável fora da service_role';
    end if;

    raise exception '__ok_9055__';
  exception when raise_exception then
    if sqlerrm <> '__ok_9055__' then
      raise;
    end if;
  end;
end $$;
