-- =====================================================================
-- Portal Financeiro — BPO Dex Gold
-- 9053_compra_enviado.sql — "Enviado" (sim/não) na compra
--
-- Faixa 9000–9999: território do cliente.
-- =====================================================================
--
-- Decidido com o usuário (28/10/2026): uma coluna Enviado, sim ou não, ao
-- lado da Situação em Compras. Por enquanto só isso: sem data e sem ligação
-- com leva/lote (que nunca foram usados). Marcado à mão por admin/operador:
-- a policy compra_upd (pode_operar) já cobre, e nenhum trigger de compra
-- olha esta coluna (todos são "update of" outras colunas).
-- =====================================================================

alter table compra add column if not exists enviado boolean not null default false;

comment on column compra.enviado is
  'Marcado à mão em Compras (sim/não), só para controle. Não mexe em lançamento, alerta nem estoque.';

-- ---------------------------------------------------------------------
-- vw_compra: corpo da 9050, com enviado no fim
-- ---------------------------------------------------------------------
create or replace view vw_compra
with (security_invoker = true) as
with itens as (
  select
    ci.compra_id,
    sum(ci.gramas_brutas) as gramas_brutas,
    sum(ci.gramas_finas_declaradas) filter (where t.metal = 'ouro') as gramas_finas_declaradas,
    sum(ci.gramas_finas_declaradas) filter (where t.metal = 'ouro')
      / nullif(sum(ci.gramas_brutas) filter (where t.metal = 'ouro'), 0) as teor_declarado_medio,
    string_agg(t.rotulo || ' ' || trim(to_char(ci.gramas_brutas, 'FM999990.999')) || ' g', ' · ' order by t.ordem) as composicao
  from compra_item ci
  join teor t on t.id = ci.teor_id
  group by ci.compra_id
)
select
  c.id,
  c.entidade_id,
  c.pessoa_id,
  coalesce(p.cpf, cl.documento) as cpf,
  coalesce(p.nome, cl.nome) as pessoa_nome,
  c.data,
  c.competencia,
  c.valor_pago,
  c.forma_pagamento,
  c.nf_entrada,
  c.situacao,
  c.lote_id,
  l.numero_controle,
  l.leva_id,
  i.gramas_brutas,
  i.gramas_finas_declaradas,
  i.teor_declarado_medio,
  i.composicao,
  a.peso_fino as gramas_finas_apuradas,
  a.teor_apurado,
  round(c.valor_pago / nullif(coalesce(i.gramas_brutas, c.peso_bruto_g), 0), 2) as custo_grama_bruta,
  round(c.valor_pago / nullif(i.gramas_finas_declaradas, 0), 2) as custo_grama_fina_declarada,
  round(c.valor_pago / nullif(a.peso_fino, 0), 2) as custo_grama_fina_apurada,
  round(i.teor_declarado_medio - a.teor_apurado, 5) as desvio_teor,
  round(i.gramas_finas_declaradas - a.peso_fino, 4) as desvio_gramas_finas,
  a.venda_id,
  c.created_at,
  c.peso_bruto_g,
  c.nf_entrada_chave,
  c.cliente_id,
  c.enviado
from compra c
left join pessoa p on p.id = c.pessoa_id
left join cliente cl on cl.id = c.cliente_id
left join itens i on i.compra_id = c.id
left join lote l on l.id = c.lote_id
left join apuracao a on a.compra_id = c.id;

-- ---------------------------------------------------------------------
-- Verificação (desfeita no fim)
-- ---------------------------------------------------------------------
do $$
declare
  v_ent    uuid;
  v_conta  uuid;
  v_cli    uuid;
  v_compra uuid;
  v_lanc   integer;
  v_alerta integer;
begin
  begin
    insert into entidade (tipo, nome) values ('pj', '__verificacao_9053__') returning id into v_ent;
    insert into conta (entidade_id, nome, saldo_inicial, data_inicial) values (v_ent, 'Conta teste', 0, current_date - 10) returning id into v_conta;
    v_cli := fn_garantir_cliente('{"documento": "99.888.777/0001-53", "nome": "Vendedor Teste 9053"}');
    insert into compra (entidade_id, cliente_id, data, valor_pago, forma_pagamento, nf_entrada, situacao)
    values (v_ent, v_cli, current_date, 1000, 'dinheiro', '9053', 'confirmada')
    returning id into v_compra;

    if (select enviado from vw_compra where id = v_compra) is distinct from false then
      raise exception 'compra nova não nasceu com enviado = false';
    end if;

    select count(*) into v_lanc from lancamento where compra_id = v_compra;
    select count(*) into v_alerta from alerta where compra_id = v_compra;

    update compra set enviado = true where id = v_compra;

    if (select enviado from vw_compra where id = v_compra) is distinct from true then
      raise exception 'vw_compra não mostrou o enviado';
    end if;
    if (select count(*) from lancamento where compra_id = v_compra) <> v_lanc
       or (select count(*) from alerta where compra_id = v_compra) <> v_alerta then
      raise exception 'marcar enviado gerou lançamento ou alerta';
    end if;

    raise exception '__ok_9053__';
  exception when raise_exception then
    if sqlerrm <> '__ok_9053__' then raise; end if;
  end;
end $$;
