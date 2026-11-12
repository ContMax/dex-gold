-- =====================================================================
-- Portal Financeiro — BPO Dex Gold
-- 9064_devolucao_cancela_compra.sql — NF de devolução de compra cancela a
-- compra da nota devolvida
--
-- Faixa 9000–9999: território do cliente.
-- =====================================================================
--
-- Quando a NF de entrada já não pode ser cancelada no Bling, a Dex emite uma NF
-- de SAÍDA de devolução (natureza "Devolução de compra", CFOP 5503, finalidade 4)
-- que aponta a chave da entrada em NFref, e depois emite a entrada de novo. Até
-- aqui a devolução era ignorada ("Não é venda: Nota de devolução") e a compra
-- original seguia confirmada ao lado da nova: compra em dobro.
--
-- Em 12/11/2026 eram 6 (63990368–63990373, de 06/11), devolvendo entradas de
-- 27–28/10 reemitidas em 05/11. O levantamento de 06/11 já tinha deixado "cancelar
-- a compra quando chega a devolução" como regra a fazer.
--
-- A Edge Function (_shared/importarNota.ts, ehDevolucaoDeCompra) chama
-- fn_bling_devolver_compra com as chaves referenciadas. Como no cancelamento pelo
-- Bling (9055): se o banco recusar cancelar (baixa à mão, conciliação, leva), fica
-- erro em Integrações e a varredura tenta de novo. Devolução de valor diferente da
-- compra (parcial) não cancela: fica erro para o operador resolver.
-- =====================================================================

create or replace function fn_bling_devolver_compra(
  p_entidade uuid,
  p_numero   text,
  p_valor    numeric,
  p_chaves   text[]
)
returns jsonb
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_nf     text := coalesce(nullif(ltrim(p_numero, '0'), ''), p_numero);
  v_compra record;
begin
  perform fn_exigir_operador();

  -- A ativa primeiro; senão a já cancelada.
  select c.id, c.nf_entrada, c.valor_pago, c.situacao into v_compra
  from compra c
  where c.entidade_id = p_entidade and c.nf_entrada_chave = any(p_chaves)
  order by (c.situacao = 'cancelada'), c.data
  limit 1;

  if not found then
    return jsonb_build_object('estado', 'ignorada', 'compra_id', null,
      'mensagem', 'Devolução de compra: a nota devolvida não tem compra aqui.');
  end if;

  if v_compra.situacao = 'cancelada' then
    return jsonb_build_object('estado', 'importada', 'compra_id', v_compra.id,
      'mensagem', format('Devolução de compra: a compra NF %s já estava cancelada aqui.', v_compra.nf_entrada));
  end if;

  if p_valor is null or abs(p_valor - v_compra.valor_pago) > 0.01 then
    return jsonb_build_object('estado', 'erro', 'compra_id', v_compra.id,
      'mensagem', format('Devolução parcial da compra NF %s (%s de %s): cancele ou ajuste à mão.',
                         v_compra.nf_entrada, fn_brl(coalesce(p_valor, 0)), fn_brl(v_compra.valor_pago)));
  end if;

  begin
    update compra
       set situacao = 'cancelada',
           cancelada_motivo = format('Devolvida pela NF %s (devolução de compra)', v_nf)
     where id = v_compra.id;
  exception when others then
    return jsonb_build_object('estado', 'erro', 'compra_id', v_compra.id,
      'mensagem', format('Devolução da compra NF %s, mas não deu para cancelar aqui: %s', v_compra.nf_entrada, sqlerrm));
  end;

  return jsonb_build_object('estado', 'importada', 'compra_id', v_compra.id,
    'mensagem', format('Devolução de compra: a compra NF %s foi cancelada aqui.', v_compra.nf_entrada));
end;
$$;

comment on function fn_bling_devolver_compra(uuid, text, numeric, text[]) is
  'NF de devolução de compra (CFOP 5503) cancela a compra da nota devolvida (9064).';

revoke all on function fn_bling_devolver_compra(uuid, text, numeric, text[]) from public, anon, authenticated;
grant execute on function fn_bling_devolver_compra(uuid, text, numeric, text[]) to service_role;

-- As devoluções já ignoradas voltam para a fila; a varredura as refaz pela regra nova.
update integracao.bling_nota
   set estado = 'pendente', tentativas = 0
 where estado = 'ignorada'
   and mensagem = 'Não é venda: Nota de devolução.';

-- ---------------------------------------------------------------------
-- Verificação: desfeita pelo rollback do sub-bloco.
-- ---------------------------------------------------------------------
do $$
declare
  v_ent   uuid;
  v_ch1   text := '43261099999999000191550010000006401000006401';
  v_ch2   text := '43261099999999000191550010000006411000006412';
  v_ch3   text := '43261099999999000191550010000006421000006423';
  r1      record;
  r2      record;
  r3      record;
  v_res   jsonb;
begin
  begin
    insert into entidade (tipo, nome) values ('pj', '__verificacao_9064__') returning id into v_ent;
    insert into conta (entidade_id, nome, saldo_inicial, data_inicial)
      values (v_ent, 'Conta teste', 0, current_date - 10);

    select * into r1 from fn_importar_compra_nfe(v_ent, '{"documento": "99.888.777/0001-44", "nome": "Vendedora Teste 9064"}',
      jsonb_build_object('data', current_date, 'valor_pago', 900, 'forma_pagamento', 'pix',
                         'nf_entrada', '640', 'nf_entrada_chave', v_ch1, 'peso_bruto_g', 2.5));
    select * into r2 from fn_importar_compra_nfe(v_ent, '{"documento": "99.888.777/0001-44"}',
      jsonb_build_object('data', current_date, 'valor_pago', 800, 'forma_pagamento', 'pix',
                         'nf_entrada', '641', 'nf_entrada_chave', v_ch2, 'peso_bruto_g', 2));
    select * into r3 from fn_importar_compra_nfe(v_ent, '{"documento": "99.888.777/0001-44"}',
      jsonb_build_object('data', current_date, 'valor_pago', 700, 'forma_pagamento', 'pix',
                         'nf_entrada', '642', 'nf_entrada_chave', v_ch3, 'peso_bruto_g', 2));
    if r1.situacao <> 'confirmada' or r2.situacao <> 'confirmada' or r3.situacao <> 'confirmada' then
      raise exception 'compras de teste não ficaram confirmadas';
    end if;

    -- mesmo valor: cancela
    v_res := fn_bling_devolver_compra(v_ent, '000650', 900, array[v_ch1]);
    if v_res->>'estado' <> 'importada' or (v_res->>'compra_id')::uuid <> r1.compra_id then
      raise exception 'devolução total: %', v_res;
    end if;
    if (select situacao::text || '|' || cancelada_motivo from compra where id = r1.compra_id)
       <> 'cancelada|Devolvida pela NF 650 (devolução de compra)' then
      raise exception 'compra devolvida não foi cancelada';
    end if;

    -- de novo: já estava cancelada
    v_res := fn_bling_devolver_compra(v_ent, '650', 900, array[v_ch1]);
    if v_res->>'estado' <> 'importada' or v_res->>'mensagem' not like '%já estava cancelada%' then
      raise exception 'repetida: %', v_res;
    end if;

    -- valor diferente: erro sem cancelar
    v_res := fn_bling_devolver_compra(v_ent, '651', 300, array[v_ch2]);
    if v_res->>'estado' <> 'erro' or (select situacao from compra where id = r2.compra_id) <> 'confirmada' then
      raise exception 'devolução parcial: %', v_res;
    end if;

    -- cancelada também fica sem "enviado" (9062)
    update compra set enviado = true where id = r3.compra_id;
    v_res := fn_bling_devolver_compra(v_ent, '652', 700, array[v_ch3]);
    if (select enviado from compra where id = r3.compra_id) then
      raise exception 'compra devolvida continuou enviada';
    end if;

    -- sem compra
    v_res := fn_bling_devolver_compra(v_ent, '653', 100, array['43261099999999000191550010000006431000006439']);
    if v_res->>'estado' <> 'ignorada' then raise exception 'sem compra: %', v_res; end if;

    if has_function_privilege('anon', 'fn_bling_devolver_compra(uuid, text, numeric, text[])', 'execute')
       or has_function_privilege('authenticated', 'fn_bling_devolver_compra(uuid, text, numeric, text[])', 'execute') then
      raise exception 'fn_bling_devolver_compra alcançável fora da service_role';
    end if;

    raise exception '__ok_9064__';
  exception when raise_exception then
    if sqlerrm <> '__ok_9064__' then
      raise;
    end if;
  end;
end $$;
