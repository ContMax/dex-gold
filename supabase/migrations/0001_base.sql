-- =====================================================================
-- Portal Financeiro — BPO Dex Gold
-- 0001_base.sql — extensões, enums, entidades, usuários, parâmetros,
--                tabelas de referência e funções auxiliares
-- =====================================================================
-- Projeto Supabase dedicado. Não compartilha base com o Portal Contmax.
-- Ordem de aplicação: 001 → 002 → 003 → 004 → 005 → 006
-- =====================================================================

create extension if not exists "pgcrypto";
create extension if not exists "unaccent";
create extension if not exists "pg_trgm";   -- busca de pessoa por nome aproximado

-- unaccent() é STABLE (depende do dicionário carregado) e por isso não pode
-- ser usada em coluna gerada. A forma de dois argumentos é IMMUTABLE — este
-- wrapper é o que permite indexar nome sem acento.
create or replace function immutable_unaccent(text)
returns text
language sql
immutable
strict
parallel safe
set search_path = public, pg_temp
as $$ select public.unaccent('public.unaccent'::regdictionary, $1) $$;

-- ---------------------------------------------------------------------
-- Enums
-- ---------------------------------------------------------------------

create type tipo_entidade   as enum ('pf', 'pj');
create type papel_usuario   as enum ('admin', 'supervisor', 'operador');
create type metal           as enum ('ouro', 'prata', 'platina');
create type forma_pagamento as enum ('pix', 'ted', 'dinheiro', 'pix_dinheiro', 'ted_dinheiro');
create type situacao_atendimento as enum ('recebido', 'em_lancamento', 'lancado', 'descartado');
create type situacao_compra as enum ('rascunho', 'confirmada', 'cancelada');
create type situacao_leva   as enum ('aberta', 'enviada', 'apurada', 'liquidada');
create type severidade      as enum ('aviso', 'bloqueio');
create type tipo_documento  as enum (
  'danfe_entrada', 'identidade', 'comprovante_pagamento',
  'foto_balanca', 'ficha_cadastral', 'outro'
);
create type natureza_lancamento as enum ('pagar', 'receber');

-- ---------------------------------------------------------------------
-- updated_at automático
-- ---------------------------------------------------------------------

create or replace function fn_touch_updated_at()
returns trigger
language plpgsql
as $$
begin
  new.updated_at := now();
  return new;
end;
$$;

-- ---------------------------------------------------------------------
-- Formatação brasileira
-- ---------------------------------------------------------------------
-- to_char() usa os separadores da lc_numeric do banco — em C e en_US o
-- grupo é vírgula e o decimal é ponto. As mensagens de alerta vão para a
-- tela da operadora, então o translate inverte os dois de uma vez.

create or replace function fn_brl(v numeric)
returns text
language sql
immutable
as $$
  select 'R$ ' || translate(to_char(round(v, 2), 'FM999G999G999G990D00'), '.,', ',.');
$$;

create or replace function fn_pct(v numeric, casas integer default 2)
returns text
language sql
immutable
as $$
  select translate(
           to_char(round(v * 100, casas),
                   case when casas = 0 then 'FM990' else 'FM990D' || repeat('0', casas) end),
           '.,', ',.') || '%';
$$;

comment on function fn_brl is 'R$ 1.234.567,89 — formato brasileiro, independente da locale do banco.';

-- ---------------------------------------------------------------------
-- Entidades do BPO — a PF do sócio e as duas empresas
-- ---------------------------------------------------------------------

create table entidade (
  id            uuid primary key default gen_random_uuid(),
  tipo          tipo_entidade not null,
  nome          text          not null,
  documento     text,                       -- CPF (11) ou CNPJ (14), só dígitos
  regime        text,                       -- 'simples' | 'presumido' | 'real' | null p/ PF
  ativa         boolean       not null default true,
  observacao    text,
  created_at    timestamptz   not null default now(),
  updated_at    timestamptz   not null default now(),

  constraint entidade_documento_formato check (
    documento is null
    or (tipo = 'pf' and documento ~ '^[0-9]{11}$')
    or (tipo = 'pj' and documento ~ '^[0-9]{14}$')
  )
);

create unique index entidade_documento_uk on entidade (documento) where documento is not null;

create trigger entidade_touch before update on entidade
  for each row execute function fn_touch_updated_at();

comment on table entidade is
  'PF do sócio e as PJs sob BPO. Todo lançamento aponta para exatamente uma entidade — '
  'é o que impede PF e PJ de virarem um caixa só.';

-- ---------------------------------------------------------------------
-- Usuários do sistema (ferramenta interna: operadora, supervisão, admin)
-- ---------------------------------------------------------------------

create table usuario (
  id          uuid primary key references auth.users (id) on delete cascade,
  nome        text          not null,
  papel       papel_usuario not null default 'operador',
  ativo       boolean       not null default true,
  created_at  timestamptz   not null default now(),
  updated_at  timestamptz   not null default now()
);

create trigger usuario_touch before update on usuario
  for each row execute function fn_touch_updated_at();

-- Funções de autorização. SECURITY DEFINER com search_path fixo:
-- sem isso, um usuário pode plantar um schema no search_path e sequestrar a função.

create or replace function fn_papel_atual()
returns papel_usuario
language sql
stable
security definer
set search_path = public, pg_temp
as $$
  select u.papel from usuario u where u.id = auth.uid() and u.ativo;
$$;

create or replace function is_admin()
returns boolean
language sql
stable
security definer
set search_path = public, pg_temp
as $$
  select coalesce(fn_papel_atual() = 'admin', false);
$$;

create or replace function pode_supervisionar()
returns boolean
language sql
stable
security definer
set search_path = public, pg_temp
as $$
  select coalesce(fn_papel_atual() in ('admin', 'supervisor'), false);
$$;

create or replace function pode_operar()
returns boolean
language sql
stable
security definer
set search_path = public, pg_temp
as $$
  select coalesce(fn_papel_atual() in ('admin', 'supervisor', 'operador'), false);
$$;

-- ---------------------------------------------------------------------
-- Parâmetros com vigência
-- ---------------------------------------------------------------------
-- O teto de R$ 35.000 é a isenção de ganho de capital na alienação de bens
-- de pequeno valor — benefício do VENDEDOR pessoa física, apurado por
-- MÊS-CALENDÁRIO sobre o conjunto de bens de mesma natureza.
-- Não é obrigação de quem compra. Por isso mora aqui, como parâmetro
-- configurável com vigência, e não hard-coded numa constraint.

create table parametro (
  id            uuid primary key default gen_random_uuid(),
  chave         text        not null,
  valor         numeric(18,6) not null,
  vigencia_ini  date        not null,
  vigencia_fim  date,
  observacao    text,
  created_at    timestamptz not null default now(),

  constraint parametro_vigencia_ok check (vigencia_fim is null or vigencia_fim >= vigencia_ini)
);

create unique index parametro_chave_vigencia_uk
  on parametro (chave, vigencia_ini);

create or replace function fn_parametro(p_chave text, p_data date default current_date)
returns numeric
language sql
stable
security definer
set search_path = public, pg_temp
as $$
  select p.valor
  from parametro p
  where p.chave = p_chave
    and p.vigencia_ini <= p_data
    and (p.vigencia_fim is null or p.vigencia_fim >= p_data)
  order by p.vigencia_ini desc
  limit 1;
$$;

-- ---------------------------------------------------------------------
-- Teores — tabela de referência
-- ---------------------------------------------------------------------
-- `aproximado` marca as faixas que a operação lança agrupadas ("10/12k",
-- "20/21k"). A pureza usada é a média da faixa, e é por isso que o teor
-- apurado pela refinaria pode divergir legitimamente do declarado.

create table teor (
  id          smallint primary key,
  metal       metal        not null,
  rotulo      text         not null unique,
  pureza      numeric(6,5) not null,
  aproximado  boolean      not null default false,
  ordem       smallint     not null,

  constraint teor_pureza_ok check (pureza > 0 and pureza <= 1)
);

comment on column teor.pureza is
  'Fração de metal fino. Ouro 18k = 0,75. Multiplica o peso bruto para chegar ao peso fino declarado.';

-- ---------------------------------------------------------------------
-- Cotação do metal — base para as bandas de preço
-- ---------------------------------------------------------------------

create table cotacao (
  id             uuid primary key default gen_random_uuid(),
  metal          metal         not null,
  data           date          not null,
  valor_grama_fina numeric(12,2) not null check (valor_grama_fina > 0),
  fonte          text,
  created_at     timestamptz   not null default now(),

  unique (metal, data)
);

create or replace function fn_cotacao(p_metal metal, p_data date)
returns numeric
language sql
stable
security definer
set search_path = public, pg_temp
as $$
  select c.valor_grama_fina
  from cotacao c
  where c.metal = p_metal and c.data <= p_data
  order by c.data desc
  limit 1;
$$;

comment on function fn_cotacao is
  'Última cotação conhecida até a data. Usa a anterior quando não há cotação do dia '
  '(fim de semana, feriado), em vez de devolver nulo e derrubar a validação.';
