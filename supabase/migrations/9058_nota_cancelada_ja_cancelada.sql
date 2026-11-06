-- =====================================================================
-- Portal Financeiro — BPO Dex Gold
-- 9058_nota_cancelada_ja_cancelada.sql — nota cancelada no Bling cuja compra
-- (ou venda) já tinha sido cancelada aqui
--
-- Faixa 9000–9999: território do cliente.
-- =====================================================================
--
-- A NF 63990313 (Dex Gold) foi cancelada no Bling em 23/10/2026, antes do
-- cancelamento automático (9055, 29/10), e a compra foi cancelada à mão. O
-- registro em integracao.bling_nota ficou "importada", porque a varredura só
-- volta 3 dias e nunca mais a viu.
--
-- Uma varredura com data de início antiga resolve o registro, mas a 9055
-- gravaria "Não havia compra nem venda dela aqui", o que é falso: a compra
-- existe, só já estava cancelada. Aqui fn_bling_cancelar_nota passa a achar
-- também a compra/venda já cancelada da chave e diz isso na mensagem.
-- =====================================================================

create or replace function fn_bling_cancelar_nota(
  p_entidade uuid,
  p_bling_id bigint,
  p_origem   text,
  p_tipo     smallint default null,
  p_numero   text default null,
  p_chave    text default null
)
returns text
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_visto  boolean;
  v_reg_c  uuid;
  v_reg_v  uuid;
  v_compra uuid;
  v_venda  uuid;
  v_ja_c   uuid;
  v_ja_v   uuid;
  v_nf     text := coalesce(nullif(ltrim(p_numero, '0'), ''), p_numero);
  v_motivo text;
  v_estado text;
  v_msg    text;
begin
  perform fn_exigir_operador();
  v_motivo := 'NF ' || coalesce(v_nf, p_bling_id::text) || ' cancelada no Bling';

  select n.compra_id, n.venda_balcao_id into v_reg_c, v_reg_v
  from integracao.bling_nota n
  where n.entidade_id = p_entidade and n.bling_id = p_bling_id;
  v_visto := found;

  select c.id into v_compra from compra c
  where c.entidade_id = p_entidade and c.situacao <> 'cancelada'
    and (c.nf_entrada_chave = p_chave or c.id = v_reg_c)
  limit 1;

  select v.id into v_venda from venda_balcao v
  where v.entidade_id = p_entidade and v.situacao <> 'cancelada'
    and (v.nf_saida_chave = p_chave or v.id = v_reg_v)
  limit 1;

  -- Nada ativo: pode ser que já tenha sido cancelada aqui (9058).
  if v_compra is null and v_venda is null then
    select c.id into v_ja_c from compra c
    where c.entidade_id = p_entidade and c.situacao = 'cancelada'
      and (c.nf_entrada_chave = p_chave or c.id = v_reg_c)
    limit 1;

    if v_ja_c is null then
      select v.id into v_ja_v from venda_balcao v
      where v.entidade_id = p_entidade and v.situacao = 'cancelada'
        and (v.nf_saida_chave = p_chave or v.id = v_reg_v)
      limit 1;
    end if;
  end if;

  if v_compra is null and v_venda is null and v_ja_c is null and v_ja_v is null and not v_visto then
    return 'ignorada';
  end if;

  begin
    if v_compra is not null then
      update compra set situacao = 'cancelada', cancelada_motivo = v_motivo where id = v_compra;
      v_msg := 'Cancelada no Bling: a compra foi cancelada aqui.';
    elsif v_venda is not null then
      update venda_balcao set situacao = 'cancelada', cancelada_motivo = v_motivo where id = v_venda;
      v_msg := 'Cancelada no Bling: a venda foi cancelada aqui.';
    elsif v_ja_c is not null then
      v_compra := v_ja_c;
      v_msg := 'Cancelada no Bling: a compra já estava cancelada aqui.';
    elsif v_ja_v is not null then
      v_venda := v_ja_v;
      v_msg := 'Cancelada no Bling: a venda já estava cancelada aqui.';
    else
      v_msg := 'Cancelada no Bling. Não havia compra nem venda dela aqui.';
    end if;
    v_estado := 'cancelada';
  exception when others then
    v_estado := 'erro';
    v_msg := 'Cancelada no Bling, mas não deu para cancelar aqui: ' || sqlerrm;
  end;

  insert into integracao.bling_nota as n (
    entidade_id, bling_id, origem, estado, mensagem, tipo, numero, chave,
    compra_id, venda_balcao_id, tentativas, processada_em
  ) values (
    p_entidade, p_bling_id, p_origem, v_estado, v_msg, p_tipo, p_numero, p_chave,
    v_compra, v_venda, 1, now()
  )
  on conflict (entidade_id, bling_id) do update set
    origem          = excluded.origem,
    estado          = excluded.estado,
    mensagem        = excluded.mensagem,
    tipo            = coalesce(excluded.tipo, n.tipo),
    numero          = coalesce(excluded.numero, n.numero),
    chave           = coalesce(excluded.chave, n.chave),
    compra_id       = coalesce(excluded.compra_id, n.compra_id),
    venda_balcao_id = coalesce(excluded.venda_balcao_id, n.venda_balcao_id),
    tentativas      = n.tentativas + 1,
    processada_em   = now();

  return v_estado;
end;
$$;

revoke all on function fn_bling_cancelar_nota(uuid, bigint, text, smallint, text, text) from public, anon, authenticated;
grant execute on function fn_bling_cancelar_nota(uuid, bigint, text, smallint, text, text) to service_role;

-- ---------------------------------------------------------------------
-- Verificação: desfeita pelo rollback do sub-bloco.
-- ---------------------------------------------------------------------
do $$
declare
  v_ent   uuid;
  v_chave text := '43261099999999000191550010000005801000005803';
  r       record;
  v_est   text;
begin
  begin
    insert into entidade (tipo, nome) values ('pj', '__verificacao_9058__') returning id into v_ent;
    insert into conta (entidade_id, nome, saldo_inicial, data_inicial)
      values (v_ent, 'Conta teste', 0, current_date - 10);
    insert into integracao.bling_conexao (entidade_id, chave) values (v_ent, 'VERIFICACAO_9058');

    select * into r from fn_importar_compra_nfe(
      v_ent, '{"documento": "99.888.777/0001-44", "nome": "Vendedora Teste 9058"}',
      jsonb_build_object('data', current_date, 'valor_pago', 900, 'forma_pagamento', 'pix',
                         'nf_entrada', '580', 'nf_entrada_chave', v_chave, 'peso_bruto_g', 2.5));
    if r.situacao <> 'confirmada' then raise exception 'compra de teste ficou % (%)', r.situacao, r.mensagem; end if;
    perform fn_bling_nota_receber(v_ent, 951, 'webhook');
    perform fn_bling_nota_resultado(v_ent, 951, 'importada', null, 0::smallint, '000580', v_chave, r.compra_id, null);

    -- cancelada à mão antes de o Bling avisar
    update compra set situacao = 'cancelada', cancelada_motivo = 'à mão' where id = r.compra_id;

    v_est := fn_bling_cancelar_nota(v_ent, 951, 'varredura', 0::smallint, '000580', v_chave);
    if v_est <> 'cancelada' then raise exception 'devolveu %', v_est; end if;
    if (select mensagem from integracao.bling_nota where entidade_id = v_ent and bling_id = 951)
       <> 'Cancelada no Bling: a compra já estava cancelada aqui.' then
      raise exception 'mensagem inesperada: %', (select mensagem from integracao.bling_nota where entidade_id = v_ent and bling_id = 951);
    end if;
    if (select cancelada_motivo from compra where id = r.compra_id) <> 'à mão' then
      raise exception 'o motivo do cancelamento à mão foi sobrescrito';
    end if;

    -- nota nunca vista, mas com compra já cancelada pela chave: registra
    v_chave := '43261099999999000191550010000005811000005810';
    select * into r from fn_importar_compra_nfe(
      v_ent, '{"documento": "99.888.777/0001-44"}',
      jsonb_build_object('data', current_date, 'valor_pago', 700, 'forma_pagamento', 'pix',
                         'nf_entrada', '581', 'nf_entrada_chave', v_chave, 'peso_bruto_g', 2));
    update compra set situacao = 'cancelada', cancelada_motivo = 'à mão' where id = r.compra_id;
    if fn_bling_cancelar_nota(v_ent, 952, 'varredura', 0::smallint, '581', v_chave) <> 'cancelada' then
      raise exception 'compra já cancelada, achada pela chave, não foi registrada';
    end if;
    if (select compra_id from integracao.bling_nota where entidade_id = v_ent and bling_id = 952) <> r.compra_id then
      raise exception 'registro sem a compra';
    end if;

    -- nota desconhecida continua ignorada
    if fn_bling_cancelar_nota(v_ent, 953, 'varredura', 0::smallint, '582', '43261099999999000191550010000005821000005828') <> 'ignorada' then
      raise exception 'nota desconhecida não foi ignorada';
    end if;

    if has_function_privilege('anon', 'fn_bling_cancelar_nota(uuid, bigint, text, smallint, text, text)', 'execute')
       or has_function_privilege('authenticated', 'fn_bling_cancelar_nota(uuid, bigint, text, smallint, text, text)', 'execute') then
      raise exception 'fn_bling_cancelar_nota alcançável fora da service_role';
    end if;

    raise exception '__ok_9058__';
  exception when raise_exception then
    if sqlerrm <> '__ok_9058__' then
      raise;
    end if;
  end;
end $$;
