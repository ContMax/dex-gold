-- =====================================================================
-- Portal Financeiro — BPO Dex Gold
-- 9043_compra_teor_manual.sql — o teor da compra, informado à mão
--
-- Faixa 9000–9999: território do cliente.
-- =====================================================================
--
-- A NF-e de entrada traz o peso bruto (compra.peso_bruto_g, 9030), mas não
-- o teor. Na PLANILHA V.O o teor vem do balcão, em gramas por coluna
-- (10/12k, 14k, 16k, 18k, 20/21k, 22k, 24k), e uma compra mistura teores:
-- em outubro/2026, 6 das 28 compras da VO tinham mais de um.
--
-- Decidido com o usuário (20/10/2026): o teor entra só na compra, em
-- gramas por teor, e a soma precisa fechar o peso da nota. A estrutura já
-- existe desde a 0002 — compra_item, uma linha por teor, com a pureza
-- copiada e as gramas finas geradas — e a vw_compra já calcula composição,
-- teor médio e custo por grama fina quando há itens. A 9025 só tinha
-- tirado os itens da tela. Nada de tabela nova.
--
--   · fn_definir_teores_compra: troca os itens da compra de uma vez, numa
--     transação, conferindo a soma contra o peso da nota.
--   · fn_teores_periodo: gramas por teor no período, e quantas compras
--     ainda estão sem teor. Lê com o RLS de quem chama (security invoker).
-- =====================================================================

-- Tolerância de arredondamento: a nota traz o peso em KG com 4 casas
-- (0,0102 KG = 10,2 g), e a balança do balcão anota uma casa decimal.
create or replace function fn_definir_teores_compra(p_compra_id uuid, p_itens jsonb)
returns void
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_compra  compra%rowtype;
  v_soma    numeric;
  v_qtd     integer;
  v_teores  integer;
begin
  perform fn_exigir_operador();

  select * into v_compra from compra where id = p_compra_id for update;
  if not found then
    raise exception 'Compra não encontrada.';
  end if;
  if v_compra.situacao = 'cancelada' then
    raise exception 'Compra cancelada não recebe teor.';
  end if;

  if p_itens is null or jsonb_typeof(p_itens) <> 'array' then
    raise exception 'Os teores devem vir numa lista.';
  end if;

  select count(*),
         count(distinct (i ->> 'teor_id')),
         coalesce(sum((i ->> 'gramas')::numeric), 0)
    into v_qtd, v_teores, v_soma
    from jsonb_array_elements(p_itens) i;

  if exists (select 1 from jsonb_array_elements(p_itens) i
              where coalesce((i ->> 'gramas')::numeric, 0) <= 0) then
    raise exception 'Cada teor informado precisa de gramas maiores que zero.';
  end if;
  if exists (select 1 from jsonb_array_elements(p_itens) i
              where not exists (select 1 from teor t where t.id = (i ->> 'teor_id')::smallint)) then
    raise exception 'Teor desconhecido.';
  end if;
  if v_qtd <> v_teores then
    raise exception 'O mesmo teor aparece mais de uma vez.';
  end if;

  if v_qtd > 0 and v_compra.peso_bruto_g is not null
     and abs(v_soma - v_compra.peso_bruto_g) > 0.05 then
    raise exception 'Os teores somam % g, mas a nota tem % g.',
      replace(to_char(v_soma, 'FM999990.0##'), '.', ','),
      replace(to_char(v_compra.peso_bruto_g, 'FM999990.0##'), '.', ',');
  end if;

  delete from compra_item where compra_id = p_compra_id;

  insert into compra_item (compra_id, teor_id, gramas_brutas, pureza_declarada)
  select p_compra_id, t.id, (i ->> 'gramas')::numeric, t.pureza
    from jsonb_array_elements(p_itens) i
    join teor t on t.id = (i ->> 'teor_id')::smallint;
end;
$$;

revoke all on function fn_definir_teores_compra(uuid, jsonb) from public, anon;
grant execute on function fn_definir_teores_compra(uuid, jsonb) to authenticated, service_role;

comment on function fn_definir_teores_compra(uuid, jsonb) is
  'Troca os itens por teor da compra: [{"teor_id": 18, "gramas": 11.1}, …]. Lista vazia limpa. A soma precisa fechar o peso da nota (±0,05 g).';

-- ---------------------------------------------------------------------
-- Gramas por teor no período (compras não canceladas)
-- ---------------------------------------------------------------------
-- A linha com teor_id nulo é a das compras sem teor: gramas_brutas traz o
-- peso da nota delas, e compras quantas são.
create or replace function fn_teores_periodo(p_entidade uuid, p_de date default null, p_ate date default null)
returns table (
  teor_id        smallint,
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
  select t.id, t.rotulo::text, t.ordem,
         sum(ci.gramas_brutas), sum(ci.gramas_finas_declaradas), count(distinct ci.compra_id)::int
    from c
    join compra_item ci on ci.compra_id = c.id
    join teor t on t.id = ci.teor_id
   group by t.id, t.rotulo, t.ordem
  union all
  select null, 'Sem teor', 999::smallint, coalesce(sum(c.peso_bruto_g), 0), null, count(*)::int
    from c
   where not exists (select 1 from compra_item ci where ci.compra_id = c.id)
  having count(*) > 0
  order by 3;
$$;

revoke all on function fn_teores_periodo(uuid, date, date) from public, anon;
grant execute on function fn_teores_periodo(uuid, date, date) to authenticated, service_role;
