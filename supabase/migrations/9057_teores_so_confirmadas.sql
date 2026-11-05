-- =====================================================================
-- Portal Financeiro — BPO Dex Gold
-- 9057_teores_so_confirmadas.sql — o resumo por quilate conta só confirmadas
--
-- Faixa 9000–9999: território do cliente.
-- =====================================================================
--
-- Decidido com o usuário (05/11/2026): a aba Compras não mostra rascunho
-- (NF em rascunho "não entra"), e o filtro de situação abre em Confirmadas.
-- Até aqui fn_teores_periodo contava tudo o que não era cancelado, rascunho
-- incluído; o resumo da tela e o relatório em PDF (relatorioTeores.ts) leem
-- esta função, então passam a contar só a compra confirmada.
--
-- Mesma assinatura e mesmo corpo da 9050; muda só o filtro de situação.
-- =====================================================================

create or replace function fn_teores_periodo(p_entidade uuid, p_de date default null, p_ate date default null)
returns table (
  teor_id        smallint,
  metal          text,
  rotulo         text,
  ordem          smallint,
  gramas_brutas  numeric,
  gramas_finas   numeric,
  compras        integer
)
language sql
stable
set search_path = public, pg_temp
as $$
  with c as (
    select c.id, c.peso_bruto_g
      from compra c
     where c.entidade_id = p_entidade
       and c.situacao = 'confirmada'
       and c.data between coalesce(p_de, date '1900-01-01') and coalesce(p_ate, date '2999-12-31')
  )
  select t.id, t.metal::text, t.rotulo::text, t.ordem,
         sum(ci.gramas_brutas),
         case when t.metal = 'ouro' then sum(ci.gramas_finas_declaradas) end,
         count(distinct ci.compra_id)::int
    from c
    join compra_item ci on ci.compra_id = c.id
    join teor t on t.id = ci.teor_id
   group by t.id, t.metal, t.rotulo, t.ordem
  union all
  select null, null, 'Sem teor', 999::smallint, coalesce(sum(c.peso_bruto_g), 0), null, count(*)::int
    from c
   where not exists (select 1 from compra_item ci where ci.compra_id = c.id)
  having count(*) > 0
  order by 4;
$$;

revoke all on function fn_teores_periodo(uuid, date, date) from public, anon;
grant execute on function fn_teores_periodo(uuid, date, date) to authenticated, service_role;

comment on function fn_teores_periodo(uuid, date, date) is
  'Gramas por teor das compras CONFIRMADAS da entidade no período (9057). A linha de teor_id nulo soma as confirmadas ainda sem teor.';

-- ---------------------------------------------------------------------
-- Verificação (desfeita no fim)
-- ---------------------------------------------------------------------
do $$
declare
  v_ent  uuid;
  v_cli  uuid;
  v_rasc uuid;
  v_conf uuid;
begin
  begin
    insert into entidade (tipo, nome) values ('pj', '__verificacao_9057__') returning id into v_ent;
    v_cli := fn_garantir_cliente('{"documento": "99.888.777/0001-57", "nome": "Vendedor Teste 9057"}');

    insert into compra (entidade_id, cliente_id, data, valor_pago, forma_pagamento, situacao, peso_bruto_g)
    values (v_ent, v_cli, current_date, 1000, 'pix', 'rascunho', 10)
    returning id into v_rasc;
    perform fn_definir_teores_compra(v_rasc, '[{"teor_id": 18, "gramas": 10}]');

    -- Confirmada como na 9053: conta da entidade e compra já nascendo confirmada.
    insert into conta (entidade_id, nome, saldo_inicial, data_inicial) values (v_ent, 'Conta teste', 0, current_date - 10);
    insert into compra (entidade_id, cliente_id, data, valor_pago, forma_pagamento, nf_entrada, situacao, peso_bruto_g)
    values (v_ent, v_cli, current_date, 500, 'dinheiro', '9057', 'confirmada', 4)
    returning id into v_conf;
    perform fn_definir_teores_compra(v_conf, '[{"teor_id": 18, "gramas": 4}]');

    if (select gramas_brutas from fn_teores_periodo(v_ent) where teor_id = 18) is distinct from 4
       or (select compras from fn_teores_periodo(v_ent) where teor_id = 18) is distinct from 1 then
      raise exception 'fn_teores_periodo contou o rascunho: % g',
        (select gramas_brutas from fn_teores_periodo(v_ent) where teor_id = 18);
    end if;

    raise exception '__ok_9057__';
  exception when raise_exception then
    if sqlerrm <> '__ok_9057__' then raise; end if;
  end;
end $$;
