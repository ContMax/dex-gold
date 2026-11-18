-- =====================================================================
-- Portal Financeiro — BPO Dex Gold
-- 9077_compra_comprador.sql — para quem o ouro da compra foi vendido
--
-- Faixa 9000–9999: território do cliente.
-- =====================================================================
--
-- Pedido do usuário (18/11/2026). compra.enviado (9053) era só Sim/Não, e
-- Sim queria dizer "foi para a Aurora (Alpha Minerals)". A L'FEMME vendeu
-- ouro a outra empresa brasileira, e não havia onde dizer a quem.
--
-- 1. cliente.compra_ouro: a empresa compra o nosso ouro. Marcada em
--    Cadastros → Clientes; é a lista do "Vendido para". Hoje só a AURORA.
-- 2. compra.comprador_id (um cliente) ou compra.comprador_nome (nome livre,
--    sem virar cadastro — decisão do usuário: empresa se cadastra em Clientes).
--    enviado continua sendo "já foi vendido/informado"; o comprador diz a quem.
-- 3. Trigger: enviado sem comprador vira AURORA (fn_registrar_remessa,
--    "Marcar enviadas" e "Verificar enviadas" só gravam enviado = true);
--    enviado = false (inclusive pela cancelada, 9062) limpa o comprador.
--    O nome do trigger vem depois de compra_cancelada_nao_enviada na ordem
--    alfabética, então ele já vê o enviado = false da cancelada.
-- 4. Backfill: as enviadas de hoje são todas da AURORA.
-- 5. vw_compra ganha comprador_id, comprador_nome e comprador (o nome a mostrar).
-- =====================================================================

-- ---------------------------------------------------------------------
-- 1. Cliente que compra o nosso ouro
-- ---------------------------------------------------------------------
alter table cliente add column if not exists compra_ouro boolean not null default false;

comment on column cliente.compra_ouro is
  'A empresa compra o ouro da Dex/L''FEMME: aparece no "Vendido para" da compra (9077).';

update cliente set compra_ouro = true where documento = '52285473000186';

-- ---------------------------------------------------------------------
-- 2. Comprador na compra
-- ---------------------------------------------------------------------
alter table compra
  add column if not exists comprador_id   uuid references cliente (id) on delete restrict,
  add column if not exists comprador_nome text;

alter table compra drop constraint if exists compra_comprador_um_so;
alter table compra add constraint compra_comprador_um_so
  check (comprador_id is null or comprador_nome is null);

comment on column compra.comprador_id is
  'Cliente (empresa cadastrada) que comprou o ouro. Com enviado e sem comprador, o trigger põe a AURORA (9077).';
comment on column compra.comprador_nome is
  'Comprador digitado à mão, sem cadastro (9077).';

create index if not exists compra_comprador_id_idx on compra (comprador_id);

-- ---------------------------------------------------------------------
-- 3. Trigger
-- ---------------------------------------------------------------------
create or replace function fn_trg_compra_comprador()
returns trigger
language plpgsql
set search_path = public, pg_temp
as $$
begin
  new.comprador_nome := nullif(btrim(new.comprador_nome), '');
  if not new.enviado then
    new.comprador_id := null;
    new.comprador_nome := null;
  elsif new.comprador_id is null and new.comprador_nome is null then
    select id into new.comprador_id from cliente where documento = '52285473000186';
  end if;
  return new;
end;
$$;

comment on function fn_trg_compra_comprador() is
  'Enviado sem comprador = AURORA; não enviado = sem comprador (9077).';

drop trigger if exists compra_comprador on compra;
create trigger compra_comprador
  before insert or update of enviado, situacao, comprador_id, comprador_nome on compra
  for each row
  execute function fn_trg_compra_comprador();

-- ---------------------------------------------------------------------
-- 4. Backfill
-- ---------------------------------------------------------------------
update compra
   set comprador_id = (select id from cliente where documento = '52285473000186')
 where enviado and comprador_id is null and comprador_nome is null;

-- ---------------------------------------------------------------------
-- 5. vw_compra: corpo da 9074, com o comprador no fim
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
    COALESCE(i.gramas_brutas_outros, 0::numeric) AS peso_outros_g,
    c.comprador_id,
    c.comprador_nome,
    COALESCE(cp.nome, c.comprador_nome) AS comprador,
    cp.documento AS comprador_documento
   FROM compra c
     LEFT JOIN pessoa p ON p.id = c.pessoa_id
     LEFT JOIN cliente cl ON cl.id = c.cliente_id
     LEFT JOIN cliente cp ON cp.id = c.comprador_id
     LEFT JOIN itens i ON i.compra_id = c.id
     LEFT JOIN lote l ON l.id = c.lote_id
     LEFT JOIN apuracao a ON a.compra_id = c.id;

comment on column vw_compra.comprador is
  'Para quem o ouro foi vendido: nome do cliente cadastrado ou o nome digitado (9077).';
comment on column vw_compra.comprador_documento is
  'CNPJ do comprador cadastrado; o da Aurora diz que a linha é da Alpha Minerals (9077).';

-- ---------------------------------------------------------------------
-- Conferência
-- ---------------------------------------------------------------------
do $$
declare
  v_aurora uuid;
begin
  select id into v_aurora from cliente where documento = '52285473000186';
  if v_aurora is null then
    raise exception '9077: cliente AURORA (52285473000186) não encontrado';
  end if;
  if exists (select 1 from compra where enviado and comprador_id is null and comprador_nome is null) then
    raise exception '9077: compra enviada sem comprador';
  end if;
  if exists (select 1 from compra where not enviado and (comprador_id is not null or comprador_nome is not null)) then
    raise exception '9077: compra não enviada com comprador';
  end if;
end $$;
