-- =====================================================================
-- Portal Financeiro — BPO Dex Gold
-- 9074_peso_so_ouro.sql — o bruto que vai à Aurora é só o do ouro
--
-- Faixa 9000–9999: território do cliente.
-- =====================================================================
--
-- Pedido do usuário (16/11/2026). A remessa nº 10 somou 43,1 g "bruto" da
-- NF 63990386 (CAROLINE SELAU GONCALVES), mas a nota é 2,0 g de 18k + 41,1 g
-- de prata. A venda à Aurora é só ouro: prata e outros metais não entram no
-- bruto da remessa, da planilha da Aurora nem do peso de Compras.
--
-- 1. vw_compra ganha, no fim (create or replace só aceita coluna nova no fim):
--    - peso_ouro_g:   gramas brutas dos itens de ouro. Compra sem teor
--                     informado (sem itens) fica com o peso da nota inteiro:
--                     a Dex compra ouro, e sem itens não há como separar.
--    - peso_outros_g: gramas brutas de prata, platina e outros metais.
-- 2. fn_registrar_remessa recusa a compra que tem teor informado e nenhum
--    grama de ouro (só prata/outros): não há o que vender à Aurora.
-- =====================================================================

-- ---------------------------------------------------------------------
-- 1. vw_compra com o peso do ouro separado
-- ---------------------------------------------------------------------
create or replace view vw_compra with (security_invoker = true) as
 WITH itens AS (
         SELECT ci.compra_id,
            sum(ci.gramas_brutas) AS gramas_brutas,
            sum(ci.gramas_finas_declaradas) FILTER (WHERE t.metal = 'ouro'::metal) AS gramas_finas_declaradas,
            sum(ci.gramas_finas_declaradas) FILTER (WHERE t.metal = 'ouro'::metal) / NULLIF(sum(ci.gramas_brutas) FILTER (WHERE t.metal = 'ouro'::metal), 0::numeric) AS teor_declarado_medio,
            string_agg(((t.rotulo || ' '::text) || TRIM(BOTH FROM to_char(ci.gramas_brutas, 'FM999990.999'::text))) || ' g'::text, ' · '::text ORDER BY t.ordem) AS composicao,
            COALESCE(sum(ci.gramas_brutas) FILTER (WHERE t.metal = 'ouro'::metal), 0::numeric) AS gramas_brutas_ouro,
            COALESCE(sum(ci.gramas_brutas) FILTER (WHERE t.metal <> 'ouro'::metal), 0::numeric) AS gramas_brutas_outros
           FROM compra_item ci
             JOIN teor t ON t.id = ci.teor_id
          GROUP BY ci.compra_id
        )
 SELECT c.id,
    c.entidade_id,
    c.pessoa_id,
    COALESCE(p.cpf, cl.documento) AS cpf,
    COALESCE(p.nome, cl.nome) AS pessoa_nome,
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
    a.peso_fino AS gramas_finas_apuradas,
    a.teor_apurado,
    round(c.valor_pago / NULLIF(COALESCE(i.gramas_brutas, c.peso_bruto_g), 0::numeric), 2) AS custo_grama_bruta,
    round(c.valor_pago / NULLIF(i.gramas_finas_declaradas, 0::numeric), 2) AS custo_grama_fina_declarada,
    round(c.valor_pago / NULLIF(a.peso_fino, 0::numeric), 2) AS custo_grama_fina_apurada,
    round(i.teor_declarado_medio - a.teor_apurado, 5) AS desvio_teor,
    round(i.gramas_finas_declaradas - a.peso_fino, 4) AS desvio_gramas_finas,
    a.venda_id,
    c.created_at,
    c.peso_bruto_g,
    c.nf_entrada_chave,
    c.cliente_id,
    c.enviado,
    CASE WHEN i.compra_id IS NULL THEN c.peso_bruto_g ELSE i.gramas_brutas_ouro END AS peso_ouro_g,
    COALESCE(i.gramas_brutas_outros, 0::numeric) AS peso_outros_g
   FROM compra c
     LEFT JOIN pessoa p ON p.id = c.pessoa_id
     LEFT JOIN cliente cl ON cl.id = c.cliente_id
     LEFT JOIN itens i ON i.compra_id = c.id
     LEFT JOIN lote l ON l.id = c.lote_id
     LEFT JOIN apuracao a ON a.compra_id = c.id;

comment on column vw_compra.peso_ouro_g is
  'Gramas brutas de ouro (itens de metal ouro). Sem teor informado, o peso da nota inteiro. É o bruto que vai à Aurora.';
comment on column vw_compra.peso_outros_g is
  'Gramas brutas de prata, platina e outros metais: ficam fora do ouro e da remessa à Aurora.';

-- ---------------------------------------------------------------------
-- 2. Remessa: compra sem ouro não entra
-- ---------------------------------------------------------------------
create or replace function fn_registrar_remessa(p_entidade uuid, p_compras uuid[])
returns integer
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_id      uuid;
  v_numero  integer;
  v_fora    integer;
  v_ja      text[];
  v_sem     text[];
begin
  perform fn_exigir_operador();
  if coalesce(cardinality(p_compras), 0) = 0 then
    raise exception 'Remessa sem compras.';
  end if;
  select count(*) into v_fora
  from unnest(p_compras) as x(id)
  where not exists (select 1 from compra c where c.id = x.id and c.entidade_id = p_entidade and c.situacao = 'confirmada');
  if v_fora > 0 then
    raise exception 'Remessa com % compra(s) cancelada(s), em rascunho ou de outra empresa.', v_fora;
  end if;

  -- Teor informado e nenhum item de ouro: só prata/outros, nada a vender à Aurora.
  select array_agg(format('NF %s (%s)', coalesce(c.nf_entrada, '—'), coalesce(p.nome, cl.nome, 'sem nome')) order by c.nf_entrada)
    into v_sem
  from (select distinct unnest(p_compras) as id) x
  join compra c on c.id = x.id
  left join pessoa p on p.id = c.pessoa_id
  left join cliente cl on cl.id = c.cliente_id
  where exists (select 1 from compra_item ci where ci.compra_id = c.id)
    and not exists (select 1 from compra_item ci join teor t on t.id = ci.teor_id
                    where ci.compra_id = c.id and t.metal = 'ouro' and ci.gramas_brutas > 0);
  if v_sem is not null then
    raise exception '% não tem ouro (só prata ou outros metais). A remessa à Aurora é só de ouro.', array_to_string(v_sem, '; ');
  end if;

  perform pg_advisory_xact_lock(hashtext('remessa:' || p_entidade::text));

  select array_agg(format('NF %s (%s) já está na remessa nº %s', coalesce(c.nf_entrada, '—'), coalesce(p.nome, cl.nome, 'sem nome'), r.numero)
                   order by r.numero, c.nf_entrada)
    into v_ja
  from (select distinct unnest(p_compras) as id) x
  join remessa_compra rc on rc.compra_id = x.id
  join remessa r on r.id = rc.remessa_id
  join compra c on c.id = x.id
  left join pessoa p on p.id = c.pessoa_id
  left join cliente cl on cl.id = c.cliente_id;
  if v_ja is not null then
    raise exception '%', array_to_string(v_ja[1:5], '; ')
      || case when cardinality(v_ja) > 5 then format(' e mais %s.', cardinality(v_ja) - 5) else '.' end
      || ' Uma compra só pode estar em uma remessa.';
  end if;

  select coalesce(max(numero), 9) + 1 into v_numero from remessa where entidade_id = p_entidade;
  insert into remessa (entidade_id, numero) values (p_entidade, v_numero) returning id into v_id;
  insert into remessa_compra (remessa_id, compra_id, faltando)
    select v_id, x.id, fn_compra_faltando(x.id) from (select distinct unnest(p_compras) as id) x;
  update compra set enviado = true where id = any (p_compras) and not enviado;
  return v_numero;
end;
$$;

revoke execute on function fn_registrar_remessa(uuid, uuid[]) from public, anon;
grant execute on function fn_registrar_remessa(uuid, uuid[]) to authenticated, service_role;

-- ---------------------------------------------------------------------
-- Verificação
-- ---------------------------------------------------------------------
do $$
declare
  v_ouro numeric;
  v_outros numeric;
begin
  -- A nota que motivou: 2,0 g de 18k + 41,1 g de prata.
  select peso_ouro_g, peso_outros_g into v_ouro, v_outros from vw_compra where nf_entrada = '63990386' and nf_entrada_chave is not null;
  if found and (v_ouro <> 2.000 or v_outros <> 41.100) then
    raise exception '9074: NF 63990386 ficou com % g de ouro e % g fora (esperado 2,0 e 41,1).', v_ouro, v_outros;
  end if;
  -- Compra sem itens fica com o peso da nota.
  if exists (select 1 from vw_compra v where v.composicao is null and v.peso_ouro_g is distinct from v.peso_bruto_g) then
    raise exception '9074: compra sem teor informado não ficou com o peso da nota.';
  end if;
end $$;
