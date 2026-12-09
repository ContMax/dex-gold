-- =====================================================================
-- 9084 — Excluir e editar um movimento pelo Painel (Gastos da PF)
--
-- O diálogo de uma categoria em Gastos lista baixas. Antes só trocava a
-- categoria; um lançamento digitado duas vezes (aconteceu: "CARTÃO DE
-- CRÉDITO BANRISUL" R$ 11.432,05, 28/10/2026) não tinha como sair dali —
-- o trigger 9023 recusa cancelar com baixa, e estornar baixa de lançamento
-- manual não tinha tela.
--
-- fn_excluir_movimento(baixa, motivo)
--   · tira a conciliação (a linha do extrato volta para "A classificar"),
--     apaga as baixas do lançamento e o cancela com o motivo. O lançamento
--     não é apagado: fica cancelado, como no resto do sistema.
--   · lançamento automático (compra, venda, transferência) é recusado.
--   · linha do extrato que também paga outro lançamento é recusada.
--
-- fn_editar_movimento(baixa, descrição, data, valor)
--   · descrição sempre; data e valor só sem conciliação (o extrato manda),
--     com uma baixa só no lançamento e sem juros/desconto.
--
-- Escrita: fn_exigir_operador() (admin/operador). Revogadas de public.
-- =====================================================================

create or replace function fn_excluir_movimento(p_baixa_id uuid, p_motivo text default null)
returns void
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_lanc lancamento%rowtype;
  v_motivo text := nullif(btrim(coalesce(p_motivo, '')), '');
begin
  perform fn_exigir_operador();

  select l.* into v_lanc
  from baixa b join lancamento l on l.id = b.lancamento_id
  where b.id = p_baixa_id
  for update of l;

  if not found then
    raise exception 'Movimento não encontrado.' using errcode = 'no_data_found';
  end if;
  if v_lanc.automatico then
    raise exception 'Este movimento nasce de uma compra, venda ou transferência: desfaça na origem.'
      using errcode = 'check_violation';
  end if;
  if v_lanc.cancelado then
    raise exception 'Este lançamento já está cancelado.' using errcode = 'check_violation';
  end if;

  -- Linha do extrato dividida com outro lançamento: tirar só a nossa parte
  -- deixaria a conciliação sem fechar.
  if exists (
    select 1
    from baixa b
    join conciliacao k on k.baixa_id = b.id
    join conciliacao k2 on k2.extrato_item_id = k.extrato_item_id
    join baixa b2 on b2.id = k2.baixa_id
    where b.lancamento_id = v_lanc.id and b2.lancamento_id <> v_lanc.id
  ) then
    raise exception 'A linha do extrato deste movimento também paga outro lançamento. Desfaça a conciliação na Conciliação.'
      using errcode = 'check_violation';
  end if;

  delete from conciliacao k using baixa b
  where k.baixa_id = b.id and b.lancamento_id = v_lanc.id;

  delete from baixa where lancamento_id = v_lanc.id;

  update lancamento
  set cancelado = true,
      cancelado_motivo = coalesce(v_motivo, 'Excluído pelo Painel')
  where id = v_lanc.id;
end;
$$;

create or replace function fn_editar_movimento(
  p_baixa_id uuid, p_descricao text, p_data date, p_valor numeric
)
returns void
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_b    baixa%rowtype;
  v_lanc lancamento%rowtype;
  v_qtd  integer;
  v_desc text := nullif(btrim(coalesce(p_descricao, '')), '');
begin
  perform fn_exigir_operador();

  select * into v_b from baixa where id = p_baixa_id for update;
  if not found then
    raise exception 'Movimento não encontrado.' using errcode = 'no_data_found';
  end if;
  select * into v_lanc from lancamento where id = v_b.lancamento_id for update;

  if v_lanc.automatico then
    raise exception 'Este movimento nasce de uma compra, venda ou transferência: altere na origem.'
      using errcode = 'check_violation';
  end if;
  if v_lanc.cancelado then
    raise exception 'Lançamento cancelado não pode ser alterado.' using errcode = 'check_violation';
  end if;
  if v_desc is null then
    raise exception 'Informe a descrição.' using errcode = 'check_violation';
  end if;
  if p_data is null or p_valor is null or p_valor <= 0 then
    raise exception 'Informe data e valor maior que zero.' using errcode = 'check_violation';
  end if;

  update lancamento set descricao = v_desc where id = v_lanc.id and descricao is distinct from v_desc;

  if p_data = v_b.data and abs(p_valor - v_b.valor) < 0.005 then
    return;
  end if;

  if exists (select 1 from conciliacao where baixa_id = v_b.id) then
    raise exception 'Este movimento veio do extrato: data e valor seguem o banco. Exclua e classifique de novo.'
      using errcode = 'check_violation';
  end if;

  select count(*) into v_qtd from baixa where lancamento_id = v_lanc.id;
  if v_qtd > 1 then
    raise exception 'Este lançamento tem % pagamentos: altere data e valor em Pagar / Receber.', v_qtd
      using errcode = 'check_violation';
  end if;
  if v_b.juros <> 0 or v_b.desconto <> 0 then
    raise exception 'Pagamento com juros ou desconto: altere em Pagar / Receber.'
      using errcode = 'check_violation';
  end if;

  -- O trigger baixa_nao_excede compara com o valor do lançamento: sobe o
  -- título antes da baixa e só depois acerta o valor final.
  update lancamento set valor = greatest(valor, p_valor) where id = v_lanc.id;
  update baixa set data = p_data, valor = p_valor where id = v_b.id;
  update lancamento
  set valor = p_valor,
      vencimento = case when vencimento = v_b.data then p_data else vencimento end,
      emissao    = case when emissao    = v_b.data then p_data else emissao end
  where id = v_lanc.id;
end;
$$;

-- anon também: o Supabase concede direto a ele (default privileges), não só via public.
revoke execute on function fn_excluir_movimento(uuid, text) from public, anon;
revoke execute on function fn_editar_movimento(uuid, text, date, numeric) from public, anon;
grant execute on function fn_excluir_movimento(uuid, text) to authenticated, service_role;
grant execute on function fn_editar_movimento(uuid, text, date, numeric) to authenticated, service_role;
