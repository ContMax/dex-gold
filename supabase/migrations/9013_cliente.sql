-- =====================================================================
-- Portal Financeiro — BPO Dex Gold
-- 9013_cliente.sql — cadastro de cliente
--
-- Faixa 9000–9999: território do cliente.
-- =====================================================================
--
-- QUEM É QUEM, agora que são cinco cadastros de gente
--
--   cliente      — compra da Dex Gold, ouro ou serviço. PF na maioria, às vezes PJ.
--   fornecedor   — empresa que vende insumo em quantidade (9011).
--   pessoa       — quem vende ouro no balcão. CPF obrigatório, e é dela a regra
--                  do teto de isenção mensal (0001_base.sql:176).
--   contraparte  — a refinaria, que compra a leva (0002_operacao.sql:261).
--   entidade     — as empresas do próprio BPO, e a PF do sócio.
--
-- A mesma pessoa pode ser cliente e vender ouro. São cadastros separados de
-- propósito: `pessoa` tem CPF `not null` e carrega regra fiscal própria, e
-- cliente PJ não caberia ali.
--
-- Espelha `fornecedor` com duas diferenças que vêm do uso: `tipo_pessoa` nasce
-- 'pf', e `email_nfe` importa mais aqui — é para onde vai a nota quando a Dex
-- Gold vende.
-- =====================================================================

-- Sequência própria: o código do cliente não compartilha numeração com o do
-- fornecedor, senão os dois pulam número um por causa do outro.
create sequence if not exists cliente_codigo_seq;

create table cliente (
  id            uuid primary key default gen_random_uuid(),

  codigo        text        not null unique,
  tipo_pessoa   tipo_pessoa not null default 'pf',
  documento     text,                       -- CPF (11) ou CNPJ (14), só dígitos
  nome          text        not null,
  nome_fantasia text,
  nome_busca    text generated always as (lower(immutable_unaccent(nome))) stored,

  inscricao_estadual text,
  contribuinte       text,                  -- indIEDest: 1 · 2 · 9
  rg                 text,                  -- só PF
  data_nascimento    date,                  -- só PF

  cep           text,
  logradouro    text,
  numero        text,
  complemento   text,
  bairro        text,
  cidade        text,
  uf            char(2),

  email         text,
  email_nfe     text,                       -- para onde a Dex Gold manda a NF-e
  celular       text,
  fone          text,

  ativo         boolean     not null default true,
  observacao    text,
  created_at    timestamptz not null default now(),
  updated_at    timestamptz not null default now(),

  constraint cliente_documento_formato check (
    documento is null
    or (tipo_pessoa = 'pf' and documento ~ '^[0-9]{11}$')
    or (tipo_pessoa = 'pj' and documento ~ '^[0-9]{14}$')
  ),
  constraint cliente_uf_formato check (uf is null or uf ~ '^[A-Z]{2}$'),
  constraint cliente_contribuinte_valido check (
    contribuinte is null or contribuinte in ('1', '2', '9')
  ),
  constraint cliente_rg_so_pf         check (rg is null or tipo_pessoa = 'pf'),
  constraint cliente_nascimento_so_pf check (data_nascimento is null or tipo_pessoa = 'pf')
);

create unique index cliente_documento_uk on cliente (documento)
  where documento is not null;

create index cliente_nome_busca_idx on cliente using gin (nome_busca gin_trgm_ops);
create index cliente_ativo_idx      on cliente (ativo) where ativo;

create trigger cliente_touch before update on cliente
  for each row execute function fn_touch_updated_at();

create or replace function fn_trg_cliente_codigo()
returns trigger
language plpgsql
as $$
begin
  if new.codigo is null or btrim(new.codigo) = '' then
    new.codigo := lpad(nextval('cliente_codigo_seq')::text, 5, '0');
  end if;
  return new;
end;
$$;

create trigger cliente_codigo_trg before insert on cliente
  for each row execute function fn_trg_cliente_codigo();

comment on table cliente is
  'Quem compra da Dex Gold — ouro ou serviço. Não confundir com `pessoa`, que é '
  'quem VENDE ouro no balcão, nem com `contraparte`, que é a refinaria.';
comment on column cliente.codigo is
  'Sequencial preenchido pelo trigger quando vem nulo. Editável para migrar '
  'código de sistema antigo.';
comment on column cliente.email_nfe is
  'Para onde vai a NF-e emitida contra este cliente.';

-- ---------------------------------------------------------------- contatos
create table cliente_contato (
  id          uuid primary key default gen_random_uuid(),
  cliente_id  uuid        not null references cliente (id) on delete cascade,
  tipo        text,
  nome        text        not null,
  email       text,
  telefone    text,
  observacao  text,
  created_at  timestamptz not null default now()
);

create index cliente_contato_idx on cliente_contato (cliente_id);

-- ---------------------------------------------------------------- lançamento
-- Âncora do PDV, pelo mesmo motivo do `fornecedor_id`: alterar `lancamento` uma
-- vez é melhor que duas. Nasce sem uso.
alter table lancamento
  add column if not exists cliente_id uuid references cliente (id);

create index if not exists lancamento_cliente_idx on lancamento (cliente_id)
  where cliente_id is not null;

-- ---------------------------------------------------------------- RLS
-- ⚠ Sem policy a tabela nasce invisível: RLS ligada e nenhuma policy nega tudo,
-- e o sintoma é lista vazia sem erro nenhum.
alter table cliente         enable row level security;
alter table cliente_contato enable row level security;

create policy cliente_sel on cliente
  for select to authenticated using (pode_operar());
create policy cliente_ins on cliente
  for insert to authenticated with check (is_admin());
create policy cliente_upd on cliente
  for update to authenticated using (is_admin()) with check (is_admin());
create policy cliente_del on cliente
  for delete to authenticated using (is_admin());

create policy cliente_contato_sel on cliente_contato
  for select to authenticated using (pode_operar());
create policy cliente_contato_ins on cliente_contato
  for insert to authenticated with check (is_admin());
create policy cliente_contato_upd on cliente_contato
  for update to authenticated using (is_admin()) with check (is_admin());
create policy cliente_contato_del on cliente_contato
  for delete to authenticated using (is_admin());
