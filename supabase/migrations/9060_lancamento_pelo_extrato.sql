-- =====================================================================
-- Portal Financeiro — BPO Dex Gold
-- 9060_lancamento_pelo_extrato.sql — marca o lançamento que nasceu do extrato
--
-- Faixa 9000–9999: território do cliente.
-- =====================================================================
--
-- Na PF, cada linha do extrato vira lançamento (9059). "Contas do mês" tem de
-- mostrar só as contas de verdade (fixas e as lançadas à mão), não os 120
-- Pix e compras do mês. A marca diz de onde o lançamento veio.
-- =====================================================================

alter table lancamento
  add column if not exists pelo_extrato boolean not null default false;

comment on column lancamento.pelo_extrato is
  'Criado por fn_lancar_pelo_extrato a partir de uma linha do extrato (9060): é um gasto realizado, não uma conta a pagar.';

-- O que a 9059 já tenha lançado pelo extrato.
update lancamento l set pelo_extrato = true
where not l.pelo_extrato and exists (
  select 1 from baixa b where b.lancamento_id = l.id and b.observacao = 'Lançado pelo extrato'
);

create or replace function fn_lancar_pelo_extrato(p_itens jsonb)
returns integer
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  it      jsonb;
  e       record;
  l       record;
  v_cat   record;
  v_lanc  uuid;
  v_baixa uuid;
  v_user  uuid := auth.uid();
  v_texto text;
  v_n     integer := 0;
begin
  perform fn_exigir_operador();

  if jsonb_typeof(p_itens) <> 'array' or jsonb_array_length(p_itens) = 0 then
    raise exception 'Nenhuma linha escolhida.';
  end if;

  for it in select * from jsonb_array_elements(p_itens) loop
    select * into e from fn_extrato_para_conciliar((it ->> 'extrato_item_id')::uuid);

    select coalesce(nullif(btrim(ei.memo), ''), nullif(btrim(ei.descricao), ''), 'Extrato') into v_texto
    from extrato_item ei where ei.id = (it ->> 'extrato_item_id')::uuid;

    if it ? 'lancamento_id' and nullif(it ->> 'lancamento_id', '') is not null then
      perform 1 from lancamento where id = (it ->> 'lancamento_id')::uuid for update;
      select v.*, lc.modelo_id into l
      from vw_lancamento v join lancamento lc on lc.id = v.id
      where v.id = (it ->> 'lancamento_id')::uuid;

      if not found then raise exception 'Título não encontrado.'; end if;
      if l.entidade_id <> e.entidade_id then
        raise exception 'O título "%" é de outra entidade.', l.descricao;
      end if;
      if l.natureza <> e.natureza then
        raise exception 'O título "%" é a %, e a linha do extrato é %.', l.descricao, l.natureza,
          case when e.natureza = 'receber' then 'uma entrada' else 'uma saída' end;
      end if;
      if l.situacao not in ('aberto', 'parcial', 'vencido', 'parcial_vencido') or l.saldo <= 0 then
        raise exception 'O título "%" não está em aberto.', l.descricao;
      end if;

      if abs(l.saldo - e.valor) > 0.005 then
        if l.modelo_id is null then
          raise exception 'O título "%" tem saldo de % e a linha do extrato é %.',
            l.descricao, fn_brl(l.saldo), fn_brl(e.valor);
        end if;
        -- Conta fixa de valor variável: o valor do mês é o que foi pago.
        update lancamento set valor = l.valor - l.saldo + e.valor where id = l.id;
      end if;
      v_lanc := l.id;
    else
      select c.id, c.natureza, c.ativa, c.codigo, c.nome into v_cat
      from categoria c where c.id = (it ->> 'categoria_id')::uuid;

      if v_cat.id is null then raise exception 'Escolha a categoria de "%".', v_texto; end if;
      if not v_cat.ativa then raise exception 'A categoria % está inativa.', v_cat.nome; end if;
      if v_cat.natureza <> e.natureza then
        raise exception 'A categoria % · % é de %, e "%" é %.', v_cat.codigo, v_cat.nome,
          case v_cat.natureza when 'pagar' then 'saída' else 'entrada' end, v_texto,
          case e.natureza when 'pagar' then 'uma saída' else 'uma entrada' end;
      end if;

      insert into lancamento (entidade_id, natureza, categoria_id, descricao, emissao, vencimento,
                              competencia, valor, conta_prevista_id, criado_por, pelo_extrato)
      values (e.entidade_id, e.natureza, v_cat.id, left(v_texto, 200), e.data, e.data,
              date_trunc('month', e.data)::date, e.valor, e.conta_id, v_user, true)
      returning id into v_lanc;

      if nullif(btrim(it ->> 'regra'), '') is not null then
        insert into categoria_regra (entidade_id, padrao, categoria_id, criado_por)
        values (e.entidade_id, it ->> 'regra', v_cat.id, v_user)
        on conflict do nothing;
      end if;
    end if;

    insert into baixa (lancamento_id, conta_id, data, valor, observacao, criado_por)
    values (v_lanc, e.conta_id, e.data, e.valor, 'Lançado pelo extrato', v_user)
    returning id into v_baixa;

    insert into conciliacao (extrato_item_id, baixa_id, automatica, conciliado_por)
    values ((it ->> 'extrato_item_id')::uuid, v_baixa, false, v_user);

    v_n := v_n + 1;
  end loop;

  return v_n;
end;
$$;

revoke all on function fn_lancar_pelo_extrato(jsonb) from public, anon;
grant execute on function fn_lancar_pelo_extrato(jsonb) to authenticated, service_role;
