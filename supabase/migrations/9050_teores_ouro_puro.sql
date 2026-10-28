-- =====================================================================
-- Portal Financeiro — BPO Dex Gold
-- 9050_teores_ouro_puro.sql — 10k e 12k separados, pureza comercial,
-- prata fora do ouro puro
--
-- Faixa 9000–9999: território do cliente.
-- =====================================================================
--
-- Decidido com o usuário (28/10/2026), ver docs/client/calculo-ouro-puro.md:
--
--   · "10/12k" deixa de ser faixa: o id 10 vira 10k (as compras já lançadas
--     nele ficam como 10k) e nasce o 12k (id 12). Os dois com 0,41.
--   · A pureza passa a ser a da operação, não a teórica:
--       10k 0,41 · 12k 0,41 · 14k 0,58 · 16k 0,66 · 18k 0,71
--       20/21k 0,80 · 22k 0,91 · 24k 0,99
--   · Ouro puro = gramas brutas × pureza. A tabela nova vale também para o
--     que já foi lançado: compra_item.pureza_declarada é recalculada (a
--     coluna gerada gramas_finas_declaradas acompanha). Isso desfaz, de
--     propósito, o "pureza é snapshot" da 0002 para este histórico.
--   · Prata é um teor da compra (o id 92 vira só "Prata"): soma no peso que
--     fecha a nota, mas não entra no ouro puro. vw_compra,
--     vw_movimento_ouro e fn_teores_periodo passam a contar o fino só do
--     ouro.
-- =====================================================================

-- ---------------------------------------------------------------------
-- Tabela de teores
-- ---------------------------------------------------------------------
update teor set rotulo = '10k', aproximado = false where id = 10;

insert into teor (id, metal, rotulo, pureza, aproximado, ordem)
values (12, 'ouro', '12k', 0.41, false, 2)
on conflict (id) do nothing;

update teor t
   set pureza = v.pureza, ordem = v.ordem
  from (values
    (10, 0.41000,  1),
    (12, 0.41000,  2),
    (14, 0.58000,  3),
    (16, 0.66000,  4),
    (18, 0.71000,  5),
    (20, 0.80000,  6),
    (22, 0.91000,  7),
    (24, 0.99000,  8),
    (92, 0.92500,  9),
    (95, 0.95000, 10)
  ) as v (id, pureza, ordem)
 where t.id = v.id;

update teor set rotulo = 'Prata' where id = 92;

comment on column teor.pureza is
  'Fração de metal fino usada no ouro puro (gramas brutas × pureza). Tabela da operação desde a 9050: 18k = 0,71. Na prata não entra no ouro puro.';

-- ---------------------------------------------------------------------
-- O histórico passa a seguir a tabela nova
-- ---------------------------------------------------------------------
update compra_item ci
   set pureza_declarada = t.pureza
  from teor t
 where t.id = ci.teor_id
   and ci.pureza_declarada is distinct from t.pureza;

-- ---------------------------------------------------------------------
-- vw_compra: corpo da 9035; o fino e o teor médio contam só ouro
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
  c.cliente_id
from compra c
left join pessoa p on p.id = c.pessoa_id
left join cliente cl on cl.id = c.cliente_id
left join itens i on i.compra_id = c.id
left join lote l on l.id = c.lote_id
left join apuracao a on a.compra_id = c.id;

-- ---------------------------------------------------------------------
-- vw_movimento_ouro: corpo da 0004; o estoque de ouro não leva a prata
-- ---------------------------------------------------------------------
create or replace view vw_movimento_ouro
with (security_invoker = true) as
select
  c.entidade_id,
  c.data                                      as data,
  'entrada'                                   as tipo,
  c.id                                        as compra_id,
  null::uuid                                  as leva_id,
  coalesce(a.peso_fino, i.gramas_finas_declaradas) as gramas_finas,
  (a.peso_fino is not null)                   as apurado,
  c.valor_pago                                as valor
from compra c
join (
  select ci.compra_id, sum(ci.gramas_finas_declaradas) as gramas_finas_declaradas
  from compra_item ci join teor t on t.id = ci.teor_id
  where t.metal = 'ouro'
  group by ci.compra_id
) i on i.compra_id = c.id
left join apuracao a on a.compra_id = c.id
where c.situacao = 'confirmada'

union all

select
  c.entidade_id,
  lv.data_envio                               as data,
  'saida'                                     as tipo,
  c.id                                        as compra_id,
  lv.id                                       as leva_id,
  -coalesce(a.peso_fino, i.gramas_finas_declaradas),
  (a.peso_fino is not null),
  null::numeric
from compra c
join lote lt on lt.id = c.lote_id
join leva lv on lv.id = lt.leva_id
join (
  select ci.compra_id, sum(ci.gramas_finas_declaradas) as gramas_finas_declaradas
  from compra_item ci join teor t on t.id = ci.teor_id
  where t.metal = 'ouro'
  group by ci.compra_id
) i on i.compra_id = c.id
left join apuracao a on a.compra_id = c.id
where c.situacao = 'confirmada'
  and lv.situacao <> 'aberta'
  and lv.data_envio is not null;

-- ---------------------------------------------------------------------
-- fn_teores_periodo: ganha o metal; a prata não tem ouro puro
-- ---------------------------------------------------------------------
drop function if exists fn_teores_periodo(uuid, date, date);

create function fn_teores_periodo(p_entidade uuid, p_de date default null, p_ate date default null)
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
       and c.situacao <> 'cancelada'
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
    if (select string_agg(rotulo, ',' order by ordem) from teor where metal in ('ouro', 'prata'))
       <> '10k,12k,14k,16k,18k,20/21k,22k,24k,Prata' then
      raise exception 'teores fora de ordem';
    end if;
    if exists (select 1 from compra_item ci join teor t on t.id = ci.teor_id
                where ci.pureza_declarada <> t.pureza) then
      raise exception 'item com pureza antiga';
    end if;

    insert into entidade (tipo, nome) values ('pj', '__verificacao_9050__') returning id into v_ent;
    v_cli := fn_garantir_cliente('{"documento": "99.888.777/0001-50", "nome": "Vendedor Teste 9050"}');
    insert into compra (entidade_id, cliente_id, data, valor_pago, forma_pagamento, situacao, peso_bruto_g)
    values (v_ent, v_cli, current_date, 1000, 'pix', 'rascunho', 15)
    returning id into v_compra;

    perform fn_definir_teores_compra(v_compra,
      '[{"teor_id": 18, "gramas": 10}, {"teor_id": 92, "gramas": 5}]');

    select * into v from vw_compra where id = v_compra;
    if v.gramas_brutas <> 15 or v.gramas_finas_declaradas <> 7.1 or v.teor_declarado_medio <> 0.71 then
      raise exception 'vw_compra: bruto %, fino %, teor %', v.gramas_brutas, v.gramas_finas_declaradas, v.teor_declarado_medio;
    end if;

    if (select gramas_finas from fn_teores_periodo(v_ent) where teor_id = 92) is not null
       or (select gramas_finas from fn_teores_periodo(v_ent) where teor_id = 18) <> 7.1 then
      raise exception 'fn_teores_periodo contou a prata no ouro puro';
    end if;

    if has_function_privilege('anon', 'fn_teores_periodo(uuid, date, date)', 'execute') then
      raise exception 'anon executa fn_teores_periodo';
    end if;

    raise exception '__ok_9050__';
  exception when raise_exception then
    if sqlerrm <> '__ok_9050__' then raise; end if;
  end;
end $$;
