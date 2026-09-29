-- =====================================================================
-- Portal Financeiro — BPO Dex Gold
-- 9032_venda_importada_nfe.sql — venda nascida da NF-e de saída
--
-- Faixa 9000–9999: território do cliente.
-- =====================================================================
--
-- A NF-e de saída emitida no Bling (ou o XML dela) vira uma venda de balcão
-- já confirmada. Decidido em 29/09/2026: nota para a refinaria também entra
-- como venda comum; cliente que não existe nasce do CPF/CNPJ da nota.
--
-- · A chave de acesso da NF de saída passa a ser única, como a da compra
--   (compra_nf_chave_uk, 9030). Venda cancelada libera a chave.
--
-- · fn_importar_venda_nfe faz tudo numa transação: acha ou cria o cliente,
--   cria a venda em rascunho, os itens, e confirma — o trigger da 9016 gera o
--   título a receber (e a baixa, se à vista). Se qualquer passo falha, nada
--   fica: sem rascunho órfão, que o operador nem poderia apagar (o delete de
--   venda_balcao é de supervisão).
--
--   É security definer porque cadastro de cliente é só de admin pela policy
--   da 9013; a guarda é fn_exigir_operador(), como toda função que escreve
--   (9021). Execute revogado de public e anon.
-- =====================================================================

create unique index if not exists venda_balcao_nf_chave_uk
  on venda_balcao (nf_saida_chave)
  where nf_saida_chave is not null and situacao <> 'cancelada';

create or replace function fn_importar_venda_nfe(
  p_entidade uuid,
  p_cliente  jsonb,   -- null = consumidor final; senão {documento, nome, cep, logradouro, numero, complemento, bairro, cidade, uf}
  p_venda    jsonb,   -- {data, forma_recebimento, a_prazo, vencimento, desconto, nf_saida, nf_saida_chave, observacao}
  p_itens    jsonb    -- [{descricao, quantidade, valor_unitario}]
)
returns uuid
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_doc     text := nullif(regexp_replace(coalesce(p_cliente ->> 'documento', ''), '\D', '', 'g'), '');
  v_cliente uuid;
  v_venda   uuid;
  v_item    jsonb;
begin
  perform fn_exigir_operador();

  if jsonb_typeof(p_itens) <> 'array' or jsonb_array_length(p_itens) = 0 then
    raise exception 'A nota não tem itens para a venda.';
  end if;

  if v_doc is not null then
    select c.id into v_cliente from cliente c where c.documento = v_doc;
    if v_cliente is null then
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
      returning id into v_cliente;
    end if;
  end if;

  insert into venda_balcao (
    entidade_id, cliente_id, data, forma_recebimento, a_prazo, vencimento, desconto,
    nf_saida, nf_saida_chave, observacao, situacao, criado_por
  ) values (
    p_entidade,
    v_cliente,
    (p_venda ->> 'data')::date,
    coalesce(p_venda ->> 'forma_recebimento', 'outro'),
    coalesce((p_venda ->> 'a_prazo')::boolean, false),
    (p_venda ->> 'vencimento')::date,
    coalesce((p_venda ->> 'desconto')::numeric, 0),
    nullif(p_venda ->> 'nf_saida', ''),
    nullif(p_venda ->> 'nf_saida_chave', ''),
    nullif(p_venda ->> 'observacao', ''),
    'rascunho',
    auth.uid()
  )
  returning id into v_venda;

  for v_item in select * from jsonb_array_elements(p_itens) loop
    insert into venda_balcao_item (venda_balcao_id, descricao, quantidade, valor_unitario)
    values (v_venda, v_item ->> 'descricao', (v_item ->> 'quantidade')::numeric, (v_item ->> 'valor_unitario')::numeric);
  end loop;

  update venda_balcao set situacao = 'confirmada' where id = v_venda;
  return v_venda;
end;
$$;

revoke all on function fn_importar_venda_nfe(uuid, jsonb, jsonb, jsonb) from public, anon;
grant execute on function fn_importar_venda_nfe(uuid, jsonb, jsonb, jsonb) to authenticated, service_role;

-- ---------------------------------------------------------------------
-- Verificação: desfeita pelo rollback do sub-bloco.
-- ---------------------------------------------------------------------
do $$
declare
  v_ent    uuid;
  v_v1     uuid;
  v_v2     uuid;
  v_chave  text := '43260999999999000191550010000000771000000770';
  v_total  numeric;
  v_n      integer;
begin
  begin
    insert into entidade (tipo, nome) values ('pj', '__verificacao_9032__') returning id into v_ent;

    v_v1 := fn_importar_venda_nfe(
      v_ent,
      '{"documento": "99.888.777/0001-66", "nome": "Cliente Teste 9032", "uf": "rs"}',
      jsonb_build_object('data', current_date, 'forma_recebimento', 'boleto', 'a_prazo', true,
                         'vencimento', current_date + 30, 'desconto', 100, 'nf_saida', '77',
                         'nf_saida_chave', v_chave, 'observacao', 'teste'),
      '[{"descricao": "ANEL", "quantidade": 2, "valor_unitario": 1500}, {"descricao": "Frete", "quantidade": 1, "valor_unitario": 50}]'
    );

    select total into v_total from vw_venda_balcao where id = v_v1;
    if v_total is distinct from 2950 then raise exception 'total da venda importada saiu %', v_total; end if;
    if (select situacao from venda_balcao where id = v_v1) <> 'confirmada' then
      raise exception 'venda importada não ficou confirmada';
    end if;
    select count(*) into v_n from lancamento where venda_balcao_id = v_v1;
    if v_n <> 1 then raise exception 'venda importada gerou % títulos', v_n; end if;

    -- mesma chave: recusada; e nada da segunda tentativa fica gravado
    begin
      perform fn_importar_venda_nfe(v_ent, '{"documento": "99888777000166"}',
        jsonb_build_object('data', current_date, 'nf_saida_chave', v_chave), '[{"descricao": "X", "quantidade": 1, "valor_unitario": 10}]');
      raise exception 'chave duplicada foi aceita';
    exception when unique_violation then
      null;
    end;
    select count(*) into v_n from venda_balcao where entidade_id = v_ent;
    if v_n <> 1 then raise exception 'importação recusada deixou % vendas', v_n; end if;

    -- mesmo documento: reaproveita o cliente
    v_v2 := fn_importar_venda_nfe(v_ent, '{"documento": "99888777000166", "nome": "Outro nome"}',
      jsonb_build_object('data', current_date), '[{"descricao": "Y", "quantidade": 1, "valor_unitario": 10}]');
    select count(*) into v_n from cliente where documento = '99888777000166';
    if v_n <> 1 then raise exception 'cliente duplicado pelo documento'; end if;

    if has_function_privilege('anon', 'fn_importar_venda_nfe(uuid, jsonb, jsonb, jsonb)', 'execute') then
      raise exception 'anon executa fn_importar_venda_nfe';
    end if;

    raise exception '__ok_9032__';
  exception when raise_exception then
    if sqlerrm <> '__ok_9032__' then
      raise;
    end if;
  end;
end $$;
