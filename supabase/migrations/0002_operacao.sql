-- =====================================================================
-- Portal Financeiro — BPO Dex Gold
-- 0002_operacao.sql — o ciclo completo de uma compra
--   atendimento → compra → dossiê → lote → leva → apuração → venda
-- =====================================================================

-- ---------------------------------------------------------------------
-- Pessoa — quem vende o ouro. Chave é o CPF, nunca o nome.
-- ---------------------------------------------------------------------
-- Na base atual o mesmo CPF aparece como "iuri carvalho dos santos" e
-- "Iúri Carvalho dos Santos": 104 CPFs para 119 operações, e a recorrência
-- só aparecia se alguém reparasse.

create table pessoa (
  id             uuid primary key default gen_random_uuid(),
  cpf            text        not null unique,
  nome           text        not null,
  nome_busca     text        generated always as (lower(immutable_unaccent(nome))) stored,
  data_nascimento date,
  telefone       text,
  email          text,
  logradouro     text,
  numero         text,
  complemento    text,
  bairro         text,
  cidade         text,
  uf             char(2),
  cep            text,
  observacao     text,
  created_at     timestamptz not null default now(),
  updated_at     timestamptz not null default now(),

  constraint pessoa_cpf_formato check (cpf ~ '^[0-9]{11}$'),
  constraint pessoa_uf_formato  check (uf is null or uf ~ '^[A-Z]{2}$')
);

create index pessoa_nome_busca_idx on pessoa using gin (nome_busca gin_trgm_ops);
create index pessoa_endereco_idx   on pessoa (cep, numero) where cep is not null;

create trigger pessoa_touch before update on pessoa
  for each row execute function fn_touch_updated_at();

comment on column pessoa.cpf is 'Somente dígitos. É a identidade do cliente; nome é atributo.';

-- ---------------------------------------------------------------------
-- Atendimento — a caixa de entrada do WhatsApp
-- ---------------------------------------------------------------------
-- O cliente manda os dados de cada atendimento por WhatsApp e a operadora
-- transcreve. As mídias que chegam por lá (foto da balança, RG/CNH,
-- comprovante PIX) são justamente documentos do dossiê — entram direto.

create table atendimento (
  id                uuid primary key default gen_random_uuid(),
  entidade_id       uuid not null references entidade (id),
  situacao          situacao_atendimento not null default 'recebido',
  origem_telefone   text,
  origem_mensagem_id text,
  recebido_em       timestamptz not null,
  texto             text,
  lancado_por       uuid references usuario (id),
  lancado_em        timestamptz,
  descarte_motivo   text,
  created_at        timestamptz not null default now(),
  updated_at        timestamptz not null default now(),

  constraint atendimento_descarte_exige_motivo check (
    situacao <> 'descartado' or descarte_motivo is not null
  )
);

create index atendimento_situacao_idx on atendimento (situacao, recebido_em desc);
create unique index atendimento_mensagem_uk
  on atendimento (origem_mensagem_id) where origem_mensagem_id is not null;

create trigger atendimento_touch before update on atendimento
  for each row execute function fn_touch_updated_at();

create table atendimento_midia (
  id             uuid primary key default gen_random_uuid(),
  atendimento_id uuid not null references atendimento (id) on delete cascade,
  storage_path   text not null,
  mime_type      text,
  bytes          bigint,
  recebido_em    timestamptz not null default now(),
  created_at     timestamptz not null default now()
);

create index atendimento_midia_atendimento_idx on atendimento_midia (atendimento_id);

-- ---------------------------------------------------------------------
-- Compra
-- ---------------------------------------------------------------------

create table compra (
  id              uuid primary key default gen_random_uuid(),
  entidade_id     uuid not null references entidade (id),
  pessoa_id       uuid not null references pessoa (id),
  atendimento_id  uuid references atendimento (id),

  data            date          not null,
  -- data::timestamp e não data direto: date_trunc(text, date) resolve para a
  -- versão timestamptz, que é STABLE e não serve em coluna gerada.
  competencia     date          generated always as (date_trunc('month', data::timestamp)::date) stored,

  valor_pago      numeric(14,2) not null check (valor_pago > 0),
  forma_pagamento forma_pagamento not null,

  nf_entrada      text,
  nf_entrada_chave text,
  descricao_joias text,

  situacao        situacao_compra not null default 'rascunho',
  lote_id         uuid,           -- FK adicionada depois de criar lote
  cancelada_motivo text,

  override_motivo text,           -- justificativa quando o operador segue apesar de um bloqueio

  criado_por      uuid references usuario (id),
  created_at      timestamptz not null default now(),
  updated_at      timestamptz not null default now(),

  constraint compra_nf_formato check (nf_entrada is null or nf_entrada ~ '^[0-9]+$'),
  constraint compra_chave_formato check (nf_entrada_chave is null or nf_entrada_chave ~ '^[0-9]{44}$'),
  constraint compra_cancelada_exige_motivo check (
    situacao <> 'cancelada' or cancelada_motivo is not null
  ),
  -- Uma compra só sai de rascunho com nota de entrada. É a NF que dá lastro
  -- fiscal à operação; "NF FOI GERADA?" preenchido à mão não serve de controle.
  constraint compra_confirmada_exige_nf check (
    situacao <> 'confirmada' or nf_entrada is not null
  )
);

create unique index compra_nf_entrada_uk
  on compra (entidade_id, nf_entrada) where nf_entrada is not null;
create index compra_pessoa_competencia_idx on compra (pessoa_id, competencia);
create index compra_entidade_data_idx      on compra (entidade_id, data desc);
create index compra_lote_idx               on compra (lote_id) where lote_id is not null;

create trigger compra_touch before update on compra
  for each row execute function fn_touch_updated_at();

comment on column compra.competencia is
  'Primeiro dia do mês da compra. O teto de isenção é apurado por mês-calendário, '
  'então a competência é indexada e nunca calculada em tempo de consulta.';

-- ---------------------------------------------------------------------
-- Itens da compra — o que na planilha é um bloco vertical de colunas
-- ---------------------------------------------------------------------
-- Na PLANILHA V.O cada transação é um bloco com uma coluna por teor. Nada
-- soma, nada filtra. Aqui vira uma linha por teor.

create table compra_item (
  id                uuid primary key default gen_random_uuid(),
  compra_id         uuid     not null references compra (id) on delete cascade,
  teor_id           smallint not null references teor (id),

  gramas_brutas     numeric(10,3) not null check (gramas_brutas > 0),

  -- Snapshot da pureza no momento do lançamento. Se a tabela de referência
  -- mudar amanhã, o histórico não se reescreve sozinho.
  pureza_declarada  numeric(6,5) not null check (pureza_declarada > 0 and pureza_declarada <= 1),
  gramas_finas_declaradas numeric(12,4)
    generated always as (round(gramas_brutas * pureza_declarada, 4)) stored,

  created_at        timestamptz not null default now(),

  unique (compra_id, teor_id)
);

create index compra_item_compra_idx on compra_item (compra_id);

-- ---------------------------------------------------------------------
-- Dossiê
-- ---------------------------------------------------------------------
-- A contraparte exige, por atendimento: DANFE, RG ou CNH, comprovante de
-- pagamento, foto da joia na balança e ficha cadastral. São esses cinco que
-- a regra de "dossiê completo" confere antes de a compra entrar numa leva.

create table documento (
  id            uuid primary key default gen_random_uuid(),
  compra_id     uuid not null references compra (id) on delete cascade,
  tipo          tipo_documento not null,
  storage_path  text not null,
  mime_type     text,
  bytes         bigint,
  origem_midia_id uuid references atendimento_midia (id),
  enviado_por   uuid references usuario (id),
  created_at    timestamptz not null default now()
);

create index documento_compra_tipo_idx on documento (compra_id, tipo);

-- ---------------------------------------------------------------------
-- Lote e leva
-- ---------------------------------------------------------------------
-- O número de controle da embalagem NÃO é renumerado quando uma operação
-- sai da remessa — os envelopes físicos já foram etiquetados. Buraco na
-- sequência é normal, não é erro.

create table leva (
  id           uuid primary key default gen_random_uuid(),
  entidade_id  uuid     not null references entidade (id),
  numero       integer  not null,
  situacao     situacao_leva not null default 'aberta',
  data_envio   date,
  observacao   text,
  created_at   timestamptz not null default now(),
  updated_at   timestamptz not null default now(),

  unique (entidade_id, numero),
  constraint leva_enviada_exige_data check (situacao = 'aberta' or data_envio is not null)
);

create trigger leva_touch before update on leva
  for each row execute function fn_touch_updated_at();

create table lote (
  id                    uuid primary key default gen_random_uuid(),
  entidade_id           uuid    not null references entidade (id),
  numero_controle       integer not null,
  leva_id               uuid    references leva (id),
  created_at            timestamptz not null default now(),

  unique (entidade_id, numero_controle)
);

create index lote_leva_idx on lote (leva_id) where leva_id is not null;

alter table compra
  add constraint compra_lote_fk foreign key (lote_id) references lote (id);

-- ---------------------------------------------------------------------
-- Importação da apuração
-- ---------------------------------------------------------------------
-- A apuração do material não vem em laudo: é preenchida direto na planilha
-- que vive no SharePoint da contraparte, editável por eles, sem versão.
-- Cada leitura é congelada aqui com hash, para que uma alteração posterior
-- do lado de lá apareça em vez de passar batida.

create table importacao_apuracao (
  id            uuid primary key default gen_random_uuid(),
  arquivo_nome  text not null,
  hash_sha256   text not null,
  linhas        integer,
  importado_por uuid references usuario (id),
  importado_em  timestamptz not null default now(),
  observacao    text,

  constraint importacao_hash_formato check (hash_sha256 ~ '^[0-9a-f]{64}$')
);

create index importacao_apuracao_em_idx on importacao_apuracao (importado_em desc);

-- ---------------------------------------------------------------------
-- Venda para a contraparte
-- ---------------------------------------------------------------------
-- Alpha Minerals e Aurora são a mesma empresa — um cadastro só, em `entidade`
-- não, mas em `contraparte`, porque não é entidade do BPO.

create table contraparte (
  id          uuid primary key default gen_random_uuid(),
  nome        text not null,
  cnpj        text,
  apelidos    text[] not null default '{}',
  ativa       boolean not null default true,
  created_at  timestamptz not null default now(),

  constraint contraparte_cnpj_formato check (cnpj is null or cnpj ~ '^[0-9]{14}$')
);

create table venda (
  id             uuid primary key default gen_random_uuid(),
  entidade_id    uuid not null references entidade (id),
  contraparte_id uuid not null references contraparte (id),
  leva_id        uuid references leva (id),
  data           date,
  valor          numeric(14,2) check (valor is null or valor > 0),
  peso_fino_total numeric(12,4),
  created_at     timestamptz not null default now(),
  updated_at     timestamptz not null default now()
);

create trigger venda_touch before update on venda
  for each row execute function fn_touch_updated_at();

-- Uma venda pode carregar mais de uma nota: no arquivo da contraparte a
-- coluna aparece como "63990140/63990155".
create table venda_nota (
  id        uuid primary key default gen_random_uuid(),
  venda_id  uuid not null references venda (id) on delete cascade,
  numero    text not null,

  unique (venda_id, numero),
  constraint venda_nota_formato check (numero ~ '^[0-9]+$')
);

-- ---------------------------------------------------------------------
-- Apuração — o passo que hoje só existe do lado da contraparte
-- ---------------------------------------------------------------------

create table apuracao (
  id             uuid primary key default gen_random_uuid(),
  compra_id      uuid not null references compra (id) on delete cascade,
  venda_id       uuid references venda (id),
  importacao_id  uuid not null references importacao_apuracao (id),

  peso_fino      numeric(12,4) not null check (peso_fino > 0),
  teor_apurado   numeric(6,5)  not null check (teor_apurado > 0 and teor_apurado <= 1),

  created_at     timestamptz not null default now(),
  updated_at     timestamptz not null default now(),

  unique (compra_id)
);

create index apuracao_venda_idx      on apuracao (venda_id);
create index apuracao_importacao_idx on apuracao (importacao_id);

create trigger apuracao_touch before update on apuracao
  for each row execute function fn_touch_updated_at();

-- Histórico: se uma reimportação mudar peso fino ou teor de uma operação já
-- apurada, o valor anterior fica registrado. É a única defesa contra uma
-- planilha de terceiro que pode ser editada sem aviso.
create table apuracao_historico (
  id                 uuid primary key default gen_random_uuid(),
  apuracao_id        uuid not null references apuracao (id) on delete cascade,
  peso_fino_anterior numeric(12,4) not null,
  teor_anterior      numeric(6,5)  not null,
  peso_fino_novo     numeric(12,4) not null,
  teor_novo          numeric(6,5)  not null,
  importacao_id      uuid references importacao_apuracao (id),
  registrado_em      timestamptz not null default now()
);

create index apuracao_historico_apuracao_idx on apuracao_historico (apuracao_id, registrado_em desc);

create or replace function fn_apuracao_historico()
returns trigger
language plpgsql
set search_path = public, pg_temp
as $$
begin
  if new.peso_fino is distinct from old.peso_fino
     or new.teor_apurado is distinct from old.teor_apurado then
    insert into apuracao_historico (
      apuracao_id, peso_fino_anterior, teor_anterior,
      peso_fino_novo, teor_novo, importacao_id
    )
    values (old.id, old.peso_fino, old.teor_apurado,
            new.peso_fino, new.teor_apurado, new.importacao_id);
  end if;
  return new;
end;
$$;

create trigger apuracao_historico_trg after update on apuracao
  for each row execute function fn_apuracao_historico();

-- ---------------------------------------------------------------------
-- Recebimento
-- ---------------------------------------------------------------------
-- Não existe tabela `recebimento`. Recebimento é BAIXA de um lançamento a
-- receber, em 0003_financeiro.sql. Duas formas de registrar entrada de
-- dinheiro no mesmo banco viram, mais cedo ou mais tarde, dois saldos
-- diferentes para a mesma conta.
--
-- A venda gera automaticamente o lançamento a receber (0007_financeiro_regras.sql).
