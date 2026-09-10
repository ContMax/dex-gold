-- =====================================================================
-- Portal Financeiro — BPO Dex Gold
-- 9014_verificar_cliente.sql — provar que a 9013 vale
--
-- Faixa 9000–9999: território do cliente.
-- =====================================================================
--
-- Terceira vez neste formato (9010, 9012). As constraints não dão para
-- exercitar pela API — o RLS só deixa admin escrever. A migration tenta cada
-- violação e FALHA se alguma passar. Não deixa dado.
-- =====================================================================

do $$
declare
  v_id   uuid;
  v_cod  text;
  v_cod2 text;
begin
  ---------------------------------------------------------------- 1
  begin
    insert into cliente (tipo_pessoa, nome, documento)
    values ('pf', '__verificacao_9014__', '44439352000113');
    raise exception 'cliente_documento_formato NAO impediu CNPJ num PF';
  exception when check_violation then null;
  end;

  ---------------------------------------------------------------- 2
  begin
    insert into cliente (tipo_pessoa, nome, documento)
    values ('pj', '__verificacao_9014__', '12345678901');
    raise exception 'cliente_documento_formato NAO impediu CPF num PJ';
  exception when check_violation then null;
  end;

  ---------------------------------------------------------------- 3
  begin
    insert into cliente (tipo_pessoa, nome, rg)
    values ('pj', '__verificacao_9014__', '1234567');
    raise exception 'cliente_rg_so_pf NAO impediu RG em PJ';
  exception when check_violation then null;
  end;

  ---------------------------------------------------------------- 4
  begin
    insert into cliente (tipo_pessoa, nome, data_nascimento)
    values ('pj', '__verificacao_9014__', '1990-01-01');
    raise exception 'cliente_nascimento_so_pf NAO impediu nascimento em PJ';
  exception when check_violation then null;
  end;

  ---------------------------------------------------------------- 5
  begin
    insert into cliente (tipo_pessoa, nome, contribuinte)
    values ('pf', '__verificacao_9014__', '5');
    raise exception 'cliente_contribuinte_valido NAO impediu codigo invalido';
  exception when check_violation then null;
  end;

  ---------------------------------------------------------------- 6
  begin
    insert into cliente (tipo_pessoa, nome, uf)
    values ('pf', '__verificacao_9014__', 'rs');
    raise exception 'cliente_uf_formato NAO impediu UF minuscula';
  exception when check_violation then null;
  end;

  ---------------------------------------------------------------- 7
  -- O caso legitimo passa, o padrao e PF, e o codigo vem sozinho.
  insert into cliente (nome, documento, rg, data_nascimento, uf, cep)
  values ('__verificacao_9014__ A', '12345678901', '1234567', '1990-01-01', 'RS', '92020475')
  returning id, codigo into v_id, v_cod;

  if v_cod is null or v_cod = '' then
    raise exception 'cliente_codigo_trg NAO preencheu o codigo';
  end if;

  if (select tipo_pessoa from cliente where id = v_id) <> 'pf' then
    raise exception 'o default de tipo_pessoa NAO e pf';
  end if;

  ---------------------------------------------------------------- 8
  insert into cliente (nome) values ('__verificacao_9014__ B') returning codigo into v_cod2;
  if v_cod2 = v_cod then
    raise exception 'cliente_codigo_seq repetiu o codigo %', v_cod;
  end if;

  ---------------------------------------------------------------- 9
  -- A sequencia do cliente e independente da do fornecedor.
  if v_cod = (select max(codigo) from fornecedor) then
    raise warning 'codigo de cliente coincidiu com o de fornecedor — conferir se as sequencias sao separadas';
  end if;

  ---------------------------------------------------------------- 10
  begin
    insert into cliente (nome, documento) values ('__verificacao_9014__ C', '12345678901');
    raise exception 'cliente_documento_uk NAO impediu CPF duplicado';
  exception when unique_violation then null;
  end;

  ---------------------------------------------------------------- 11
  insert into cliente_contato (cliente_id, tipo, nome) values (v_id, 'comercial', 'Contato de teste');

  delete from cliente where nome like '\_\_verificacao\_9014\_\_%';

  if exists (select 1 from cliente_contato where cliente_id = v_id) then
    raise exception 'o cascade de cliente_contato NAO apagou o contato';
  end if;

  raise notice 'cliente: constraints, default pf, codigo automatico e cascade estao valendo.';
end $$;
