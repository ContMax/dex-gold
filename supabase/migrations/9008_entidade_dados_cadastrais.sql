-- =====================================================================
-- Portal Financeiro — BPO Dex Gold
-- 9008_entidade_dados_cadastrais.sql — campos cadastrais de verdade em `entidade`
--
-- Faixa 9000–9999: território do cliente.
-- =====================================================================
--
-- POR QUE
--
-- A `entidade` nasceu com 8 colunas e nenhum campo cadastral. Quando os dados
-- reais da Dex Gold chegaram, a 9002 não teve onde pô-los e concatenou razão
-- social, duas inscrições estaduais, CNAE, endereço e sócio-administrador tudo
-- dentro de `observacao`. Texto livre não é consultável, não é validável e não
-- é editável pela tela.
--
-- O PADRÃO SEGUIDO
--
-- Endereço achatado na própria tabela, exatamente como `pessoa` já faz
-- (0002_operacao.sql:14-43): logradouro / numero / complemento / bairro /
-- cidade / uf char(2) / cep, mais telefone e email, com a mesma checagem de UF
-- e o mesmo índice parcial por CEP. Nada de tabela satélite — o schema já
-- resolveu essa questão uma vez, e repetir a resposta vale mais que inventar
-- uma segunda.
--
-- SEGURANÇA DESTA MIGRATION
--
-- Só acrescenta: `add column if not exists`, constraints criadas sob checagem
-- de `pg_constraint`, índice `if not exists`. Nenhum drop, nenhum alter type.
-- As três views que tocam `entidade` (vw_lancamento, vw_dre,
-- vw_painel_financeiro) listam colunas explicitamente, então não herdam nada e
-- não precisam ser recriadas. Não existe view com `select *` de entidade.
--
-- `entidade` já tem o trigger `entidade_touch` (0001_base.sql:110), então
-- `updated_at` continua se mantendo sozinho.
-- =====================================================================

alter table entidade
  add column if not exists razao_social         text,
  add column if not exists inscricoes_estaduais text[] not null default '{}',
  add column if not exists cnae                 text,
  add column if not exists telefone             text,
  add column if not exists email                text,
  add column if not exists logradouro           text,
  add column if not exists numero               text,
  add column if not exists complemento          text,
  add column if not exists bairro               text,
  add column if not exists cidade               text,
  add column if not exists uf                   char(2),
  add column if not exists cep                  text,
  add column if not exists dados_receita        jsonb;

comment on column entidade.nome is
  'Apelido operacional, curto. É chave de busca literal em seed e smoke tests '
  '(where nome = ...) e em useEntidade — NÃO trocar pela razão social.';
comment on column entidade.razao_social is
  'Razão social completa. É o que a tela mostra; `nome` é o apelido interno.';
comment on column entidade.inscricoes_estaduais is
  'Array porque uma PJ pode ter mais de uma IE — a Dex Gold tem duas no RS.';
comment on column entidade.dados_receita is
  'Resto do cartão da Receita: porte, natureza jurídica, capital social, data '
  'de abertura, situação cadastral. Fica em jsonb para não virar dez colunas '
  'que o sistema não consulta.';

-- ---------------------------------------------------------------- constraints
do $$
begin
  -- UF em duas maiúsculas, igual a pessoa_uf_formato (0002_operacao.sql:36).
  if not exists (select 1 from pg_constraint where conname = 'entidade_uf_formato') then
    alter table entidade
      add constraint entidade_uf_formato
      check (uf is null or uf ~ '^[A-Z]{2}$');
  end if;

  -- `regime` era text livre, sem constraint nenhuma: os valores esperados
  -- existiam só num comentário (0001_base.sql:95). Nada impedia gravar
  -- 'Simples Nacional', 'SIMPLES' ou 'lucro real' na mesma coluna.
  if not exists (select 1 from pg_constraint where conname = 'entidade_regime_valido') then
    alter table entidade
      add constraint entidade_regime_valido
      check (regime is null or regime in ('simples', 'presumido', 'real', 'mei'));
  end if;

  -- Pessoa física não tem regime tributário. Antes disto o formulário oferecia
  -- o campo para PF do mesmo jeito.
  if not exists (select 1 from pg_constraint where conname = 'entidade_regime_so_pj') then
    alter table entidade
      add constraint entidade_regime_so_pj
      check (regime is null or tipo = 'pj');
  end if;
end $$;

-- Espelha pessoa_endereco_idx (0002_operacao.sql:40).
create index if not exists entidade_endereco_idx
  on entidade (cep, numero) where cep is not null;
