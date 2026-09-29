-- =====================================================================
-- Portal Financeiro — BPO Dex Gold
-- 9030_compra_importada_nfe.sql — compra nascida da NF-e de entrada
--
-- Faixa 9000–9999: território do cliente.
-- =====================================================================
--
-- As notas continuam sendo emitidas no Bling; o sistema passa a ler a NF-e
-- de entrada (XML ou PDF da DANFE) e criar a compra a partir dela.
--
-- O que a nota traz e a compra não guardava:
--   · peso bruto — a quantidade do item vem em KG ("0,0102 KG" = 10,2 g).
--     O quadro "Peso bruto" do transporte vem zerado e não serve. A nota
--     NÃO traz o teor, então não há grama fina: fica só o bruto.
--   · a chave de acesso, que agora é única — a mesma nota não entra duas
--     vezes. Compra cancelada libera a chave.
--
-- vw_compra: custo_grama_bruta passa a usar o peso da nota quando não há
-- itens por teor (o caso de toda compra depois da 9025), e ganha
-- peso_bruto_g e nf_entrada_chave no fim da lista — create or replace view
-- só aceita coluna nova no fim.
-- =====================================================================

alter table compra
  add column if not exists peso_bruto_g numeric(10,3)
    constraint compra_peso_bruto_positivo check (peso_bruto_g is null or peso_bruto_g > 0);

comment on column compra.peso_bruto_g is
  'Peso bruto declarado na NF-e de entrada: quantidade do item em KG × 1000, somada. Sem teor, sem grama fina.';

create unique index if not exists compra_nf_chave_uk
  on compra (nf_entrada_chave)
  where nf_entrada_chave is not null and situacao <> 'cancelada';

create or replace view vw_compra
with (security_invoker = true) as
with itens as (
  select
    ci.compra_id,
    sum(ci.gramas_brutas) as gramas_brutas,
    sum(ci.gramas_finas_declaradas) as gramas_finas_declaradas,
    sum(ci.gramas_finas_declaradas) / nullif(sum(ci.gramas_brutas), 0) as teor_declarado_medio,
    string_agg(t.rotulo || ' ' || trim(to_char(ci.gramas_brutas, 'FM999990.999')) || ' g', ' · ' order by t.ordem) as composicao
  from compra_item ci
  join teor t on t.id = ci.teor_id
  group by ci.compra_id
)
select
  c.id,
  c.entidade_id,
  c.pessoa_id,
  p.cpf,
  p.nome as pessoa_nome,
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
  c.nf_entrada_chave
from compra c
join pessoa p on p.id = c.pessoa_id
left join itens i on i.compra_id = c.id
left join lote l on l.id = c.lote_id
left join apuracao a on a.compra_id = c.id;

-- Verificação no formato da 9026: desfeita pelo rollback do sub-bloco.
do $$
declare
  v_ent    uuid;
  v_pessoa uuid;
  v_chave  text := '43260899999999000191550010000000011000000010';
  v_custo  numeric;
begin
  if not exists (select 1 from entidade) then
    raise notice '9030: nenhuma entidade — verificação pulada.';
    return;
  end if;

  begin
    insert into entidade (tipo, nome)
    select tipo, '__verificacao_9030__' from entidade order by created_at limit 1
    returning id into v_ent;
    insert into pessoa (cpf, nome) values ('99999999996', 'Fulano de Teste 9030')
    returning id into v_pessoa;

    insert into compra (entidade_id, pessoa_id, data, valor_pago, forma_pagamento, nf_entrada, nf_entrada_chave, peso_bruto_g)
    values (v_ent, v_pessoa, current_date, 3700, 'pix', '1', v_chave, 10.2);

    select custo_grama_bruta into v_custo from vw_compra where nf_entrada_chave = v_chave;
    if v_custo is distinct from 362.75 then
      raise exception 'custo_grama_bruta pelo peso da nota saiu %', v_custo;
    end if;

    begin
      insert into compra (entidade_id, pessoa_id, data, valor_pago, forma_pagamento, nf_entrada, nf_entrada_chave)
      values (v_ent, v_pessoa, current_date, 100, 'pix', '2', v_chave);
      raise exception 'chave duplicada foi aceita';
    exception when unique_violation then
      null;
    end;

    raise exception '__ok_9030__';
  exception when raise_exception then
    if sqlerrm <> '__ok_9030__' then
      raise;
    end if;
  end;
end $$;
