-- =====================================================================
-- Portal Financeiro — BPO Dex Gold
-- 9010_verificar_constraints_entidade.sql — provar que a 9008 vale
--
-- Faixa 9000–9999: território do cliente.
-- =====================================================================
--
-- Constraint que ninguém testou é intenção, não garantia. As três da 9008 não
-- dão para exercitar pela API — o RLS só deixa admin inserir em `entidade`, e
-- não há sessão de admin aqui. Então a verificação vira migration: ela roda
-- como postgres, tenta cada violação, e **falha se alguma passar**.
--
-- Não deixa dado nenhum: os casos que devem falhar são revertidos pelo próprio
-- erro, e o caso positivo é apagado no fim. Se esta migration entrou no
-- histórico, as três constraints estão valendo.
-- =====================================================================

do $$
declare
  v_id uuid;
begin
  ---------------------------------------------------------------- 1
  -- Pessoa física não pode ter regime tributário.
  begin
    insert into entidade (tipo, nome, regime)
    values ('pf', '__verificacao_9010__', 'simples');
    raise exception 'entidade_regime_so_pj NAO impediu PF com regime';
  exception
    when check_violation then null;   -- esperado
  end;

  ---------------------------------------------------------------- 2
  -- Regime fora da lista fechada.
  begin
    insert into entidade (tipo, nome, regime)
    values ('pj', '__verificacao_9010__', 'Simples Nacional');
    raise exception 'entidade_regime_valido NAO impediu regime fora da lista';
  exception
    when check_violation then null;   -- esperado
  end;

  ---------------------------------------------------------------- 3
  -- UF fora do formato de duas maiúsculas.
  begin
    insert into entidade (tipo, nome, uf)
    values ('pj', '__verificacao_9010__', 'rs');
    raise exception 'entidade_uf_formato NAO impediu UF minuscula';
  exception
    when check_violation then null;   -- esperado
  end;

  ---------------------------------------------------------------- 4
  -- O caso legítimo tem que continuar passando: não adianta uma constraint
  -- que também barra o que é válido.
  insert into entidade (tipo, nome, regime, uf, cep, numero)
  values ('pj', '__verificacao_9010__', 'mei', 'SP', '01310100', '1000')
  returning id into v_id;

  delete from entidade where id = v_id;

  raise notice 'As tres constraints de entidade estao valendo.';
end $$;
