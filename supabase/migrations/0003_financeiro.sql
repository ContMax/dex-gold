-- =====================================================================
-- Portal Financeiro — BPO Dex Gold
-- 0003_financeiro.sql — contas, plano de contas, lançamentos, baixas,
--                      transferências, extrato OFX e conciliação
-- =====================================================================
-- Um único conceito de dinheiro: `lancamento` é a obrigação (a pagar ou a
-- receber) e `baixa` é o dinheiro que efetivamente andou. Não existe tabela
-- separada de "recebimento" — duas formas de registrar entrada de caixa no
-- mesmo banco viram, mais cedo ou mais tarde, dois saldos diferentes para a
-- mesma conta.
-- =====================================================================

-- ---------------------------------------------------------------------
-- Contas bancárias
-- ---------------------------------------------------------------------

create table conta (
  id            uuid primary key default gen_random_uuid(),
  entidade_id   uuid not null references entidade (id),
  nome          text not null,
  banco         text,
  agencia       text,
  numero        text,
  saldo_inicial numeric(14,2) not null default 0,
  data_inicial  date          not null,
  ativa         boolean       not null default true,
  created_at    timestamptz   not null default now(),
  updated_at    timestamptz   not null default now()
);

create index conta_entidade_idx on conta (entidade_id) where ativa;

create trigger conta_touch before update on conta
  for each row execute function fn_touch_updated_at();

comment on column conta.saldo_inicial is
  'Saldo em data_inicial. O saldo corrente é este mais as baixas — nunca um '
  'campo mutável, que é como saldo de sistema financeiro fica errado.';

-- ---------------------------------------------------------------------
-- Plano de contas e centro de custo
-- ---------------------------------------------------------------------

create table categoria (
  id          uuid primary key default gen_random_uuid(),
  codigo      text not null unique,
  nome        text not null,
  natureza    natureza_lancamento not null,
  operacional boolean not null default true,   -- false = movimentação entre entidades/contas, fora do DRE
  pai_id      uuid references categoria (id),
  ativa       boolean not null default true,
  created_at  timestamptz not null default now()
);

comment on column categoria.operacional is
  'Transferência entre contas e aporte/retirada do sócio não são receita nem '
  'despesa. Ficam fora do DRE, mas dentro do fluxo de caixa.';

create table centro_custo (
  id          uuid primary key default gen_random_uuid(),
  entidade_id uuid references entidade (id),
  codigo      text not null,
  nome        text not null,
  ativo       boolean not null default true,
  created_at  timestamptz not null default now(),

  unique (entidade_id, codigo)
);

-- ---------------------------------------------------------------------
-- Lançamentos
-- ---------------------------------------------------------------------
-- Toda parcela é uma linha. `entidade_id` é obrigatório: é o que separa a PF
-- do sócio das PJs. Aporte e retirada entre elas são lançamentos explícitos
-- com contraparte_entidade_id preenchido, nunca um ajuste solto no caixa.

create table lancamento (
  id              uuid primary key default gen_random_uuid(),
  entidade_id     uuid not null references entidade (id),
  natureza        natureza_lancamento not null,
  categoria_id    uuid references categoria (id),
  centro_custo_id uuid references centro_custo (id),

  descricao       text          not null,
  documento       text,
  emissao         date          not null default current_date,
  vencimento      date          not null,
  competencia     date          not null,
  valor           numeric(14,2) not null check (valor > 0),

  parcela         smallint      not null default 1 check (parcela > 0),
  parcela_total   smallint      not null default 1 check (parcela_total > 0),

  conta_prevista_id uuid references conta (id),   -- para projeção de caixa

  -- Vínculos de origem: um lançamento nasce de algo do mundo real.
  compra_id       uuid references compra (id),
  venda_id        uuid references venda (id),
  pessoa_id       uuid references pessoa (id),
  contraparte_id  uuid references contraparte (id),
  contraparte_entidade_id uuid references entidade (id),
  transferencia_par_id uuid references lancamento (id),

  automatico      boolean not null default false,  -- gerado por trigger, não digitado

  cancelado       boolean not null default false,
  cancelado_motivo text,

  criado_por      uuid references usuario (id),
  created_at      timestamptz not null default now(),
  updated_at      timestamptz not null default now(),

  constraint lancamento_parcela_coerente check (parcela <= parcela_total),
  constraint lancamento_cancelado_exige_motivo check (
    not cancelado or cancelado_motivo is not null
  ),
  constraint lancamento_transferencia_nao_circular check (
    contraparte_entidade_id is null or contraparte_entidade_id <> entidade_id
  )
);

create index lancamento_entidade_venc_idx on lancamento (entidade_id, vencimento) where not cancelado;
create index lancamento_competencia_idx   on lancamento (entidade_id, competencia) where not cancelado;
create index lancamento_compra_idx        on lancamento (compra_id) where compra_id is not null;
create index lancamento_venda_idx         on lancamento (venda_id)  where venda_id  is not null;
create index lancamento_natureza_idx      on lancamento (natureza, vencimento) where not cancelado;

create trigger lancamento_touch before update on lancamento
  for each row execute function fn_touch_updated_at();

-- ---------------------------------------------------------------------
-- Baixas — o dinheiro que efetivamente andou
-- ---------------------------------------------------------------------

create table baixa (
  id            uuid primary key default gen_random_uuid(),
  lancamento_id uuid not null references lancamento (id) on delete cascade,
  conta_id      uuid not null references conta (id),
  data          date          not null,
  valor         numeric(14,2) not null check (valor > 0),
  juros         numeric(14,2) not null default 0 check (juros >= 0),
  desconto      numeric(14,2) not null default 0 check (desconto >= 0),
  observacao    text,
  criado_por    uuid references usuario (id),
  created_at    timestamptz not null default now()
);

create index baixa_lancamento_idx on baixa (lancamento_id);
create index baixa_conta_data_idx on baixa (conta_id, data);

-- Impede baixar mais do que o lançamento vale. Sem isso, um duplo clique na
-- tela de quitação vira saldo de caixa errado, e ninguém percebe até a
-- conciliação não fechar.
create or replace function fn_trg_baixa_nao_excede()
returns trigger
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_valor    numeric;
  v_baixado  numeric;
begin
  select l.valor into v_valor from lancamento l where l.id = new.lancamento_id;

  select coalesce(sum(b.valor - b.juros + b.desconto), 0) into v_baixado
  from baixa b
  where b.lancamento_id = new.lancamento_id
    and (tg_op = 'INSERT' or b.id <> new.id);

  if v_baixado + (new.valor - new.juros + new.desconto) > v_valor + 0.005 then
    raise exception
      'Baixa de % excede o saldo do lançamento (valor %, já baixado %).',
      fn_brl(new.valor), fn_brl(v_valor), fn_brl(v_baixado)
      using errcode = 'check_violation';
  end if;

  return new;
end;
$$;

create trigger baixa_nao_excede_trg
  before insert or update of valor, juros, desconto on baixa
  for each row execute function fn_trg_baixa_nao_excede();

comment on table baixa is
  'Juros e desconto entram no valor movimentado na conta, mas não abatem o '
  'principal: o que quita o lançamento é (valor - juros + desconto).';

-- ---------------------------------------------------------------------
-- Transferência entre contas
-- ---------------------------------------------------------------------
-- Não é receita nem despesa. Vira dois lançamentos ligados por
-- transferencia_par_id, cada um com sua baixa na conta certa — assim o
-- fluxo de caixa por conta fecha e o DRE não infla.

create table transferencia (
  id            uuid primary key default gen_random_uuid(),
  conta_origem_id  uuid not null references conta (id),
  conta_destino_id uuid not null references conta (id),
  data          date          not null,
  valor         numeric(14,2) not null check (valor > 0),
  descricao     text,
  lancamento_saida_id  uuid references lancamento (id),
  lancamento_entrada_id uuid references lancamento (id),
  criado_por    uuid references usuario (id),
  created_at    timestamptz not null default now(),

  constraint transferencia_contas_distintas check (conta_origem_id <> conta_destino_id)
);

create index transferencia_data_idx on transferencia (data);

-- ---------------------------------------------------------------------
-- Extrato bancário — importação OFX
-- ---------------------------------------------------------------------

create table importacao_extrato (
  id            uuid primary key default gen_random_uuid(),
  conta_id      uuid not null references conta (id),
  arquivo_nome  text not null,
  hash_sha256   text not null,
  periodo_ini   date,
  periodo_fim   date,
  linhas        integer,
  linhas_novas  integer,
  importado_por uuid references usuario (id),
  importado_em  timestamptz not null default now(),

  constraint importacao_extrato_hash_formato check (hash_sha256 ~ '^[0-9a-f]{64}$')
);

create unique index importacao_extrato_hash_uk on importacao_extrato (conta_id, hash_sha256);

create table extrato_item (
  id            uuid primary key default gen_random_uuid(),
  conta_id      uuid not null references conta (id),
  importacao_id uuid not null references importacao_extrato (id),

  fitid         text          not null,   -- identificador único da transação no OFX
  data          date          not null,
  valor         numeric(14,2) not null,   -- negativo = saída
  descricao     text,
  memo          text,
  ignorado      boolean       not null default false,
  ignorado_motivo text,
  created_at    timestamptz not null default now(),

  constraint extrato_ignorado_exige_motivo check (not ignorado or ignorado_motivo is not null)
);

-- O FITID é o que impede a mesma transação de entrar duas vezes quando o
-- OFX é reimportado com período sobreposto. É a razão de a importação poder
-- rodar todo dia sem medo.
create unique index extrato_item_fitid_uk on extrato_item (conta_id, fitid);
create index extrato_item_conta_data_idx  on extrato_item (conta_id, data);

-- ---------------------------------------------------------------------
-- Conciliação
-- ---------------------------------------------------------------------

create table conciliacao (
  id              uuid primary key default gen_random_uuid(),
  extrato_item_id uuid not null references extrato_item (id) on delete cascade,
  baixa_id        uuid not null references baixa (id) on delete cascade,
  automatica      boolean not null default false,
  conciliado_por  uuid references usuario (id),
  created_at      timestamptz not null default now()
);

-- Casamento 1-para-1: os dois índices únicos impedem que a mesma linha do
-- banco quite duas coisas, e que a mesma baixa seja conciliada duas vezes.
create unique index conciliacao_extrato_uk on conciliacao (extrato_item_id);
create unique index conciliacao_baixa_uk   on conciliacao (baixa_id);

-- Uma baixa só concilia com uma linha de extrato da MESMA conta e de valor
-- compatível. Sem isso, a conciliação vira carimbo.
create or replace function fn_trg_conciliacao_coerente()
returns trigger
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  e record;
  b record;
begin
  select * into e from extrato_item where id = new.extrato_item_id;
  select bx.*, l.natureza into b
  from baixa bx join lancamento l on l.id = bx.lancamento_id
  where bx.id = new.baixa_id;

  if e.conta_id <> b.conta_id then
    raise exception 'Linha de extrato e baixa são de contas diferentes.'
      using errcode = 'check_violation';
  end if;

  if abs(abs(e.valor) - b.valor) > 0.005 then
    raise exception 'Valor do extrato (%) não bate com o da baixa (%).',
      fn_brl(abs(e.valor)), fn_brl(b.valor)
      using errcode = 'check_violation';
  end if;

  if (b.natureza = 'pagar' and e.valor > 0) or (b.natureza = 'receber' and e.valor < 0) then
    raise exception 'Sinal do extrato contraria a natureza do lançamento.'
      using errcode = 'check_violation';
  end if;

  return new;
end;
$$;

create trigger conciliacao_coerente_trg
  before insert or update on conciliacao
  for each row execute function fn_trg_conciliacao_coerente();
