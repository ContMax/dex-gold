-- =====================================================================
-- Portal Financeiro — BPO Dex Gold
-- 9049_teto_mensal_so_aviso.sql — teto de isenção mensal deixa de bloquear
--
-- Faixa 9000–9999: território do cliente.
-- =====================================================================
--
-- Decidido com o usuário em 23/10/2026: compra acima do teto de isenção mensal
-- (parâmetro teto_isencao_mensal) segue sem justificativa. Nenhuma lei impede a
-- Dex Gold de comprar mais; o teto é benefício do vendedor PF, e o alerta fica só
-- para informar.
--
--   · limite_mensal: severidade 'aviso' em vez de 'bloqueio', e não conta mais
--     em v_bloqueios. A compra confirma (inclusive a importada do Bling).
--   · limite_mensal_proximo (acima de 85%) continua igual.
--   · custo_grama_fina_alto continua sendo o único bloqueio da compra.
--
-- Corpo da 9035, só com o trecho do teto alterado.
-- =====================================================================

create or replace function fn_avaliar_compra(p_compra_id uuid)
returns integer
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v record; v_teto numeric; v_acumulado numeric; v_cotacao numeric; v_fator_max numeric; v_fator_min numeric; v_bloqueios integer := 0;
begin
  perform fn_exigir_operador();
  select * into v from vw_compra where id = p_compra_id;
  if not found then raise exception 'Compra % não encontrada', p_compra_id; end if;
  delete from alerta where compra_id = p_compra_id and tratado_em is null;
  -- Compra de empresa (cliente com CNPJ, 9035): as regras abaixo são de PF.
  if v.pessoa_id is null then return 0; end if;

  -- Teto mensal: só aviso (9049). Acima do teto a compra segue sem justificativa.
  v_teto := fn_parametro('teto_isencao_mensal', v.data);
  v_acumulado := fn_acumulado_mes(v.entidade_id, v.pessoa_id, v.data, null);
  if v_teto is not null and v_acumulado > v_teto then
    insert into alerta (regra, severidade, compra_id, mensagem, valores)
    values ('limite_mensal', 'aviso', p_compra_id,
      format('CPF acumula %s na competência %s, acima do teto de %s.', fn_brl(v_acumulado), to_char(v.competencia, 'MM/YYYY'), fn_brl(v_teto)),
      jsonb_build_object('acumulado', v_acumulado, 'teto', v_teto, 'competencia', v.competencia));
  elsif v_teto is not null and v_acumulado > v_teto * 0.85 then
    insert into alerta (regra, severidade, compra_id, mensagem, valores)
    values ('limite_mensal_proximo', 'aviso', p_compra_id,
      format('CPF já usou %s do teto do mês.', fn_pct(v_acumulado / v_teto, 1)),
      jsonb_build_object('acumulado', v_acumulado, 'teto', v_teto));
  end if;

  v_cotacao := fn_cotacao('ouro', v.data);
  v_fator_max := fn_parametro('fator_max_custo_grama_fina', v.data);
  v_fator_min := fn_parametro('fator_min_custo_grama_fina', v.data);
  if v_cotacao is not null and v.custo_grama_fina_declarada is not null then
    if v.custo_grama_fina_declarada > v_cotacao * v_fator_max then
      insert into alerta (regra, severidade, compra_id, mensagem, valores)
      values ('custo_grama_fina_alto', 'bloqueio', p_compra_id,
        format('%s por grama fina, contra cotação de %s. Acima do limite de %s.', fn_brl(v.custo_grama_fina_declarada), fn_brl(v_cotacao), fn_pct(v_fator_max, 0)),
        jsonb_build_object('custo_grama_fina', v.custo_grama_fina_declarada, 'cotacao', v_cotacao, 'fator_max', v_fator_max));
      v_bloqueios := v_bloqueios + 1;
    elsif v.custo_grama_fina_declarada < v_cotacao * v_fator_min then
      insert into alerta (regra, severidade, compra_id, mensagem, valores)
      values ('custo_grama_fina_baixo', 'aviso', p_compra_id,
        format('%s por grama fina, muito abaixo da cotação de %s. Conferir peso e valor.', fn_brl(v.custo_grama_fina_declarada), fn_brl(v_cotacao)),
        jsonb_build_object('custo_grama_fina', v.custo_grama_fina_declarada, 'cotacao', v_cotacao, 'fator_min', v_fator_min));
    end if;
  end if;

  if exists (select 1 from compra o where o.id <> p_compra_id and o.entidade_id = v.entidade_id and o.data = v.data
      and o.valor_pago = v.valor_pago and o.pessoa_id <> v.pessoa_id and o.situacao <> 'cancelada') then
    insert into alerta (regra, severidade, compra_id, mensagem, valores)
    values ('valor_identico_dia', 'aviso', p_compra_id,
      format('Outra compra de %s no mesmo dia, em CPF diferente.', fn_brl(v.valor_pago)),
      jsonb_build_object('valor', v.valor_pago, 'data', v.data));
  end if;

  declare v_grupo numeric; v_cpfs integer;
  begin
    select coalesce(sum(c.valor_pago), 0), count(distinct c.pessoa_id) into v_grupo, v_cpfs
    from compra c join pessoa pp on pp.id = c.pessoa_id
    where c.entidade_id = v.entidade_id and c.competencia = v.competencia and c.situacao <> 'cancelada' and pp.cep is not null
      and (pp.cep, coalesce(pp.numero, '')) = (select p2.cep, coalesce(p2.numero, '') from pessoa p2 where p2.id = v.pessoa_id);
    if v_cpfs > 1 and v_teto is not null and v_grupo > v_teto then
      insert into alerta (regra, severidade, compra_id, mensagem, valores)
      values ('agrupamento_endereco', 'aviso', p_compra_id,
        format('%s CPFs no mesmo endereço somam %s na competência %s.', v_cpfs, fn_brl(v_grupo), to_char(v.competencia, 'MM/YYYY')),
        jsonb_build_object('cpfs', v_cpfs, 'total_grupo', v_grupo, 'teto', v_teto));
    end if;
  end;
  return v_bloqueios;
end;
$$;

-- create or replace preserva os grants; reafirmado por segurança.
revoke all on function fn_avaliar_compra(uuid) from public;
revoke all on function fn_avaliar_compra(uuid) from anon;
grant execute on function fn_avaliar_compra(uuid) to authenticated;
grant execute on function fn_avaliar_compra(uuid) to service_role;
