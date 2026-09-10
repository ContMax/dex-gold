-- =====================================================================
-- Portal Financeiro — BPO Dex Gold
-- 0004_regras_e_views.sql — cálculos derivados, views de operação
--                          e as validações no momento do lançamento
-- =====================================================================
-- Cada regra aqui nasceu de um achado na base atual. A referência está no
-- comentário de cada uma.
-- =====================================================================

-- ---------------------------------------------------------------------
-- Alertas
-- ---------------------------------------------------------------------

create table alerta (
  id           uuid primary key default gen_random_uuid(),
  regra        text        not null,
  severidade   severidade  not null,
  compra_id    uuid references compra (id) on delete cascade,
  apuracao_id  uuid references apuracao (id) on delete cascade,
  leva_id      uuid references leva (id) on delete cascade,
  mensagem     text        not null,
  valores      jsonb       not null default '{}'::jsonb,

  tratado_em   timestamptz,
  tratado_por  uuid references usuario (id),
  tratativa    text,

  created_at   timestamptz not null default now(),

  constraint alerta_tratado_exige_tratativa check (
    tratado_em is null or tratativa is not null
  )
);

create index alerta_abertos_idx on alerta (severidade, created_at desc) where tratado_em is null;
create index alerta_compra_idx  on alerta (compra_id) where compra_id is not null;

comment on table alerta is
  'Nada é apagado silenciosamente: um alerta tratado guarda quem tratou e por quê. '
  'É a trilha que hoje não existe em planilha nenhuma.';

-- ---------------------------------------------------------------------
-- Acumulado por CPF no mês-calendário
-- ---------------------------------------------------------------------
-- A isenção de ganho de capital na alienação de bens de pequeno valor é
-- apurada por MÊS. O arquivo da contraparte soma a vida inteira do CPF —
-- o CPF 331.500.440-49 aparece lá com R$ 35.000 "esgotados" somando
-- R$ 30.000 de julho com R$ 5.000 de agosto, quando pela regra ele tinha
-- os dois meses livres. Aqui o corte é mensal, como a regra manda.

create or replace function fn_acumulado_mes(
  p_pessoa_id       uuid,
  p_data            date,
  p_excluir_compra  uuid default null
)
returns numeric
language sql
stable
security definer
set search_path = public, pg_temp
as $$
  select coalesce(sum(c.valor_pago), 0)
  from compra c
  where c.pessoa_id = p_pessoa_id
    and c.competencia = date_trunc('month', p_data)::date
    and c.situacao <> 'cancelada'
    and (p_excluir_compra is null or c.id <> p_excluir_compra);
$$;

create or replace view vw_acumulado_mensal
with (security_invoker = true) as
select
  c.pessoa_id,
  p.cpf,
  p.nome,
  c.competencia,
  count(*)                as qtd_operacoes,
  sum(c.valor_pago)       as total_mes,
  fn_parametro('teto_isencao_mensal', c.competencia) as teto,
  sum(c.valor_pago) / nullif(fn_parametro('teto_isencao_mensal', c.competencia), 0) as uso_do_teto
from compra c
join pessoa p on p.id = c.pessoa_id
where c.situacao <> 'cancelada'
group by c.pessoa_id, p.cpf, p.nome, c.competencia;

-- ---------------------------------------------------------------------
-- Compra com tudo que dela se calcula
-- ---------------------------------------------------------------------
-- É esta view que responde a pergunta que a planilha não responde:
-- quanto custou a grama de ouro FINO, que é a unidade em que a contraparte paga.

create or replace view vw_compra
with (security_invoker = true) as
with itens as (
  select
    ci.compra_id,
    sum(ci.gramas_brutas)           as gramas_brutas,
    sum(ci.gramas_finas_declaradas) as gramas_finas_declaradas,
    -- teor médio ponderado pelo peso bruto
    sum(ci.gramas_finas_declaradas) / nullif(sum(ci.gramas_brutas), 0) as teor_declarado_medio,
    string_agg(t.rotulo || ' ' || trim(to_char(ci.gramas_brutas, 'FM999990.999')) || ' g',
               ' · ' order by t.ordem) as composicao
  from compra_item ci
  join teor t on t.id = ci.teor_id
  group by ci.compra_id
)
select
  c.id,
  c.entidade_id,
  c.pessoa_id,
  p.cpf,
  p.nome                          as pessoa_nome,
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

  a.peso_fino                     as gramas_finas_apuradas,
  a.teor_apurado,

  round(c.valor_pago / nullif(i.gramas_brutas, 0), 2)           as custo_grama_bruta,
  round(c.valor_pago / nullif(i.gramas_finas_declaradas, 0), 2) as custo_grama_fina_declarada,
  round(c.valor_pago / nullif(a.peso_fino, 0), 2)               as custo_grama_fina_apurada,

  -- Positivo = a refinaria achou menos ouro do que o declarado no balcão.
  round(i.teor_declarado_medio - a.teor_apurado, 5)             as desvio_teor,
  round(i.gramas_finas_declaradas - a.peso_fino, 4)             as desvio_gramas_finas,

  a.venda_id,
  c.created_at
from compra c
join pessoa p        on p.id = c.pessoa_id
left join itens i    on i.compra_id = c.id
left join lote  l    on l.id = c.lote_id
left join apuracao a on a.compra_id = c.id;

comment on view vw_compra is
  'Custo por grama fina é o número que faltava. Na base atual, duas compras de '
  'exatamente R$ 17.630,00 no mesmo dia renderam R$ 723,13/g fina e R$ 332,95/g fina — '
  'diferença invisível quando se olha só a grama bruta.';

-- ---------------------------------------------------------------------
-- Dossiê: completude
-- ---------------------------------------------------------------------

create or replace view vw_dossie
with (security_invoker = true) as
-- coalesce em cada bool_or: sobre zero linhas ele devolve NULL, não false.
-- Sem isso, a compra SEM NENHUM documento — justamente o pior caso — sairia
-- com `completo = null` e a regra do dossiê passaria batido por ela.
select
  c.id as compra_id,
  coalesce(bool_or(d.tipo = 'danfe_entrada'), false)         as tem_danfe,
  coalesce(bool_or(d.tipo = 'identidade'), false)            as tem_identidade,
  coalesce(bool_or(d.tipo = 'comprovante_pagamento'), false) as tem_comprovante,
  coalesce(bool_or(d.tipo = 'foto_balanca'), false)          as tem_foto_balanca,
  coalesce(bool_or(d.tipo = 'ficha_cadastral'), false)       as tem_ficha,
  (coalesce(bool_or(d.tipo = 'danfe_entrada'), false)
   and coalesce(bool_or(d.tipo = 'identidade'), false)
   and coalesce(bool_or(d.tipo = 'comprovante_pagamento'), false)
   and coalesce(bool_or(d.tipo = 'foto_balanca'), false)
   and coalesce(bool_or(d.tipo = 'ficha_cadastral'), false)) as completo
from compra c
left join documento d on d.compra_id = c.id
group by c.id;

-- ---------------------------------------------------------------------
-- Estoque de ouro em grama fina
-- ---------------------------------------------------------------------
-- Entra quando compra; sai quando a leva é enviada. Enquanto a apuração não
-- volta, o saldo usa o peso fino declarado — e a view diz qual dos dois está
-- usando, para ninguém confundir estimativa com apurado.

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
  select compra_id, sum(gramas_finas_declaradas) as gramas_finas_declaradas
  from compra_item group by compra_id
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
  select compra_id, sum(gramas_finas_declaradas) as gramas_finas_declaradas
  from compra_item group by compra_id
) i on i.compra_id = c.id
left join apuracao a on a.compra_id = c.id
where c.situacao = 'confirmada'
  and lv.situacao <> 'aberta'
  and lv.data_envio is not null;

create or replace view vw_saldo_ouro
with (security_invoker = true) as
select
  entidade_id,
  sum(gramas_finas)                                    as saldo_gramas_finas,
  sum(gramas_finas) filter (where not apurado)         as parcela_estimada,
  max(data)                                            as ultima_movimentacao
from vw_movimento_ouro
group by entidade_id;

-- ---------------------------------------------------------------------
-- Margem por leva — custo contra receita
-- ---------------------------------------------------------------------

create or replace view vw_margem_leva
with (security_invoker = true) as
select
  lv.id                                   as leva_id,
  lv.entidade_id,
  lv.numero,
  lv.situacao,
  lv.data_envio,
  count(distinct c.id)                    as qtd_compras,
  sum(c.valor_pago)                       as custo_total,
  sum(a.peso_fino)                        as gramas_finas_apuradas,
  max(v.valor)                            as receita_venda,
  max(v.valor) - sum(c.valor_pago)        as margem_bruta,
  round((max(v.valor) - sum(c.valor_pago))
        / nullif(sum(c.valor_pago), 0) * 100, 2) as margem_percentual,
  coalesce(max(rec.recebido), 0)          as recebido
from leva lv
join lote lt         on lt.leva_id = lv.id
join compra c        on c.lote_id = lt.id and c.situacao = 'confirmada'
left join apuracao a on a.compra_id = c.id
left join venda v    on v.leva_id = lv.id
-- Recebimento é baixa de lançamento a receber: um só conceito de dinheiro.
left join lateral (
  select coalesce(sum(b.valor), 0) as recebido
  from lancamento l
  join baixa b on b.lancamento_id = l.id
  where l.venda_id = v.id and l.natureza = 'receber' and not l.cancelado
) rec on true
group by lv.id, lv.entidade_id, lv.numero, lv.situacao, lv.data_envio;

-- =====================================================================
-- VALIDAÇÕES NO MOMENTO DO LANÇAMENTO
-- =====================================================================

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
  select * into v from vw_compra where id = p_compra_id;
  if not found then
    raise exception 'Compra % não encontrada', p_compra_id;
  end if;

  -- Alertas ainda não tratados são recalculados do zero a cada avaliação.
  -- Os já tratados permanecem: são histórico.
  delete from alerta where compra_id = p_compra_id and tratado_em is null;

  ------------------------------------------------------------------
  -- R1 · Acumulado do CPF no mês-calendário  [achado A2]
  ------------------------------------------------------------------
  v_teto      := fn_parametro('teto_isencao_mensal', v.data);
  v_acumulado := fn_acumulado_mes(v.pessoa_id, v.data, null);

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
  -- R3 · Valor idêntico entre CPFs no mesmo dia  [achado A3]
  ------------------------------------------------------------------
  -- Em 22/08 há três compras de exatamente R$ 17.630,00, em três CPFs, com
  -- pesos muito diferentes. Coincidência de centavo entre pessoas distintas
  -- no mesmo dia merece um olhar antes de virar nota.
  if exists (
    select 1 from compra o
    where o.id <> p_compra_id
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
  -- R4 · Agrupamento por endereço  [achado A2]
  ------------------------------------------------------------------
  -- CPFs distintos no mesmo endereço somando acima do teto dentro do mês.
  -- Não é acusação de nada: é a pergunta que alguém precisa poder responder.
  declare
    v_grupo numeric;
    v_cpfs  integer;
  begin
    select coalesce(sum(c.valor_pago), 0), count(distinct c.pessoa_id)
      into v_grupo, v_cpfs
    from compra c
    join pessoa pp on pp.id = c.pessoa_id
    where c.competencia = v.competencia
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

-- Dispara ao confirmar a compra. Um bloqueio só passa com justificativa
-- escrita — que fica gravada em compra.override_motivo.
create or replace function fn_trg_compra_confirmada()
returns trigger
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_bloqueios integer;
begin
  v_bloqueios := fn_avaliar_compra(new.id);

  if v_bloqueios > 0 and coalesce(trim(new.override_motivo), '') = '' then
    raise exception
      'Compra % tem % alerta(s) de bloqueio. Trate os alertas ou informe uma justificativa em override_motivo.',
      new.id, v_bloqueios
      using errcode = 'check_violation';
  end if;

  return null;
end;
$$;

create trigger compra_confirmada_trg
  after insert or update of situacao, valor_pago, data, pessoa_id on compra
  for each row
  when (new.situacao = 'confirmada')
  execute function fn_trg_compra_confirmada();

------------------------------------------------------------------
-- R5 · Desvio de teor na apuração  [achado A4]
------------------------------------------------------------------
-- Teores apurados na base vão de 41,00% a 75,20%. Ouro 18k tem 75%. Quando a
-- refinaria acha bem menos ouro do que foi declarado no balcão, quem compra
-- precisa ficar sabendo — hoje esse retorno não existe.

create or replace function fn_trg_apuracao_desvio()
returns trigger
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v           record;
  v_tolerado  numeric;
begin
  select * into v from vw_compra where id = new.compra_id;
  v_tolerado := fn_parametro('desvio_teor_tolerado', coalesce(v.data, current_date));

  delete from alerta where apuracao_id = new.id and tratado_em is null;

  if v.teor_declarado_medio is not null
     and v_tolerado is not null
     and (v.teor_declarado_medio - new.teor_apurado) > v_tolerado then
    insert into alerta (regra, severidade, apuracao_id, compra_id, mensagem, valores)
    values (
      'desvio_teor', 'aviso', new.id, new.compra_id,
      format('Teor apurado %s contra %s declarado — desvio de %s pontos.',
             fn_pct(new.teor_apurado),
             fn_pct(v.teor_declarado_medio),
             translate(to_char((v.teor_declarado_medio - new.teor_apurado) * 100, 'FM990D00'), '.,', ',.')),
      jsonb_build_object('teor_apurado', new.teor_apurado,
                         'teor_declarado', v.teor_declarado_medio,
                         'tolerado', v_tolerado)
    );
  end if;

  return null;
end;
$$;

create trigger apuracao_desvio_trg
  after insert or update of peso_fino, teor_apurado on apuracao
  for each row execute function fn_trg_apuracao_desvio();

------------------------------------------------------------------
-- R6 · Dossiê incompleto ao entrar na leva  [achado A1]
------------------------------------------------------------------

create or replace function fn_trg_lote_leva()
returns trigger
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  c record;
begin
  if new.leva_id is null then
    return new;
  end if;

  for c in
    select cp.id, d.completo
    from compra cp
    join vw_dossie d on d.compra_id = cp.id
    where cp.lote_id = new.id and cp.situacao = 'confirmada'
  loop
    if not c.completo then
      insert into alerta (regra, severidade, compra_id, leva_id, mensagem, valores)
      values (
        'dossie_incompleto', 'bloqueio', c.id, new.leva_id,
        'Compra entrou em leva sem os cinco documentos do dossiê.',
        '{}'::jsonb
      );
    end if;
  end loop;

  return new;
end;
$$;

create trigger lote_leva_trg
  before insert or update of leva_id on lote
  for each row execute function fn_trg_lote_leva();

------------------------------------------------------------------
-- R7 · Leva enviada sem apuração de retorno  [achado A1]
------------------------------------------------------------------
-- Roda por agendamento (pg_cron ou Edge Function diária), não por trigger:
-- o que dispara é a passagem do tempo, não uma escrita.

create or replace function fn_verificar_levas_sem_apuracao()
returns integer
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_prazo integer;
  v_qtd   integer := 0;
  lv      record;
begin
  v_prazo := coalesce(fn_parametro('dias_prazo_apuracao'), 45)::integer;

  for lv in
    select l.id, l.numero, l.data_envio
    from leva l
    where l.situacao = 'enviada'
      and l.data_envio < current_date - v_prazo
      and not exists (
        select 1
        from lote lt
        join compra c   on c.lote_id = lt.id
        join apuracao a on a.compra_id = c.id
        where lt.leva_id = l.id
      )
      and not exists (
        select 1 from alerta al
        where al.leva_id = l.id and al.regra = 'leva_sem_apuracao' and al.tratado_em is null
      )
  loop
    insert into alerta (regra, severidade, leva_id, mensagem, valores)
    values (
      'leva_sem_apuracao', 'aviso', lv.id,
      format('Leva %s enviada em %s e ainda sem apuração após %s dias.',
             lv.numero, to_char(lv.data_envio, 'DD/MM/YYYY'), v_prazo),
      jsonb_build_object('numero', lv.numero, 'data_envio', lv.data_envio, 'prazo', v_prazo)
    );
    v_qtd := v_qtd + 1;
  end loop;

  return v_qtd;
end;
$$;

------------------------------------------------------------------
-- R8 · Buracos na sequência de notas de entrada  [achado A8]
------------------------------------------------------------------
-- Na base, as notas vão de 63989988 a 63990170 com 64 números não usados no
-- meio. Podem ser de outra operação — mas hoje ninguém sabe dizer.

create or replace function fn_lacunas_nf(p_entidade uuid, p_competencia date)
returns table (nf_de bigint, nf_ate bigint, faltando integer)
language sql
stable
security definer
set search_path = public, pg_temp
as $$
  with seq as (
    select nf_entrada::bigint as nf,
           lead(nf_entrada::bigint) over (order by nf_entrada::bigint) as prox
    from compra
    where entidade_id = p_entidade
      and competencia = p_competencia
      and situacao <> 'cancelada'
      and nf_entrada is not null
  )
  select nf, prox, (prox - nf - 1)::integer
  from seq
  where prox is not null and prox - nf > 1;
$$;
