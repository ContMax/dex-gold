-- =====================================================================
-- Portal Financeiro — BPO Dex Gold
-- 9016_venda_balcao.sql — a loja vendendo: peça, item, serviço
--
-- Faixa 9000–9999: território do cliente.
-- =====================================================================
--
-- DUAS VENDAS, DUAS TABELAS
--
--   venda         — a leva vendida à refinaria (0002_operacao.sql:255).
--                   Contraparte obrigatória, título 1.1, alimenta a margem da leva.
--   venda_balcao  — a loja vendendo qualquer coisa a um cliente. Itens livres,
--                   cliente opcional (consumidor final), título 1.2.
--
-- Juntar as duas faria `contraparte_id` virar opcional e a margem da leva
-- passar a somar venda de balcão. São fatos diferentes.
--
-- O título nasce da confirmação, como na compra (0007:351): à vista já nasce
-- baixado na conta; a prazo fica aberto com o vencimento informado. O valor
-- do título é Σ itens − desconto, calculado no banco — o front só mostra.
-- =====================================================================

-- ---------------------------------------------------------------- categoria
insert into categoria (codigo, nome, natureza, operacional) values
  ('1.2', 'Venda de mercadorias e serviços', 'receber', true)
on conflict (codigo) do nothing;

update categoria c set pai_id = p.id
from categoria p
where c.codigo = '1.2' and p.codigo = '1' and c.pai_id is null;

-- ---------------------------------------------------------------- venda
create table venda_balcao (
  id                uuid primary key default gen_random_uuid(),
  numero            integer generated always as identity unique,

  entidade_id       uuid          not null references entidade (id),
  cliente_id        uuid          references cliente (id),   -- nulo = consumidor final
  data              date          not null default current_date,
  competencia       date generated always as (date_trunc('month', data::timestamp)::date) stored,

  forma_recebimento text          not null default 'pix',
  a_prazo           boolean       not null default false,
  vencimento        date,                                    -- só a prazo
  conta_id          uuid          references conta (id),     -- onde entra o dinheiro à vista
  desconto          numeric(14,2) not null default 0 check (desconto >= 0),

  nf_saida          text,
  nf_saida_chave    text,
  observacao        text,

  situacao          text          not null default 'rascunho',
  cancelada_motivo  text,

  criado_por        uuid          references usuario (id),
  created_at        timestamptz   not null default now(),
  updated_at        timestamptz   not null default now(),

  constraint venda_balcao_forma_valida check (
    forma_recebimento in ('pix', 'ted', 'dinheiro', 'cartao_debito', 'cartao_credito', 'boleto', 'outro')
  ),
  constraint venda_balcao_situacao_valida check (
    situacao in ('rascunho', 'confirmada', 'cancelada')
  ),
  constraint venda_balcao_prazo_coerente check (
    (a_prazo and vencimento is not null and vencimento >= data)
    or (not a_prazo and vencimento is null)
  ),
  constraint venda_balcao_cancelada_exige_motivo check (
    situacao <> 'cancelada' or nullif(btrim(cancelada_motivo), '') is not null
  ),
  constraint venda_balcao_nf_formato check (nf_saida is null or nf_saida ~ '^[0-9]+$'),
  constraint venda_balcao_nf_chave_formato check (nf_saida_chave is null or nf_saida_chave ~ '^[0-9]{44}$')
);

create index venda_balcao_entidade_data_idx on venda_balcao (entidade_id, data desc);
create index venda_balcao_cliente_idx       on venda_balcao (cliente_id) where cliente_id is not null;

create trigger venda_balcao_touch before update on venda_balcao
  for each row execute function fn_touch_updated_at();

comment on table venda_balcao is
  'A loja vendendo a um cliente — peça, item, serviço. Não confundir com `venda`, '
  'que é a leva vendida à refinaria.';

-- ---------------------------------------------------------------- itens
create table venda_balcao_item (
  id              uuid primary key default gen_random_uuid(),
  venda_balcao_id uuid          not null references venda_balcao (id) on delete cascade,
  descricao       text          not null check (btrim(descricao) <> ''),
  quantidade      numeric(12,3) not null check (quantidade > 0),
  valor_unitario  numeric(14,2) not null check (valor_unitario > 0),
  valor_total     numeric(14,2) generated always as (round(quantidade * valor_unitario, 2)) stored,
  created_at      timestamptz   not null default now()
);

create index venda_balcao_item_venda_idx on venda_balcao_item (venda_balcao_id);

-- ---------------------------------------------------------------- lançamento
alter table lancamento
  add column if not exists venda_balcao_id uuid references venda_balcao (id);

create index if not exists lancamento_venda_balcao_idx on lancamento (venda_balcao_id)
  where venda_balcao_id is not null;

-- ---------------------------------------------------------------------
-- Regras de edição
-- ---------------------------------------------------------------------
-- Depois de confirmada, o que mexe no valor ou no recebimento fica travado:
-- o título já nasceu com aqueles números. NF e observação continuam editáveis,
-- porque a nota costuma sair depois da venda.

create or replace function fn_trg_venda_balcao_edicao()
returns trigger
language plpgsql
set search_path = public, pg_temp
as $$
begin
  if new.conta_id is not null and not exists (
    select 1 from conta where id = new.conta_id and entidade_id = new.entidade_id
  ) then
    raise exception 'A conta escolhida não é da mesma empresa da venda.'
      using errcode = 'check_violation';
  end if;

  if tg_op = 'UPDATE' then
    if old.situacao = 'cancelada' then
      raise exception 'Venda nº % está cancelada e não pode mais ser alterada.', old.numero
        using errcode = 'check_violation';
    end if;

    if old.situacao = 'confirmada' and new.situacao = 'rascunho' then
      raise exception 'Venda nº % já foi confirmada; para desfazer, cancele.', old.numero
        using errcode = 'check_violation';
    end if;

    if old.situacao = 'confirmada' and (
         new.entidade_id is distinct from old.entidade_id
      or new.cliente_id  is distinct from old.cliente_id
      or new.data        is distinct from old.data
      or new.a_prazo     is distinct from old.a_prazo
      or new.vencimento  is distinct from old.vencimento
      or new.conta_id    is distinct from old.conta_id
      or new.desconto    is distinct from old.desconto
      or new.forma_recebimento is distinct from old.forma_recebimento
    ) then
      raise exception 'Venda nº % já foi confirmada: só NF e observação podem mudar. Para corrigir valores, cancele e lance de novo.', old.numero
        using errcode = 'check_violation';
    end if;
  end if;

  return new;
end;
$$;

create trigger venda_balcao_edicao_trg
  before insert or update on venda_balcao
  for each row execute function fn_trg_venda_balcao_edicao();

-- Item só muda enquanto a venda é rascunho. Na exclusão em cascata a venda já
-- não existe mais, e aí não há o que proteger.
create or replace function fn_trg_venda_balcao_item_trava()
returns trigger
language plpgsql
set search_path = public, pg_temp
as $$
declare
  v_situacao text;
  v_numero   integer;
begin
  select situacao, numero into v_situacao, v_numero
  from venda_balcao
  where id = coalesce(new.venda_balcao_id, old.venda_balcao_id);

  if found and v_situacao <> 'rascunho' then
    raise exception 'Venda nº % não está mais em rascunho: os itens não podem mudar.', v_numero
      using errcode = 'check_violation';
  end if;

  if tg_op = 'DELETE' then
    return old;
  end if;
  return new;
end;
$$;

create trigger venda_balcao_item_trava_trg
  before insert or update or delete on venda_balcao_item
  for each row execute function fn_trg_venda_balcao_item_trava();

-- ---------------------------------------------------------------------
-- Título a receber — nasce na confirmação, morre no cancelamento
-- ---------------------------------------------------------------------

create or replace function fn_trg_venda_balcao_lancamento()
returns trigger
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_cat    uuid;
  v_lan    uuid;
  v_conta  uuid;
  v_itens  integer;
  v_bruto  numeric;
  v_total  numeric;
  v_obs    text := 'Recebimento à vista da venda nº ' || new.numero;
begin
  -- ------------------------------------------------------- confirmação
  if new.situacao = 'confirmada' then
    -- Idempotente: reconfirmar não duplica o título.
    if exists (select 1 from lancamento where venda_balcao_id = new.id and not cancelado) then
      return null;
    end if;

    select count(*), coalesce(sum(valor_total), 0) into v_itens, v_bruto
    from venda_balcao_item where venda_balcao_id = new.id;

    if v_itens = 0 then
      raise exception 'Venda nº % não tem itens.', new.numero
        using errcode = 'check_violation';
    end if;

    v_total := round(v_bruto - new.desconto, 2);
    if v_total <= 0 then
      raise exception 'Desconto de % zera a venda nº % (itens somam %).',
        fn_brl(new.desconto), new.numero, fn_brl(v_bruto)
        using errcode = 'check_violation';
    end if;

    select id into v_cat from categoria where codigo = '1.2';

    insert into lancamento (
      entidade_id, natureza, categoria_id, descricao, documento,
      emissao, vencimento, competencia, valor,
      venda_balcao_id, cliente_id, automatico, criado_por
    )
    values (
      new.entidade_id, 'receber', v_cat,
      'Venda nº ' || new.numero || coalesce(' — NF ' || new.nf_saida, ''),
      new.nf_saida,
      new.data, coalesce(new.vencimento, new.data), new.competencia, v_total,
      new.id, new.cliente_id, true, new.criado_por
    )
    returning id into v_lan;

    -- À vista: o dinheiro já entrou. Sem conta escolhida, vai para a primeira
    -- conta ativa da empresa, como a compra faz; sem nenhuma, o título fica
    -- aberto para a operadora baixar.
    if not new.a_prazo then
      v_conta := new.conta_id;
      if v_conta is null then
        select id into v_conta
        from conta where entidade_id = new.entidade_id and ativa
        order by created_at limit 1;
      end if;

      if v_conta is not null then
        insert into baixa (lancamento_id, conta_id, data, valor, observacao, criado_por)
        values (v_lan, v_conta, new.data, v_total, v_obs, new.criado_por);
      end if;
    end if;

    return null;
  end if;

  -- ------------------------------------------------------- cancelamento
  if new.situacao = 'cancelada' and old.situacao = 'confirmada' then
    select id into v_lan
    from lancamento where venda_balcao_id = new.id and not cancelado;

    if v_lan is null then
      return null;
    end if;

    if exists (
      select 1 from baixa b join conciliacao c on c.baixa_id = b.id
      where b.lancamento_id = v_lan
    ) then
      raise exception 'O recebimento da venda nº % já foi conciliado com o extrato. Desfaça a conciliação antes de cancelar.', new.numero
        using errcode = 'check_violation';
    end if;

    -- Baixa lançada à mão é dinheiro que alguém registrou como recebido:
    -- cancelar a venda por cima esconderia isso. A automática sai junto.
    if exists (
      select 1 from baixa b
      where b.lancamento_id = v_lan and b.observacao is distinct from v_obs
    ) then
      raise exception 'A venda nº % já tem recebimento lançado em Pagar / Receber. Estorne a baixa antes de cancelar.', new.numero
        using errcode = 'check_violation';
    end if;

    delete from baixa where lancamento_id = v_lan;

    update lancamento
       set cancelado = true,
           cancelado_motivo = 'Venda nº ' || new.numero || ' cancelada: ' || new.cancelada_motivo
     where id = v_lan;
  end if;

  return null;
end;
$$;

create trigger venda_balcao_lancamento_trg
  after insert or update of situacao on venda_balcao
  for each row
  when (new.situacao in ('confirmada', 'cancelada'))
  execute function fn_trg_venda_balcao_lancamento();

-- ---------------------------------------------------------------------
-- View da tela
-- ---------------------------------------------------------------------
-- Total e situação do título vêm daqui, nunca do front.

create or replace view vw_venda_balcao
with (security_invoker = true) as
select
  v.id,
  v.numero,
  v.entidade_id,
  v.cliente_id,
  c.nome                                   as cliente_nome,
  c.documento                              as cliente_documento,
  v.data,
  v.competencia,
  v.forma_recebimento,
  v.a_prazo,
  v.vencimento,
  v.conta_id,
  v.nf_saida,
  v.nf_saida_chave,
  v.observacao,
  v.situacao,
  v.cancelada_motivo,
  v.created_at,

  coalesce(it.qtd_itens, 0)                as qtd_itens,
  it.resumo_itens,
  coalesce(it.bruto, 0)                    as total_bruto,
  v.desconto,
  round(coalesce(it.bruto, 0) - v.desconto, 2) as total,

  tl.id                                    as lancamento_id,
  tl.situacao                              as titulo_situacao,
  tl.saldo                                 as titulo_saldo
from venda_balcao v
left join cliente c on c.id = v.cliente_id
left join lateral (
  select
    count(*)                                              as qtd_itens,
    sum(i.valor_total)                                    as bruto,
    string_agg(i.descricao, ', ' order by i.created_at)   as resumo_itens
  from venda_balcao_item i where i.venda_balcao_id = v.id
) it on true
left join lateral (
  select vl.id, vl.situacao, vl.saldo
  from lancamento l
  join vw_lancamento vl on vl.id = l.id
  where l.venda_balcao_id = v.id
  order by l.cancelado, l.created_at desc
  limit 1
) tl on true;

-- ---------------------------------------------------------------- RLS
-- ENABLE, nunca FORCE. Mesmo desenho da compra (0005_rls.sql:80): opera quem
-- opera; apagar é da supervisão — no dia a dia, cancela-se com motivo.
alter table venda_balcao      enable row level security;
alter table venda_balcao_item enable row level security;

create policy venda_balcao_sel on venda_balcao
  for select to authenticated using (pode_operar());
create policy venda_balcao_ins on venda_balcao
  for insert to authenticated with check (pode_operar());
create policy venda_balcao_upd on venda_balcao
  for update to authenticated using (pode_operar()) with check (pode_operar());
create policy venda_balcao_del on venda_balcao
  for delete to authenticated using (pode_supervisionar());

create policy venda_balcao_item_sel on venda_balcao_item
  for select to authenticated using (pode_operar());
create policy venda_balcao_item_ins on venda_balcao_item
  for insert to authenticated with check (pode_operar());
create policy venda_balcao_item_upd on venda_balcao_item
  for update to authenticated using (pode_operar()) with check (pode_operar());
create policy venda_balcao_item_del on venda_balcao_item
  for delete to authenticated using (pode_supervisionar());
