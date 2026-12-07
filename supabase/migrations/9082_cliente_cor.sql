-- 9082: cor da empresa compradora (linha "enviada" em Compras).
-- Aditiva: coluna nula + campo novo no FIM de vw_compra.
alter table cliente add column if not exists cor text
  check (cor is null or cor ~ '^#[0-9A-Fa-f]{6}$');
comment on column cliente.cor is
  'Cor (#RRGGBB) da linha de compra enviada a esta empresa compradora (9082).';

update cliente set cor = '#2F5D6A'
 where documento = '52285473000186' and cor is null;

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
    cp.documento AS comprador_documento,
    cp.cor AS comprador_cor
   FROM compra c
     LEFT JOIN pessoa p ON p.id = c.pessoa_id
     LEFT JOIN cliente cl ON cl.id = c.cliente_id
     LEFT JOIN cliente cp ON cp.id = c.comprador_id
     LEFT JOIN itens i ON i.compra_id = c.id
     LEFT JOIN lote l ON l.id = c.lote_id
     LEFT JOIN apuracao a ON a.compra_id = c.id;

comment on column vw_compra.comprador_cor is 'Cor da empresa compradora (9082).';
