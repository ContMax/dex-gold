-- =====================================================================
-- Portal Financeiro — BPO Dex Gold
-- 9012_verificar_fornecedor.sql — provar que a 9011 vale
--
-- Faixa 9000–9999: território do cliente.
-- =====================================================================
--
-- Mesmo formato da 9010, que já provou funcionar. As constraints não dão para
-- exercitar pela API — o RLS só deixa admin escrever, e não há sessão de admin
-- fora do app. Então a verificação vira migration: roda como postgres, tenta
-- cada violação, e FALHA se alguma passar.
--
-- Não deixa dado: os casos que devem falhar são revertidos pelo próprio erro, e
-- os positivos são apagados no fim. Se esta migration entrou no histórico, tudo
-- que ela afirma é verdade.
-- =====================================================================

do $$
declare
  v_id   uuid;
  v_id2  uuid;
  v_cod  text;
  v_cod2 text;
begin
  ---------------------------------------------------------------- 1
  -- CNPJ com 13 dígitos.
  begin
    insert into fornecedor (tipo_pessoa, nome, documento)
    values ('pj', '__verificacao_9012__', '1234567890123');
    raise exception 'fornecedor_documento_formato NAO impediu CNPJ de 13 digitos';
  exception when check_violation then null;
  end;

  ---------------------------------------------------------------- 2
  -- CPF de 14 dígitos num PF.
  begin
    insert into fornecedor (tipo_pessoa, nome, documento)
    values ('pf', '__verificacao_9012__', '44439352000113');
    raise exception 'fornecedor_documento_formato NAO impediu CPF de 14 digitos';
  exception when check_violation then null;
  end;

  ---------------------------------------------------------------- 3
  -- Empresa não tem RG.
  begin
    insert into fornecedor (tipo_pessoa, nome, rg)
    values ('pj', '__verificacao_9012__', '1234567');
    raise exception 'fornecedor_rg_so_pf NAO impediu RG em PJ';
  exception when check_violation then null;
  end;

  ---------------------------------------------------------------- 4
  -- Nem data de nascimento.
  begin
    insert into fornecedor (tipo_pessoa, nome, data_nascimento)
    values ('pj', '__verificacao_9012__', '1990-01-01');
    raise exception 'fornecedor_nascimento_so_pf NAO impediu nascimento em PJ';
  exception when check_violation then null;
  end;

  ---------------------------------------------------------------- 5
  -- indIEDest fora dos três códigos da SEFAZ.
  begin
    insert into fornecedor (tipo_pessoa, nome, contribuinte)
    values ('pj', '__verificacao_9012__', '5');
    raise exception 'fornecedor_contribuinte_valido NAO impediu codigo invalido';
  exception when check_violation then null;
  end;

  ---------------------------------------------------------------- 6
  -- UF minúscula.
  begin
    insert into fornecedor (tipo_pessoa, nome, uf)
    values ('pj', '__verificacao_9012__', 'rs');
    raise exception 'fornecedor_uf_formato NAO impediu UF minuscula';
  exception when check_violation then null;
  end;

  ---------------------------------------------------------------- 7
  -- O caso legítimo tem que passar, e o código tem que vir preenchido sozinho.
  insert into fornecedor (tipo_pessoa, nome, documento, contribuinte, uf, cep)
  values ('pj', '__verificacao_9012__ A', '11222333000181', '9', 'SP', '01310100')
  returning id, codigo into v_id, v_cod;

  if v_cod is null or v_cod = '' then
    raise exception 'fornecedor_codigo_trg NAO preencheu o codigo automaticamente';
  end if;

  ---------------------------------------------------------------- 8
  -- O segundo tem que receber um código diferente.
  insert into fornecedor (tipo_pessoa, nome)
  values ('pf', '__verificacao_9012__ B')
  returning id, codigo into v_id2, v_cod2;

  if v_cod2 = v_cod then
    raise exception 'fornecedor_codigo_seq repetiu o codigo %', v_cod;
  end if;

  ---------------------------------------------------------------- 9
  -- Documento duplicado é recusado pelo índice único parcial.
  begin
    insert into fornecedor (tipo_pessoa, nome, documento)
    values ('pj', '__verificacao_9012__ C', '11222333000181');
    raise exception 'fornecedor_documento_uk NAO impediu CNPJ duplicado';
  exception when unique_violation then null;
  end;

  ---------------------------------------------------------------- 10
  -- Dois fornecedores sem documento convivem: o índice é parcial.
  insert into fornecedor (tipo_pessoa, nome) values ('pj', '__verificacao_9012__ D');

  ---------------------------------------------------------------- 11
  -- Contato adicional some junto com o fornecedor (on delete cascade).
  insert into fornecedor_contato (fornecedor_id, tipo, nome)
  values (v_id, 'financeiro', 'Contato de teste');

  delete from fornecedor where nome like '\_\_verificacao\_9012\_\_%';

  if exists (select 1 from fornecedor_contato where fornecedor_id = v_id) then
    raise exception 'o cascade de fornecedor_contato NAO apagou o contato';
  end if;

  raise notice 'fornecedor: seis constraints, o codigo automatico e o cascade estao valendo.';
end $$;
