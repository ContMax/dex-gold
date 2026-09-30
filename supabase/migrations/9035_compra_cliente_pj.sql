-- =====================================================================
-- Portal Financeiro — BPO Dex Gold
-- 9035_compra_cliente_pj.sql — compra de empresa (cliente com CNPJ)
--
-- Faixa 9000–9999: território do cliente.
-- =====================================================================
--
-- A compra foi modelada para o ouro comprado de pessoa física no balcão:
-- pessoa_id obrigatório, regras de teto de isenção por CPF. A L'Femme também
-- compra de empresas (NF-e de entrada com destinatário CNPJ, 29/09/2026).
-- Decidido com o usuário: quem vende para a empresa continua sendo o "cliente"
-- da compra — PF em `pessoa`, PJ em `cliente` (9013, que já aceita CNPJ).
-- Nada de fornecedor aqui.
--
--   · compra.cliente_id; pessoa_id deixa de ser obrigatório; exatamente um dos dois.
--   · categoria 2.6 "Compra PJ", ao lado da 2.1 "Compra PF": o DRE separa.
--   · vw_compra: pessoa OU cliente; cpf/pessoa_nome trazem o documento e o nome
--     de quem vendeu; cliente_id no fim (create or replace view só acrescenta).
--   · fn_avaliar_compra: compra de CNPJ não tem regra a avaliar (as regras são de PF).
--   · fn_trg_compra_lancamento: título com o nome da empresa, na 2.6, com cliente_id.
--   · fn_garantir_cliente: acha ou cadastra o cliente pelo documento na importação —
--     cadastro de cliente é de admin pela policy da 9013; a guarda é de operador.
-- =====================================================================

alter table compra add column if not exists cliente_id uuid references cliente (id);
alter table compra alter column pessoa_id drop not null;
alter table compra add constraint compra_um_vendedor
  check ((pessoa_id is null) <> (cliente_id is null));
create index if not exists compra_cliente_idx on compra (cliente_id) where cliente_id is not null;

comment on column compra.cliente_id is
  'Quem vendeu, quando é empresa (CNPJ). Pessoa física vai em pessoa_id. Exatamente um dos dois.';

insert into categoria (codigo, nome, natureza, operacional, pai_id)
select '2.6', 'Compra PJ', 'pagar', true, (select id from categoria where codigo = '2')
where not exists (select 1 from categoria where codigo = '2.6');

-- ---------------------------------------------------------------------
-- vw_compra: pessoa OU cliente (corpo da 9030)
-- ---------------------------------------------------------------------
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
-- fn_avaliar_compra — corpo da 9020, com a saída para compra de CNPJ
-- ---------------------------------------------------------------------
create or replace function fn_avaliar_compra(p_compra_id uuid)
returns integer            -- quantidade de alertas de bloqueio
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v            record;
  v_teto       numeric;
  v_acumulado  numeric;
  v_cotacao    numeric;
  v_fator_max  numeric;
  v_fator_min  numeric;
  v_bloqueios  integer := 0;
begin
  perform fn_exigir_operador();

  select * into v from vw_compra where id = p_compra_id;
  if not found then
    raise exception 'Compra % não encontrada', p_compra_id;
  end if;

  -- Alertas ainda não tratados são recalculados do zero a cada avaliação.
  -- Os já tratados permanecem: são histórico.
  delete from alerta where compra_id = p_compra_id and tratado_em is null;

  -- Compra de empresa (cliente com CNPJ, 9035): as regras abaixo são de pessoa
  -- física — teto de isenção por CPF, CPFs no mesmo dia e no mesmo endereço — e a
  -- de grama fina depende de teor, que a compra importada não tem. Nada a avaliar.
  if v.pessoa_id is null then
    return 0;
  end if;

  ------------------------------------------------------------------
  -- R1 · Acumulado do CPF no mês-calendário, na empresa  [achado A2]
  ------------------------------------------------------------------
  v_teto      := fn_parametro('teto_isencao_mensal', v.data);
  v_acumulado := fn_acumulado_mes(v.entidade_id, v.pessoa_id, v.data, null);

  if v_teto is not null and v_acumulado > v_teto then
    insert into alerta (regra, severidade, compra_id, mensagem, valores)
    values (
      'limite_mensal', 'bloqueio', p_compra_id,
      format('CPF acumula %s na competência %s, acima do teto de %s.',
             fn_brl(v_acumulado),
             to_char(v.competencia, 'MM/YYYY'),
             fn_brl(v_teto)),
      jsonb_build_object('acumulado', v_acumulado, 'teto', v_teto,
                         'competencia', v.competencia)
    );
    v_bloqueios := v_bloqueios + 1;

  elsif v_teto is not null and v_acumulado > v_teto * 0.85 then
    insert into alerta (regra, severidade, compra_id, mensagem, valores)
    values (
      'limite_mensal_proximo', 'aviso', p_compra_id,
      format('CPF já usou %s do teto do mês.', fn_pct(v_acumulado / v_teto, 1)),
      jsonb_build_object('acumulado', v_acumulado, 'teto', v_teto)
    );
  end if;

  ------------------------------------------------------------------
  -- R2 · Custo por grama fina fora da banda  [achado A3]
  ------------------------------------------------------------------
  v_cotacao   := fn_cotacao('ouro', v.data);
  v_fator_max := fn_parametro('fator_max_custo_grama_fina', v.data);
  v_fator_min := fn_parametro('fator_min_custo_grama_fina', v.data);

  if v_cotacao is not null and v.custo_grama_fina_declarada is not null then
    if v.custo_grama_fina_declarada > v_cotacao * v_fator_max then
      insert into alerta (regra, severidade, compra_id, mensagem, valores)
      values (
        'custo_grama_fina_alto', 'bloqueio', p_compra_id,
        format('%s por grama fina, contra cotação de %s. Acima do limite de %s.',
               fn_brl(v.custo_grama_fina_declarada),
               fn_brl(v_cotacao),
               fn_pct(v_fator_max, 0)),
        jsonb_build_object('custo_grama_fina', v.custo_grama_fina_declarada,
                           'cotacao', v_cotacao, 'fator_max', v_fator_max)
      );
      v_bloqueios := v_bloqueios + 1;

    elsif v.custo_grama_fina_declarada < v_cotacao * v_fator_min then
      -- O caso da NF 63990052: 19,6 g de 18k por R$ 1.000 — R$ 51,02 a grama
      -- bruta contra mediana de R$ 361,64. Preço baixo demais costuma ser
      -- erro de digitação, não negócio bom.
      insert into alerta (regra, severidade, compra_id, mensagem, valores)
      values (
        'custo_grama_fina_baixo', 'aviso', p_compra_id,
        format('%s por grama fina, muito abaixo da cotação de %s. Conferir peso e valor.',
               fn_brl(v.custo_grama_fina_declarada),
               fn_brl(v_cotacao)),
        jsonb_build_object('custo_grama_fina', v.custo_grama_fina_declarada,
                           'cotacao', v_cotacao, 'fator_min', v_fator_min)
      );
    end if;
  end if;

  ------------------------------------------------------------------
  -- R3 · Valor idêntico entre CPFs no mesmo dia, na empresa  [achado A3]
  ------------------------------------------------------------------
  if exists (
    select 1 from compra o
    where o.id <> p_compra_id
      and o.entidade_id = v.entidade_id
      and o.data = v.data
      and o.valor_pago = v.valor_pago
      and o.pessoa_id <> v.pessoa_id
      and o.situacao <> 'cancelada'
  ) then
    insert into alerta (regra, severidade, compra_id, mensagem, valores)
    values (
      'valor_identico_dia', 'aviso', p_compra_id,
      format('Outra compra de %s no mesmo dia, em CPF diferente.', fn_brl(v.valor_pago)),
      jsonb_build_object('valor', v.valor_pago, 'data', v.data)
    );
  end if;

  ------------------------------------------------------------------
  -- R4 · Agrupamento por endereço, na empresa  [achado A2]
  ------------------------------------------------------------------
  declare
    v_grupo numeric;
    v_cpfs  integer;
  begin
    select coalesce(sum(c.valor_pago), 0), count(distinct c.pessoa_id)
      into v_grupo, v_cpfs
    from compra c
    join pessoa pp on pp.id = c.pessoa_id
    where c.entidade_id = v.entidade_id
      and c.competencia = v.competencia
      and c.situacao <> 'cancelada'
      and pp.cep is not null
      and (pp.cep, coalesce(pp.numero, '')) = (
        select p2.cep, coalesce(p2.numero, '') from pessoa p2 where p2.id = v.pessoa_id
      );

    if v_cpfs > 1 and v_teto is not null and v_grupo > v_teto then
      insert into alerta (regra, severidade, compra_id, mensagem, valores)
      values (
        'agrupamento_endereco', 'aviso', p_compra_id,
        format('%s CPFs no mesmo endereço somam %s na competência %s.',
               v_cpfs, fn_brl(v_grupo), to_char(v.competencia, 'MM/YYYY')),
        jsonb_build_object('cpfs', v_cpfs, 'total_grupo', v_grupo, 'teto', v_teto)
      );
    end if;
  end;

  return v_bloqueios;
end;
$$;

-- create or replace preserva os grants da 9006; reafirmado por segurança.
revoke all on function fn_avaliar_compra(uuid) from public;
revoke all on function fn_avaliar_compra(uuid) from anon;
grant execute on function fn_avaliar_compra(uuid) to authenticated;
grant execute on function fn_avaliar_compra(uuid) to service_role;

-- ---------------------------------------------------------------------
-- fn_trg_compra_lancamento — corpo da 9026, com PF/PJ
-- ---------------------------------------------------------------------
create or replace function fn_trg_compra_lancamento()
returns trigger
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_cat  uuid;
  v_lan  uuid;
  v_conta uuid;
  v_nome text;
  v_pj   boolean := new.cliente_id is not null;
begin
  if new.situacao <> 'confirmada' then
    return null;
  end if;

  -- Idempotente: reconfirmar uma compra não duplica o título.
  if exists (select 1 from lancamento where compra_id = new.id and not cancelado) then
    return null;
  end if;

  -- 2.1 Compra PF · 2.6 Compra PJ (9035): o DRE separa as duas.
  select id into v_cat from categoria where codigo = case when v_pj then '2.6' else '2.1' end;
  if v_pj then
    select nome into v_nome from cliente where id = new.cliente_id;
  else
    select nome into v_nome from pessoa where id = new.pessoa_id;
  end if;

  insert into lancamento (
    entidade_id, natureza, categoria_id, descricao, documento,
    emissao, vencimento, competencia, valor,
    compra_id, pessoa_id, cliente_id, automatico, criado_por
  )
  values (
    new.entidade_id, 'pagar', v_cat,
    case when v_pj then 'Compra — ' else 'Compra de ouro — ' end || coalesce(v_nome, 'vendedor não identificado')
      || coalesce(' · NF ' || new.nf_entrada, ''),
    new.nf_entrada,
    new.data, new.data, new.competencia, new.valor_pago,
    new.id, new.pessoa_id, new.cliente_id, true, new.criado_por
  )
  returning id into v_lan;

  -- Pagamento é à vista, na hora. Se houver conta padrão da entidade, já
  -- baixa; se não houver, o título fica aberto para a operadora quitar.
  select id into v_conta
  from conta where entidade_id = new.entidade_id and ativa
  order by created_at limit 1;

  if v_conta is not null then
    insert into baixa (lancamento_id, conta_id, data, valor, criado_por)
    values (v_lan, v_conta, new.data, new.valor_pago, new.criado_por);
  end if;

  return null;
end;
$$;

-- ---------------------------------------------------------------------
-- Cliente pelo documento, na importação
-- ---------------------------------------------------------------------
create or replace function fn_garantir_cliente(p_cliente jsonb)
returns uuid
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_doc text := nullif(regexp_replace(coalesce(p_cliente ->> 'documento', ''), '\D', '', 'g'), '');
  v_id  uuid;
begin
  perform fn_exigir_operador();
  if v_doc is null or length(v_doc) not in (11, 14) then
    raise exception 'Documento do cliente inválido: informe CPF (11) ou CNPJ (14 dígitos).';
  end if;

  select c.id into v_id from cliente c where c.documento = v_doc;
  if v_id is null then
    insert into cliente (tipo_pessoa, documento, nome, cep, logradouro, numero, complemento, bairro, cidade, uf)
    values (
      case when length(v_doc) = 14 then 'pj' else 'pf' end::tipo_pessoa,
      v_doc,
      coalesce(nullif(btrim(p_cliente ->> 'nome'), ''), 'Cliente ' || v_doc),
      nullif(p_cliente ->> 'cep', ''),
      nullif(p_cliente ->> 'logradouro', ''),
      nullif(p_cliente ->> 'numero', ''),
      nullif(p_cliente ->> 'complemento', ''),
      nullif(p_cliente ->> 'bairro', ''),
      nullif(p_cliente ->> 'cidade', ''),
      nullif(upper(p_cliente ->> 'uf'), '')
    )
    returning id into v_id;
  end if;
  return v_id;
end;
$$;

revoke all on function fn_garantir_cliente(jsonb) from public, anon;
grant execute on function fn_garantir_cliente(jsonb) to authenticated, service_role;

-- ---------------------------------------------------------------------
-- Verificação: desfeita pelo rollback do sub-bloco.
-- ---------------------------------------------------------------------
do $$
declare
  v_ent    uuid;
  v_conta  uuid;
  v_cli    uuid;
  v_cli2   uuid;
  v_compra uuid;
  l        record;
begin
  begin
    insert into entidade (tipo, nome) values ('pj', '__verificacao_9035__') returning id into v_ent;
    insert into conta (entidade_id, nome, saldo_inicial, data_inicial) values (v_ent, 'Conta teste', 0, current_date - 10) returning id into v_conta;

    v_cli  := fn_garantir_cliente('{"documento": "99.888.777/0001-55", "nome": "Empresa Vendedora Teste", "uf": "rs"}');
    v_cli2 := fn_garantir_cliente('{"documento": "99888777000155", "nome": "Outro nome"}');
    if v_cli <> v_cli2 then raise exception 'cliente duplicado pelo CNPJ'; end if;

    insert into compra (entidade_id, cliente_id, data, valor_pago, forma_pagamento, nf_entrada, situacao)
    values (v_ent, v_cli, current_date, 13200, 'dinheiro', '90', 'confirmada')
    returning id into v_compra;

    if fn_avaliar_compra(v_compra) <> 0 then raise exception 'compra de CNPJ gerou bloqueio'; end if;
    if exists (select 1 from alerta where compra_id = v_compra) then raise exception 'compra de CNPJ gerou alerta'; end if;

    select lc.id, lc.cliente_id, lc.descricao, cat.codigo into l
    from lancamento lc join categoria cat on cat.id = lc.categoria_id where lc.compra_id = v_compra;
    if l.codigo <> '2.6' or l.cliente_id is distinct from v_cli or l.descricao not like 'Compra — Empresa Vendedora Teste%' then
      raise exception 'título da compra PJ errado: % % %', l.codigo, l.cliente_id, l.descricao;
    end if;
    if not exists (select 1 from baixa where lancamento_id = l.id) then raise exception 'compra PJ não nasceu paga'; end if;

    if (select pessoa_nome from vw_compra where id = v_compra) <> 'Empresa Vendedora Teste'
       or (select cpf from vw_compra where id = v_compra) <> '99888777000155' then
      raise exception 'vw_compra não trouxe o cliente PJ';
    end if;

    begin
      insert into compra (entidade_id, data, valor_pago, forma_pagamento, situacao) values (v_ent, current_date, 10, 'pix', 'rascunho');
      raise exception 'compra sem vendedor foi aceita';
    exception when check_violation then null;
    end;

    if has_function_privilege('anon', 'fn_garantir_cliente(jsonb)', 'execute') then
      raise exception 'anon executa fn_garantir_cliente';
    end if;

    raise exception '__ok_9035__';
  exception when raise_exception then
    if sqlerrm <> '__ok_9035__' then raise; end if;
  end;
end $$;
