-- =====================================================================
-- Portal Financeiro — BPO Dex Gold
-- 9067_categoria_venda_aurora.sql — categoria própria para a venda à Aurora
--
-- Faixa 9000–9999: território do cliente.
-- =====================================================================
--
-- Em A receber, a venda de ouro à AURORA MINERALS (a refinaria, CNPJ
-- 52.285.473/0001-86) se misturava às vendas de balcão em "1.2 Venda de
-- mercadorias e serviços". Pedido do usuário (13/11/2026): categoria
-- "Venda Aurora".
--   · categoria 1.3 Venda Aurora (receber, filha de 1 Receitas);
--   · o título da venda nasce nela quando o cliente é a Aurora
--     (fn_categoria_da_venda, chamada por fn_trg_venda_balcao_lancamento);
--   · os títulos que já existem passam para ela.
-- =====================================================================

insert into categoria (codigo, nome, natureza, operacional, pai_id, escopo)
select '1.3', 'Venda Aurora', 'receber', true, (select id from categoria where codigo = '1'), 'pj'
where not exists (select 1 from categoria where codigo = '1.3');

-- Categoria do título de uma venda: 1.3 para a Aurora, 1.2 para o resto.
create or replace function fn_categoria_da_venda(p_cliente uuid)
returns uuid
language sql
stable
set search_path = public, pg_temp
as $$
  select id from categoria
  where codigo = case
    when exists (select 1 from cliente where id = p_cliente and documento = '52285473000186') then '1.3'
    else '1.2'
  end;
$$;

-- Só o trigger usa; não é RPC.
revoke all on function fn_categoria_da_venda(uuid) from public, anon, authenticated;

-- Igual à 9016, mudando só a linha da categoria.
create or replace function fn_trg_venda_balcao_lancamento()
returns trigger
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_cat    uuid;
  v_lan    uuid;
  v_conta  uuid;
  v_itens  integer;
  v_bruto  numeric;
  v_total  numeric;
  v_obs    text := 'Recebimento à vista da venda nº ' || new.numero;
begin
  -- ------------------------------------------------------- confirmação
  if new.situacao = 'confirmada' then
    -- Idempotente: reconfirmar não duplica o título.
    if exists (select 1 from lancamento where venda_balcao_id = new.id and not cancelado) then
      return null;
    end if;

    select count(*), coalesce(sum(valor_total), 0) into v_itens, v_bruto
    from venda_balcao_item where venda_balcao_id = new.id;

    if v_itens = 0 then
      raise exception 'Venda nº % não tem itens.', new.numero
        using errcode = 'check_violation';
    end if;

    v_total := round(v_bruto - new.desconto, 2);
    if v_total <= 0 then
      raise exception 'Desconto de % zera a venda nº % (itens somam %).',
        fn_brl(new.desconto), new.numero, fn_brl(v_bruto)
        using errcode = 'check_violation';
    end if;

    v_cat := fn_categoria_da_venda(new.cliente_id);

    insert into lancamento (
      entidade_id, natureza, categoria_id, descricao, documento,
      emissao, vencimento, competencia, valor,
      venda_balcao_id, cliente_id, automatico, criado_por
    )
    values (
      new.entidade_id, 'receber', v_cat,
      'Venda nº ' || new.numero || coalesce(' — NF ' || new.nf_saida, ''),
      new.nf_saida,
      new.data, coalesce(new.vencimento, new.data), new.competencia, v_total,
      new.id, new.cliente_id, true, new.criado_por
    )
    returning id into v_lan;

    -- À vista: o dinheiro já entrou. Sem conta escolhida, vai para a primeira
    -- conta ativa da empresa, como a compra faz; sem nenhuma, o título fica
    -- aberto para a operadora baixar.
    if not new.a_prazo then
      v_conta := new.conta_id;
      if v_conta is null then
        select id into v_conta
        from conta where entidade_id = new.entidade_id and ativa
        order by created_at limit 1;
      end if;

      if v_conta is not null then
        insert into baixa (lancamento_id, conta_id, data, valor, observacao, criado_por)
        values (v_lan, v_conta, new.data, v_total, v_obs, new.criado_por);
      end if;
    end if;

    return null;
  end if;

  -- ------------------------------------------------------- cancelamento
  if new.situacao = 'cancelada' and old.situacao = 'confirmada' then
    select id into v_lan
    from lancamento where venda_balcao_id = new.id and not cancelado;

    if v_lan is null then
      return null;
    end if;

    if exists (
      select 1 from baixa b join conciliacao c on c.baixa_id = b.id
      where b.lancamento_id = v_lan
    ) then
      raise exception 'O recebimento da venda nº % já foi conciliado com o extrato. Desfaça a conciliação antes de cancelar.', new.numero
        using errcode = 'check_violation';
    end if;

    -- Baixa lançada à mão é dinheiro que alguém registrou como recebido:
    -- cancelar a venda por cima esconderia isso. A automática sai junto.
    if exists (
      select 1 from baixa b
      where b.lancamento_id = v_lan and b.observacao is distinct from v_obs
    ) then
      raise exception 'A venda nº % já tem recebimento lançado em Pagar / Receber. Estorne a baixa antes de cancelar.', new.numero
        using errcode = 'check_violation';
    end if;

    delete from baixa where lancamento_id = v_lan;

    update lancamento
       set cancelado = true,
           cancelado_motivo = 'Venda nº ' || new.numero || ' cancelada: ' || new.cancelada_motivo
     where id = v_lan;
  end if;

  return null;
end;
$$;

-- Os títulos de venda à Aurora que já existem (inclusive cancelados: o
-- histórico fica na mesma categoria). O trigger de lançamento manual (9023)
-- só age para `authenticated`; aqui roda como dono do banco.
update lancamento l
   set categoria_id = (select id from categoria where codigo = '1.3')
  from venda_balcao v
  join cliente c on c.id = v.cliente_id
 where l.venda_balcao_id = v.id
   and c.documento = '52285473000186'
   and l.categoria_id is distinct from (select id from categoria where codigo = '1.3');
