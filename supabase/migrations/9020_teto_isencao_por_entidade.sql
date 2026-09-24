-- =====================================================================
-- Portal Financeiro — BPO Dex Gold
-- 9020_teto_isencao_por_entidade.sql — o teto mensal vale por empresa
--                                      compradora
--
-- Faixa 9000–9999: território do cliente.
-- =====================================================================
--
-- DECISÃO (24/09/2026)
--
-- O acumulado mensal do CPF que vende ouro é contado **por empresa
-- compradora**. Se o mesmo CPF vende R$ 20.000 à Dex Gold e R$ 20.000 à
-- L'FEMME no mesmo mês, cada empresa vê R$ 20.000 — não R$ 40.000. É a
-- consequência direta da regra do produto: as entidades não se conversam.
--
-- O que muda:
--   · fn_acumulado_mes ganha `p_entidade_id` como PRIMEIRO parâmetro. A
--     assinatura antiga é removida — manter as duas deixaria o front antigo
--     calculando o teto do jeito errado sem ninguém perceber.
--   · fn_avaliar_compra filtra pela empresa da compra em R1 (teto), R3 (valor
--     idêntico no dia) e R4 (agrupamento por endereço). Os três comparavam
--     compras de todas as empresas.
--   · vw_acumulado_mensal passa a agrupar também por empresa (coluna nova
--     `entidade_id`, no fim — `create or replace view` só acrescenta).
--
-- GUARDA DE OPERADOR
--
-- Esta migration também cria fn_pode_executar() / fn_exigir_operador(), que
-- a 9021 espalha pelas demais funções `security definer`. fn_avaliar_compra
-- já nasce aqui com a guarda, para não ser reescrita duas vezes.
-- =====================================================================

-- ---------------------------------------------------------------------
-- Guarda
-- ---------------------------------------------------------------------
-- `security definer` ignora o RLS. Sem guarda, qualquer usuário autenticado
-- sem linha ativa em `public.usuario` executava estas funções como dono.
--
-- Passa quem:
--   · pode_operar() — usuário cadastrado e ativo (operador, supervisor, admin);
--   · não tem JWT nenhum — `db push`, SQL Editor, pg_cron: é o próprio banco;
--   · é service_role — rotina administrativa.
-- Não passa: `anon` (tem JWT com role anon) e autenticado não provisionado.
create or replace function fn_pode_executar()
returns boolean
language sql
stable
set search_path = public, pg_temp
as $$
  select pode_operar()
      or coalesce(auth.jwt() ->> 'role', '') in ('', 'service_role');
$$;

create or replace function fn_exigir_operador()
returns void
language plpgsql
stable
set search_path = public, pg_temp
as $$
begin
  if not fn_pode_executar() then
    raise exception 'Usuário sem permissão para operar.'
      using errcode = 'insufficient_privilege';
  end if;
end;
$$;

-- Chamadas só de dentro das funções `security definer` (que rodam como dono).
revoke all on function fn_pode_executar()   from public, anon, authenticated;
revoke all on function fn_exigir_operador() from public, anon, authenticated;

-- ---------------------------------------------------------------------
-- Acumulado por CPF no mês, dentro da empresa
-- ---------------------------------------------------------------------
drop function fn_acumulado_mes(uuid, date, uuid);

create function fn_acumulado_mes(
  p_entidade_id     uuid,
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
  where fn_pode_executar()
    and c.entidade_id = p_entidade_id
    and c.pessoa_id = p_pessoa_id
    and c.competencia = date_trunc('month', p_data)::date
    and c.situacao <> 'cancelada'
    and (p_excluir_compra is null or c.id <> p_excluir_compra);
$$;

comment on function fn_acumulado_mes(uuid, uuid, date, uuid) is
  'Total pago ao CPF no mês-calendário, dentro da empresa compradora (decisão de 24/09/2026).';

revoke all on function fn_acumulado_mes(uuid, uuid, date, uuid) from public;
revoke all on function fn_acumulado_mes(uuid, uuid, date, uuid) from anon;
grant execute on function fn_acumulado_mes(uuid, uuid, date, uuid) to authenticated;
grant execute on function fn_acumulado_mes(uuid, uuid, date, uuid) to service_role;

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
  sum(c.valor_pago) / nullif(fn_parametro('teto_isencao_mensal', c.competencia), 0) as uso_do_teto,
  c.entidade_id
from compra c
join pessoa p on p.id = c.pessoa_id
where c.situacao <> 'cancelada'
group by c.entidade_id, c.pessoa_id, p.cpf, p.nome, c.competencia;

-- ---------------------------------------------------------------------
-- fn_avaliar_compra — corpo da 0004_regras_e_views.sql:274, com:
--   · a guarda de operador;
--   · R1, R3 e R4 restritos à empresa da compra.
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
