-- =====================================================================
-- Portal Financeiro — BPO Dex Gold
-- 9011_fornecedor.sql — cadastro de fornecedor
--
-- Faixa 9000–9999: território do cliente.
-- =====================================================================
--
-- POR QUE UMA TABELA NOVA, E NÃO `contraparte`
--
-- `contraparte` parece o lugar óbvio, mas não é: o comentário que abre a tabela
-- (0002_operacao.sql:256-259) e o trigger de venda (0007:440) deixam claro que
-- ela é a REFINARIA QUE COMPRA o ouro — `venda.contraparte_id` é `not null` e o
-- título que ela gera é a RECEBER. Pôr fornecedor ali misturaria os dois lados
-- do caixa numa tabela só.
--
-- Também não é `pessoa`: aquela é o vendedor PF de ouro no balcão, chaveada por
-- CPF, com a regra do teto de isenção mensal amarrada nela.
--
-- `fornecedor` é global, sem `entidade_id` — o mesmo fornecedor emite nota
-- contra mais de uma entidade do grupo, e é a escolha que `pessoa` e
-- `contraparte` já fizeram.
--
-- O QUE VEM DA NF-e
--
-- `contribuinte` é o `indIEDest` da SEFAZ, com os mesmos três códigos, para o
-- dia em que a importação de XML precisar dele sem tradução.
-- =====================================================================

create type tipo_pessoa as enum ('pf', 'pj');

comment on type tipo_pessoa is
  'Pessoa física ou jurídica. Separado de `tipo_entidade` de propósito: aquele '
  'classifica as entidades do próprio BPO, este classifica terceiros.';

-- Código sequencial. Fica no banco, e não no formulário, para não haver corrida
-- quando duas pessoas cadastram ao mesmo tempo.
create sequence if not exists fornecedor_codigo_seq;

create table fornecedor (
  id            uuid primary key default gen_random_uuid(),

  -- Identificação
  codigo        text        not null unique,
  tipo_pessoa   tipo_pessoa not null,
  documento     text,                       -- CPF (11) ou CNPJ (14), só dígitos
  nome          text        not null,       -- razão social, para PJ
  nome_fantasia text,
  nome_busca    text generated always as (lower(immutable_unaccent(nome))) stored,

  -- Fiscal
  inscricao_estadual text,
  contribuinte       text,                  -- indIEDest: 1 · 2 · 9
  rg                 text,                  -- só PF
  data_nascimento    date,                  -- só PF

  -- Endereço, no mesmo formato de `pessoa`
  cep           text,
  logradouro    text,
  numero        text,
  complemento   text,
  bairro        text,
  cidade        text,
  uf            char(2),

  -- Contato principal. Os adicionais ficam em `fornecedor_contato`.
  email         text,
  email_nfe     text,                       -- para onde o fornecedor manda a NF-e
  celular       text,
  fone          text,

  -- Controle
  ativo         boolean     not null default true,
  observacao    text,
  created_at    timestamptz not null default now(),
  updated_at    timestamptz not null default now(),

  constraint fornecedor_documento_formato check (
    documento is null
    or (tipo_pessoa = 'pf' and documento ~ '^[0-9]{11}$')
    or (tipo_pessoa = 'pj' and documento ~ '^[0-9]{14}$')
  ),
  constraint fornecedor_uf_formato check (uf is null or uf ~ '^[A-Z]{2}$'),
  constraint fornecedor_contribuinte_valido check (
    contribuinte is null or contribuinte in ('1', '2', '9')
  ),
  -- Empresa não tem RG nem data de nascimento.
  constraint fornecedor_rg_so_pf         check (rg is null or tipo_pessoa = 'pf'),
  constraint fornecedor_nascimento_so_pf check (data_nascimento is null or tipo_pessoa = 'pf')
);

-- Parcial como o de `entidade`: vários nulos são permitidos, CNPJ repetido não.
create unique index fornecedor_documento_uk on fornecedor (documento)
  where documento is not null;

-- Busca por nome sem acento e sem caixa, igual a pessoa_nome_busca_idx.
create index fornecedor_nome_busca_idx on fornecedor using gin (nome_busca gin_trgm_ops);
create index fornecedor_ativo_idx      on fornecedor (ativo) where ativo;

create trigger fornecedor_touch before update on fornecedor
  for each row execute function fn_touch_updated_at();

-- Preenche o código quando vem nulo; digitar um valor sobrescreve, para migrar
-- códigos de um sistema antigo.
create or replace function fn_trg_fornecedor_codigo()
returns trigger
language plpgsql
as $$
begin
  if new.codigo is null or btrim(new.codigo) = '' then
    new.codigo := lpad(nextval('fornecedor_codigo_seq')::text, 5, '0');
  end if;
  return new;
end;
$$;

create trigger fornecedor_codigo_trg before insert on fornecedor
  for each row execute function fn_trg_fornecedor_codigo();

comment on table fornecedor is
  'Quem o BPO paga: fornecedor de insumo e de serviço. Não confundir com '
  '`contraparte` (a refinaria, que compra) nem com `pessoa` (quem vende ouro).';
comment on column fornecedor.codigo is
  'Sequencial preenchido pelo trigger quando vem nulo. Editável para migrar '
  'código de sistema antigo.';
comment on column fornecedor.contribuinte is
  'indIEDest da NF-e: 1 contribuinte de ICMS, 2 isento, 9 não contribuinte.';
comment on column fornecedor.nome is 'Razão social quando PJ.';

-- ---------------------------------------------------------------- contatos
create table fornecedor_contato (
  id            uuid primary key default gen_random_uuid(),
  fornecedor_id uuid        not null references fornecedor (id) on delete cascade,
  tipo          text,                       -- 'comercial', 'financeiro', 'fiscal'…
  nome          text        not null,
  email         text,
  telefone      text,
  observacao    text,
  created_at    timestamptz not null default now()
);

create index fornecedor_contato_idx on fornecedor_contato (fornecedor_id);

comment on table fornecedor_contato is
  'Contatos adicionais. O principal fica na própria linha do fornecedor, que é '
  'o que a maioria dos casos usa.';

-- ---------------------------------------------------------------- lançamento
-- O gancho para amarrar um título a pagar ao fornecedor. Nasce sem uso: é a
-- âncora da importação de XML de NF-e.
-- `vw_lancamento` NÃO muda — sem consumidor, não se mexe em view da base.
alter table lancamento
  add column if not exists fornecedor_id uuid references fornecedor (id);

create index if not exists lancamento_fornecedor_idx on lancamento (fornecedor_id)
  where fornecedor_id is not null;

-- ---------------------------------------------------------------- RLS
-- ⚠ Sem policy a tabela nasce invisível: RLS ligada e nenhuma policy nega tudo,
-- e o sintoma é lista vazia sem erro nenhum.
--
-- Mesmo padrão dos cadastros estruturais (0005_rls.sql:139-149): todo mundo que
-- opera lê, só admin escreve.
alter table fornecedor          enable row level security;
alter table fornecedor_contato  enable row level security;

create policy fornecedor_sel on fornecedor
  for select to authenticated using (pode_operar());
create policy fornecedor_ins on fornecedor
  for insert to authenticated with check (is_admin());
create policy fornecedor_upd on fornecedor
  for update to authenticated using (is_admin()) with check (is_admin());
create policy fornecedor_del on fornecedor
  for delete to authenticated using (is_admin());

create policy fornecedor_contato_sel on fornecedor_contato
  for select to authenticated using (pode_operar());
create policy fornecedor_contato_ins on fornecedor_contato
  for insert to authenticated with check (is_admin());
create policy fornecedor_contato_upd on fornecedor_contato
  for update to authenticated using (is_admin()) with check (is_admin());
create policy fornecedor_contato_del on fornecedor_contato
  for delete to authenticated using (is_admin());
