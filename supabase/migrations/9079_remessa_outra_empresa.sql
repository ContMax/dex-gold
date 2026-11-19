-- =====================================================================
-- Portal Financeiro — BPO Dex Gold
-- 9079_remessa_outra_empresa.sql — remessa para "Outra empresa" (nome digitado)
--
-- Faixa 9000–9999: território do cliente.
-- =====================================================================
--
-- Pedido do usuário (19/11/2026). Em Organizar remessa, além das empresas
-- marcadas "Compra nosso ouro" (Cadastros → Clientes), tem que haver
-- "Outra empresa", como no "Vendido para" da compra (9077): o nome fica só
-- na remessa e na compra, sem virar cadastro.
--
-- 1. remessa.comprador_nome; comprador_id deixa de ser obrigatório; um dos
--    dois sempre (check).
-- 2. Numeração por comprador continua: a chave é o cliente ou o nome
--    (sem diferença de maiúscula/espaço).
-- 3. fn_registrar_remessa ganha p_comprador_nome (com default: a chamada de
--    quatro argumentos da tela atual continua valendo).
-- 4. fn_remessas e fn_remessa_pendencias mostram o nome digitado.
-- =====================================================================

-- ---------------------------------------------------------------------
-- 1–2. Comprador digitado e numeração
-- ---------------------------------------------------------------------
alter table remessa add column if not exists comprador_nome text;
alter table remessa alter column comprador_id drop not null;

alter table remessa drop constraint if exists remessa_comprador_um_so;
alter table remessa add constraint remessa_comprador_um_so
  check ((comprador_id is null) <> (nullif(btrim(comprador_nome), '') is null));

comment on column remessa.comprador_nome is
  'Comprador digitado ("Outra empresa"), sem cadastro (9079). Com ele, comprador_id fica nulo.';

-- Chave do comprador para numerar: o cliente ou o nome normalizado.
create or replace function fn_remessa_chave_comprador(p_id uuid, p_nome text)
returns text
language sql
immutable
set search_path = public, pg_temp
as $$
  select coalesce(p_id::text, 'nome:' || lower(regexp_replace(btrim(p_nome), '\s+', ' ', 'g')));
$$;

revoke execute on function fn_remessa_chave_comprador(uuid, text) from public, anon;
grant execute on function fn_remessa_chave_comprador(uuid, text) to authenticated, service_role;

alter table remessa drop constraint if exists remessa_entidade_comprador_numero_key;
drop index if exists remessa_entidade_comprador_numero_uni;
create unique index remessa_entidade_comprador_numero_uni
  on remessa (entidade_id, fn_remessa_chave_comprador(comprador_id, comprador_nome), numero);

-- ---------------------------------------------------------------------
-- 3. Registrar
-- ---------------------------------------------------------------------
drop function if exists fn_registrar_remessa(uuid, uuid[], uuid, text);

create or replace function fn_registrar_remessa(
  p_entidade       uuid,
  p_compras        uuid[],
  p_comprador      uuid default null,
  p_metal          text default 'ouro',
  p_comprador_nome text default null
)
returns integer
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_id       uuid;
  v_numero   integer;
  v_fora     integer;
  v_partes   text[];
  v_nome     text;
  v_chave    text;
  v_ja       text[];
  v_sem      text[];
  v_vendida  text[];
begin
  perform fn_exigir_operador();
  if coalesce(cardinality(p_compras), 0) = 0 then
    raise exception 'Remessa sem compras.';
  end if;
  if p_metal is null or p_metal not in ('ouro', 'outros', 'tudo') then
    raise exception 'O que vai na remessa: ouro, outros ou tudo.';
  end if;
  v_partes := case p_metal when 'tudo' then array['ouro', 'outros'] else array[p_metal] end;

  p_comprador_nome := nullif(regexp_replace(btrim(p_comprador_nome), '\s+', ' ', 'g'), '');
  if p_comprador_nome is not null then
    if p_comprador is not null then
      raise exception 'Escolha uma empresa cadastrada ou digite o nome, não os dois.';
    end if;
    v_nome := p_comprador_nome;
  else
    -- Sem comprador nenhum: a Aurora, como antes da 9078.
    p_comprador := coalesce(p_comprador, (select id from cliente where documento = '52285473000186'));
    select nome into v_nome from cliente where id = p_comprador and compra_ouro and ativo;
    if v_nome is null then
      raise exception 'Comprador inválido: escolha uma empresa marcada "Compra nosso ouro" em Cadastros → Clientes, ou "Outra empresa" com o nome.';
    end if;
  end if;
  v_chave := fn_remessa_chave_comprador(p_comprador, p_comprador_nome);

  select count(*) into v_fora
  from unnest(p_compras) as x(id)
  where not exists (select 1 from compra c where c.id = x.id and c.entidade_id = p_entidade and c.situacao = 'confirmada');
  if v_fora > 0 then
    raise exception 'Remessa com % compra(s) cancelada(s), em rascunho ou de outra empresa.', v_fora;
  end if;

  -- A compra precisa ter o que a remessa leva.
  select array_agg(format('NF %s (%s)', coalesce(c.nf_entrada, '—'), coalesce(p.nome, cl.nome, 'sem nome')) order by c.nf_entrada)
    into v_sem
  from (select distinct unnest(p_compras) as id) x
  join compra c on c.id = x.id
  left join pessoa p on p.id = c.pessoa_id
  left join cliente cl on cl.id = c.cliente_id
  where not exists (select 1 from unnest(v_partes) as pt(parte) where fn_compra_tem_parte(c.id, pt.parte));
  if v_sem is not null then
    raise exception '% não tem %.', array_to_string(v_sem, '; '),
      case p_metal when 'ouro' then 'ouro (só prata ou outros metais)'
                   when 'outros' then 'prata nem outros metais'
                   else 'peso informado' end;
  end if;

  -- Vendida a outro comprador sem remessa ("Vendido para", 9077): não vai.
  select array_agg(format('NF %s (%s) já foi vendida a %s', coalesce(c.nf_entrada, '—'), coalesce(p.nome, cl.nome, 'sem nome'),
                          coalesce(cp.nome, c.comprador_nome)) order by c.nf_entrada)
    into v_vendida
  from (select distinct unnest(p_compras) as id) x
  join compra c on c.id = x.id
  left join pessoa p on p.id = c.pessoa_id
  left join cliente cl on cl.id = c.cliente_id
  left join cliente cp on cp.id = c.comprador_id
  where c.enviado
    and fn_remessa_chave_comprador(c.comprador_id, c.comprador_nome) is distinct from v_chave
    and not exists (select 1 from remessa_compra rc where rc.compra_id = c.id);
  if v_vendida is not null then
    raise exception '%', array_to_string(v_vendida[1:5], '; ')
      || case when cardinality(v_vendida) > 5 then format(' e mais %s.', cardinality(v_vendida) - 5) else '.' end;
  end if;

  perform pg_advisory_xact_lock(hashtext('remessa:' || p_entidade::text));

  -- Recusa a compra que não tem mais nenhuma parte pedida fora de remessa. No
  -- "tudo", a parte que já foi é pulada e segue a que falta.
  select array_agg(format('NF %s (%s) já está %s', coalesce(c.nf_entrada, '—'), coalesce(p.nome, cl.nome, 'sem nome'),
                          (select string_agg(format('na remessa nº %s de %s (%s)', r.numero, coalesce(cp.nome, r.comprador_nome),
                                                    case rc.parte when 'ouro' then 'ouro' else 'prata/outros' end), ', ' order by r.numero)
                             from remessa_compra rc
                             join remessa r on r.id = rc.remessa_id
                             left join cliente cp on cp.id = r.comprador_id
                            where rc.compra_id = c.id and rc.parte = any (v_partes)))
                   order by c.nf_entrada)
    into v_ja
  from (select distinct unnest(p_compras) as id) x
  join compra c on c.id = x.id
  left join pessoa p on p.id = c.pessoa_id
  left join cliente cl on cl.id = c.cliente_id
  where exists (select 1 from remessa_compra rc where rc.compra_id = c.id and rc.parte = any (v_partes))
    and not exists (select 1 from unnest(v_partes) as pt(parte)
                    where fn_compra_tem_parte(c.id, pt.parte)
                      and not exists (select 1 from remessa_compra rc where rc.compra_id = c.id and rc.parte = pt.parte));
  if v_ja is not null then
    raise exception '%', array_to_string(v_ja[1:5], '; ')
      || case when cardinality(v_ja) > 5 then format(' e mais %s.', cardinality(v_ja) - 5) else '.' end
      || ' Cada parte de uma compra só pode estar em uma remessa.';
  end if;

  select coalesce(max(numero), 0) + 1 into v_numero
    from remessa where entidade_id = p_entidade and fn_remessa_chave_comprador(comprador_id, comprador_nome) = v_chave;
  insert into remessa (entidade_id, numero, comprador_id, comprador_nome, metal)
    values (p_entidade, v_numero, p_comprador, p_comprador_nome, p_metal) returning id into v_id;
  insert into remessa_compra (remessa_id, compra_id, parte, faltando)
    select v_id, x.id, pt.parte, fn_compra_faltando(x.id)
    from (select distinct unnest(p_compras) as id) x
    cross join unnest(v_partes) as pt(parte)
    where fn_compra_tem_parte(x.id, pt.parte)
      and not exists (select 1 from remessa_compra rc where rc.compra_id = x.id and rc.parte = pt.parte);
  update compra set enviado = true, comprador_id = p_comprador, comprador_nome = p_comprador_nome
   where id = any (p_compras) and not enviado;
  return v_numero;
end;
$$;

revoke execute on function fn_registrar_remessa(uuid, uuid[], uuid, text, text) from public, anon;
grant execute on function fn_registrar_remessa(uuid, uuid[], uuid, text, text) to authenticated, service_role;

comment on function fn_registrar_remessa(uuid, uuid[], uuid, text, text) is
  'Grava a remessa ao comprador — cliente com compra_ouro ou nome digitado (9079) — numerada por comprador, com a parte escolhida (ouro/outros/tudo), e marca as compras como vendidas a ele.';

-- ---------------------------------------------------------------------
-- 4. Leitura com o nome digitado
-- ---------------------------------------------------------------------
create or replace function fn_remessa_pendencias(
  p_entidade uuid,
  p_de       date default null,
  p_ate      date default null,
  p_compras  uuid[] default null
)
returns table (
  compra_id      uuid,
  data           date,
  pessoa_nome    text,
  nf_entrada     text,
  tem_chave      boolean,
  enviado        boolean,
  documentos     integer,
  balanca        integer,
  notas          integer,
  comprovantes   integer,
  faltando       text[],
  ultima_remessa integer,
  remessa_ouro   integer,
  remessa_outros integer,
  remessa_comprador text,
  comprador_id   uuid,
  comprador_nome text
)
language sql
stable
security definer
set search_path = public, pg_temp
as $$
  select c.id, c.data, p.nome, c.nf_entrada, c.nf_entrada_chave is not null, c.enviado,
         (select count(*)::int from documento d where d.compra_id = c.id and d.tipo = 'identidade'),
         (select count(*)::int from documento d where d.compra_id = c.id and d.tipo = 'foto_balanca'),
         (select count(*)::int from documento d where d.compra_id = c.id and d.tipo = 'danfe_entrada'),
         (select count(*)::int from documento d where d.compra_id = c.id and d.tipo = 'comprovante_pagamento'),
         fn_compra_faltando(c.id),
         (select max(r.numero) from remessa_compra rc join remessa r on r.id = rc.remessa_id where rc.compra_id = c.id),
         (select max(r.numero) from remessa_compra rc join remessa r on r.id = rc.remessa_id where rc.compra_id = c.id and rc.parte = 'ouro'),
         (select max(r.numero) from remessa_compra rc join remessa r on r.id = rc.remessa_id where rc.compra_id = c.id and rc.parte = 'outros'),
         (select string_agg(distinct coalesce(cp.nome, r.comprador_nome), ', ') from remessa_compra rc join remessa r on r.id = rc.remessa_id
            left join cliente cp on cp.id = r.comprador_id where rc.compra_id = c.id),
         c.comprador_id,
         coalesce(cpc.nome, c.comprador_nome)
  from compra c
  left join pessoa p on p.id = c.pessoa_id
  left join cliente cpc on cpc.id = c.comprador_id
  where c.entidade_id = p_entidade
    and c.situacao = 'confirmada'
    and (fn_pode_ler() or (coalesce(fn_papel_atual() = 'funcionario', false) and fn_pode_ver_entidade(p_entidade)))
    and (p_compras is null or c.id = any (p_compras))
    and (p_compras is not null or p_de is null or c.data >= p_de)
    and (p_compras is not null or p_ate is null or c.data <= p_ate)
  order by c.data desc, c.nf_entrada desc;
$$;

create or replace function fn_remessas(p_entidade uuid)
returns table (
  id                  uuid,
  numero              integer,
  criada_em           timestamptz,
  criada_por          text,
  compras             uuid[],
  incompletas         integer,
  situacao            text,
  enviada_em          date,
  observacao          text,
  comprador_id        uuid,
  comprador           text,
  comprador_documento text,
  metal               text
)
language sql
stable
security definer
set search_path = public, pg_temp
as $$
  select r.id, r.numero, r.criada_em, u.nome,
         array_agg(distinct rc.compra_id),
         (count(distinct rc.compra_id) filter (where cardinality(rc.faltando) > 0))::int,
         r.situacao, r.enviada_em, r.observacao,
         r.comprador_id, coalesce(cp.nome, r.comprador_nome), cp.documento, r.metal
  from remessa r
  join remessa_compra rc on rc.remessa_id = r.id
  left join cliente cp on cp.id = r.comprador_id
  left join usuario u on u.id = r.criada_por
  where r.entidade_id = p_entidade and fn_pode_ler()
  group by r.id, u.nome, cp.nome, cp.documento
  order by r.criada_em desc, r.numero desc;
$$;

-- ---------------------------------------------------------------------
-- Conferência
-- ---------------------------------------------------------------------
do $$
begin
  if exists (select 1 from remessa where comprador_id is null and comprador_nome is null) then
    raise exception '9079: remessa sem comprador';
  end if;
  if exists (select 1 from pg_proc where proname = 'fn_registrar_remessa' and pronargs <> 5) then
    raise exception '9079: assinatura antiga de fn_registrar_remessa ainda existe';
  end if;
end $$;
