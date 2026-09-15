-- =====================================================================
-- Portal Financeiro — BPO Dex Gold
-- 9015_entidade_natureza_juridica.sql — tipo de empresa (MEI, EI, LTDA, SLU…)
--
-- Faixa 9000–9999: território do cliente.
-- =====================================================================
--
-- POR QUE
--
-- A tela chamava PF/PJ de "Tipo", mas para empresa "tipo" é a natureza
-- jurídica: MEI, EI, LTDA, SLU, S/A. Não havia onde gravar isso — só dentro do
-- jsonb `dados_receita`, que não é validável nem editável pela tela.
--
-- ⚠ `regime = 'mei'` e `natureza_juridica = 'mei'` são coisas diferentes:
-- regime é tributário (SIMEI), natureza é a forma jurídica. Andam juntos quase
-- sempre, mas são colunas distintas de propósito.
--
-- SEGURANÇA DESTA MIGRATION
--
-- Só acrescenta: coluna nula, constraints sob checagem de `pg_constraint`, e o
-- preenchimento das duas PJ reais cuja razão social termina em LTDA — só onde
-- ainda está nulo. As views que tocam `entidade` listam colunas explicitamente
-- (ver 9008), então nada precisa ser recriado.
-- =====================================================================

alter table entidade
  add column if not exists natureza_juridica text;

comment on column entidade.natureza_juridica is
  'Forma jurídica da PJ: mei, ei, ltda, slu, sa, ss (sociedade simples), outra. '
  'Nula para PF. Não confundir com `regime` (tributário).';

do $$
begin
  if not exists (select 1 from pg_constraint where conname = 'entidade_natureza_juridica_valida') then
    alter table entidade
      add constraint entidade_natureza_juridica_valida
      check (natureza_juridica is null
             or natureza_juridica in ('mei', 'ei', 'ltda', 'slu', 'sa', 'ss', 'outra'));
  end if;

  -- Pessoa física não tem natureza jurídica — mesma regra de entidade_regime_so_pj.
  if not exists (select 1 from pg_constraint where conname = 'entidade_natureza_juridica_so_pj') then
    alter table entidade
      add constraint entidade_natureza_juridica_so_pj
      check (natureza_juridica is null or tipo = 'pj');
  end if;
end $$;

-- ---------------------------------------------------------------- dados reais
-- Dex Gold Comercio de Joias LTDA e L'femme Joias LTDA.
update entidade
   set natureza_juridica = 'ltda'
 where tipo = 'pj'
   and natureza_juridica is null
   and documento in ('44439352000113', '54589103000168');

-- ---------------------------------------------------------------- verificação
-- Mesmo padrão da 9010: tenta cada violação e falha se alguma passar.
do $$
declare
  v_id uuid;
begin
  begin
    insert into entidade (tipo, nome, natureza_juridica)
    values ('pf', '__verificacao_9015__', 'ltda');
    raise exception 'entidade_natureza_juridica_so_pj NAO impediu PF com natureza';
  exception when check_violation then null;
  end;

  begin
    insert into entidade (tipo, nome, natureza_juridica)
    values ('pj', '__verificacao_9015__', 'LTDA');
    raise exception 'entidade_natureza_juridica_valida NAO impediu valor fora da lista';
  exception when check_violation then null;
  end;

  insert into entidade (tipo, nome, natureza_juridica)
  values ('pj', '__verificacao_9015__', 'slu')
  returning id into v_id;
  delete from entidade where id = v_id;

  raise notice 'As duas constraints de natureza juridica estao valendo.';
end $$;
