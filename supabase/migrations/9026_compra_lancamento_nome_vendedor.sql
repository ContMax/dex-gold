-- =====================================================================
-- Portal Financeiro — BPO Dex Gold
-- 9026_compra_lancamento_nome_vendedor.sql — o título da compra diz de quem
--
-- Faixa 9000–9999: território do cliente.
-- =====================================================================
--
-- Com a NF fora da tela de compra (9025), todo título a pagar nascia como
-- "Compra de ouro — NF s/n", e a lista de Pagar/Receber virava uma coluna de
-- linhas iguais. Agora: "Compra de ouro — <vendedor>", com " · NF <n>" quando
-- a nota existir. Só muda o que nasce daqui em diante; títulos já gravados
-- ficam como estão.
--
-- Corpo da 0007_financeiro_regras.sql:351, mudando apenas a descrição.
-- =====================================================================

create or replace function fn_trg_compra_lancamento()
returns trigger
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_cat  uuid;
  v_lan  uuid;
  v_conta uuid;
  v_nome text;
begin
  if new.situacao <> 'confirmada' then
    return null;
  end if;

  -- Idempotente: reconfirmar uma compra não duplica o título.
  if exists (select 1 from lancamento where compra_id = new.id and not cancelado) then
    return null;
  end if;

  select id into v_cat from categoria where codigo = '2.1';
  select nome into v_nome from pessoa where id = new.pessoa_id;

  insert into lancamento (
    entidade_id, natureza, categoria_id, descricao, documento,
    emissao, vencimento, competencia, valor,
    compra_id, pessoa_id, automatico, criado_por
  )
  values (
    new.entidade_id, 'pagar', v_cat,
    'Compra de ouro — ' || coalesce(v_nome, 'vendedor não identificado')
      || coalesce(' · NF ' || new.nf_entrada, ''),
    new.nf_entrada,
    new.data, new.data, new.competencia, new.valor_pago,
    new.id, new.pessoa_id, true, new.criado_por
  )
  returning id into v_lan;

  -- Pagamento é à vista, na hora. Se houver conta padrão da entidade, já
  -- baixa; se não houver, o título fica aberto para a operadora quitar.
  select id into v_conta
  from conta where entidade_id = new.entidade_id and ativa
  order by created_at limit 1;

  if v_conta is not null then
    insert into baixa (lancamento_id, conta_id, data, valor, criado_por)
    values (v_lan, v_conta, new.data, new.valor_pago, new.criado_por);
  end if;

  return null;
end;
$$;

revoke all on function fn_trg_compra_lancamento() from public, anon, authenticated;

-- Verificação no formato da 9017/9022: desfeita pelo rollback do sub-bloco.
do $$
declare
  v_ent    uuid;
  v_pessoa uuid;
  v_compra uuid;
  v_desc   text;
begin
  if not exists (select 1 from entidade) then
    raise notice '9026: nenhuma entidade — verificação pulada.';
    return;
  end if;

  begin
    insert into entidade (tipo, nome)
    select tipo, '__verificacao_9026__' from entidade order by created_at limit 1
    returning id into v_ent;
    insert into pessoa (cpf, nome) values ('99999999997', 'Fulano de Teste 9026')
    returning id into v_pessoa;

    insert into compra (entidade_id, pessoa_id, data, valor_pago, forma_pagamento, situacao)
    values (v_ent, v_pessoa, current_date, 100, 'pix', 'confirmada')
    returning id into v_compra;

    select descricao into v_desc from lancamento where compra_id = v_compra;
    if v_desc is distinct from 'Compra de ouro — Fulano de Teste 9026' then
      raise exception 'titulo da compra sem NF saiu como: %', v_desc;
    end if;

    raise exception '__ok_9026__';
  exception when raise_exception then
    if sqlerrm <> '__ok_9026__' then
      raise;
    end if;
  end;
end $$;
