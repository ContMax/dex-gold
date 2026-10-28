-- =====================================================================
-- Portal Financeiro — BPO Dex Gold
-- 9052_teor_outros_metais.sql — o teor Outros metais
--
-- Faixa 9000–9999: território do cliente.
-- =====================================================================
--
-- Igual à Prata (9050), só para controle: as gramas somam no peso que
-- fecha a nota, mas ficam fora do ouro puro. vw_compra, vw_movimento_ouro
-- e fn_teores_periodo já contam o fino só de metal = 'ouro', então nada
-- além do teor muda. A pureza 1 existe só para o check da tabela; não
-- entra em cálculo nenhum. Ver docs/client/calculo-ouro-puro.md.
-- =====================================================================

insert into teor (id, metal, rotulo, pureza, aproximado, ordem)
values (90, 'outros', 'Outros metais', 1, false, 11)
on conflict (id) do nothing;

-- ---------------------------------------------------------------------
-- Verificação (desfeita no fim)
-- ---------------------------------------------------------------------
do $$
declare
  v_ent    uuid;
  v_cli    uuid;
  v_compra uuid;
  v        record;
begin
  begin
    insert into entidade (tipo, nome) values ('pj', '__verificacao_9052__') returning id into v_ent;
    v_cli := fn_garantir_cliente('{"documento": "99.888.777/0001-52", "nome": "Vendedor Teste 9052"}');
    insert into compra (entidade_id, cliente_id, data, valor_pago, forma_pagamento, situacao, peso_bruto_g)
    values (v_ent, v_cli, current_date, 1000, 'pix', 'rascunho', 13)
    returning id into v_compra;

    perform fn_definir_teores_compra(v_compra,
      '[{"teor_id": 18, "gramas": 10}, {"teor_id": 90, "gramas": 3}]');

    select * into v from vw_compra where id = v_compra;
    if v.gramas_brutas <> 13 or v.gramas_finas_declaradas <> 7.1 or v.teor_declarado_medio <> 0.71 then
      raise exception 'vw_compra: bruto %, fino %, teor %', v.gramas_brutas, v.gramas_finas_declaradas, v.teor_declarado_medio;
    end if;

    if (select gramas_finas from fn_teores_periodo(v_ent) where teor_id = 90) is not null
       or (select metal from fn_teores_periodo(v_ent) where teor_id = 90) <> 'outros' then
      raise exception 'fn_teores_periodo contou outros metais no ouro puro';
    end if;

    raise exception '__ok_9052__';
  exception when raise_exception then
    if sqlerrm <> '__ok_9052__' then raise; end if;
  end;
end $$;
