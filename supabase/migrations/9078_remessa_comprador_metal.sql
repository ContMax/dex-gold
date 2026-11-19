-- =====================================================================
-- Portal Financeiro — BPO Dex Gold
-- 9078_remessa_comprador_metal.sql — remessa para qualquer comprador, e o que vai
--
-- Faixa 9000–9999: território do cliente.
-- =====================================================================
--
-- Pedido do usuário (19/11/2026). A remessa era sempre à Aurora e só de ouro.
-- Podem surgir outras empresas compradoras (Cadastros → Clientes, "Compra
-- nosso ouro", 9077), e cada remessa escolhe o que vai.
--
-- 1. remessa.comprador_id (cliente com compra_ouro): as existentes = AURORA.
-- 2. remessa.metal: 'ouro' (só os g de ouro), 'outros' (prata e outros metais)
--    ou 'tudo'. As existentes = 'ouro'.
-- 3. Numeração por comprador: unique (entidade, comprador, numero). A Aurora
--    segue a sequência de hoje; empresa nova começa no nº 1.
-- 4. remessa_compra.parte ('ouro' | 'outros'): uma PARTE da compra vai em uma
--    remessa só (índice único compra_id + parte, no lugar do da 9072). A mista
--    pode mandar o ouro a um comprador e a prata a outro; "tudo" grava as
--    partes que a compra tem.
-- 5. fn_registrar_remessa(entidade, compras, comprador, metal).
-- 6. fn_remessa_pendencias devolve o nº da remessa de cada parte e o comprador.
-- 7. fn_remessas devolve comprador e metal.
-- =====================================================================

-- ---------------------------------------------------------------------
-- 1–3. Remessa: comprador, metal, numeração por comprador
-- ---------------------------------------------------------------------
alter table remessa add column if not exists comprador_id uuid references cliente (id) on delete restrict;
alter table remessa add column if not exists metal text not null default 'ouro';

update remessa set comprador_id = (select id from cliente where documento = '52285473000186')
 where comprador_id is null;

alter table remessa alter column comprador_id set not null;
alter table remessa drop constraint if exists remessa_metal_chk;
alter table remessa add constraint remessa_metal_chk check (metal in ('ouro', 'outros', 'tudo'));

alter table remessa drop constraint if exists remessa_entidade_id_numero_key;
alter table remessa drop constraint if exists remessa_entidade_comprador_numero_key;
alter table remessa add constraint remessa_entidade_comprador_numero_key unique (entidade_id, comprador_id, numero);

comment on column remessa.comprador_id is 'Empresa que recebe a remessa (cliente com compra_ouro). Antes da 9078, sempre a AURORA.';
comment on column remessa.metal is 'O que vai: ouro (só os g de ouro), outros (prata e outros metais) ou tudo (9078).';

-- ---------------------------------------------------------------------
-- 4. Uma parte da compra, uma remessa
-- ---------------------------------------------------------------------
alter table remessa_compra add column if not exists parte text not null default 'ouro';
alter table remessa_compra drop constraint if exists remessa_compra_parte_chk;
alter table remessa_compra add constraint remessa_compra_parte_chk check (parte in ('ouro', 'outros'));

alter table remessa_compra drop constraint if exists remessa_compra_pkey;
alter table remessa_compra add constraint remessa_compra_pkey primary key (remessa_id, compra_id, parte);

drop index if exists remessa_compra_compra_uni;
create unique index if not exists remessa_compra_parte_uni on remessa_compra (compra_id, parte);

comment on column remessa_compra.parte is
  'Parte da compra que foi nesta remessa: ouro ou outros (prata e outros metais). Cada parte vai em uma remessa só (9078).';

-- A compra tem ouro? (sem itens, o peso bruto conta como ouro, como em vw_compra.peso_ouro_g)
create or replace function fn_compra_tem_parte(p_compra uuid, p_parte text)
returns boolean
language sql
stable
set search_path = public, pg_temp
as $$
  select case p_parte
    when 'ouro' then
      not exists (select 1 from compra_item ci where ci.compra_id = p_compra)
      or exists (select 1 from compra_item ci join teor t on t.id = ci.teor_id
                 where ci.compra_id = p_compra and t.metal = 'ouro' and ci.gramas_brutas > 0)
    else
      exists (select 1 from compra_item ci join teor t on t.id = ci.teor_id
              where ci.compra_id = p_compra and t.metal <> 'ouro' and ci.gramas_brutas > 0)
  end;
$$;

revoke execute on function fn_compra_tem_parte(uuid, text) from public, anon;
grant execute on function fn_compra_tem_parte(uuid, text) to authenticated, service_role;

-- ---------------------------------------------------------------------
-- 5. Registrar
-- ---------------------------------------------------------------------
drop function if exists fn_registrar_remessa(uuid, uuid[]);

create or replace function fn_registrar_remessa(
  p_entidade  uuid,
  p_compras   uuid[],
  p_comprador uuid default null,
  p_metal     text default 'ouro'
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
  -- Sem comprador (a tela antiga, até o deploy do front): a Aurora, como antes.
  p_comprador := coalesce(p_comprador, (select id from cliente where documento = '52285473000186'));
  v_partes := case p_metal when 'tudo' then array['ouro', 'outros'] else array[p_metal] end;

  select nome into v_nome from cliente where id = p_comprador and compra_ouro and ativo;
  if v_nome is null then
    raise exception 'Comprador inválido: escolha uma empresa marcada "Compra nosso ouro" em Cadastros → Clientes.';
  end if;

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

  -- Vendida a outra empresa sem remessa (Vendido para, 9077): não vai.
  select array_agg(format('NF %s (%s) já foi vendida a %s', coalesce(c.nf_entrada, '—'), coalesce(p.nome, cl.nome, 'sem nome'),
                          coalesce(cp.nome, c.comprador_nome)) order by c.nf_entrada)
    into v_vendida
  from (select distinct unnest(p_compras) as id) x
  join compra c on c.id = x.id
  left join pessoa p on p.id = c.pessoa_id
  left join cliente cl on cl.id = c.cliente_id
  left join cliente cp on cp.id = c.comprador_id
  where c.enviado
    and (c.comprador_nome is not null or c.comprador_id is distinct from p_comprador)
    and not exists (select 1 from remessa_compra rc where rc.compra_id = c.id);
  if v_vendida is not null then
    raise exception '%', array_to_string(v_vendida[1:5], '; ')
      || case when cardinality(v_vendida) > 5 then format(' e mais %s.', cardinality(v_vendida) - 5) else '.' end;
  end if;

  perform pg_advisory_xact_lock(hashtext('remessa:' || p_entidade::text));

  -- Recusa a compra que não tem mais nenhuma parte pedida fora de remessa. No
  -- "tudo", a parte que já foi é pulada e segue a que falta.
  select array_agg(format('NF %s (%s) já está %s', coalesce(c.nf_entrada, '—'), coalesce(p.nome, cl.nome, 'sem nome'),
                          (select string_agg(format('na remessa nº %s de %s (%s)', r.numero, cp.nome,
                                                    case rc.parte when 'ouro' then 'ouro' else 'prata/outros' end), ', ' order by r.numero)
                             from remessa_compra rc
                             join remessa r on r.id = rc.remessa_id
                             join cliente cp on cp.id = r.comprador_id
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
    from remessa where entidade_id = p_entidade and comprador_id = p_comprador;
  insert into remessa (entidade_id, numero, comprador_id, metal)
    values (p_entidade, v_numero, p_comprador, p_metal) returning id into v_id;
  insert into remessa_compra (remessa_id, compra_id, parte, faltando)
    select v_id, x.id, pt.parte, fn_compra_faltando(x.id)
    from (select distinct unnest(p_compras) as id) x
    cross join unnest(v_partes) as pt(parte)
    where fn_compra_tem_parte(x.id, pt.parte)
      and not exists (select 1 from remessa_compra rc where rc.compra_id = x.id and rc.parte = pt.parte);
  update compra set enviado = true, comprador_id = p_comprador, comprador_nome = null
   where id = any (p_compras) and not enviado;
  return v_numero;
end;
$$;

revoke execute on function fn_registrar_remessa(uuid, uuid[], uuid, text) from public, anon;
grant execute on function fn_registrar_remessa(uuid, uuid[], uuid, text) to authenticated, service_role;

comment on function fn_registrar_remessa(uuid, uuid[], uuid, text) is
  'Grava a remessa ao comprador (numerada por comprador) com a parte escolhida (ouro/outros/tudo) e marca as compras como vendidas a ele (9078).';

-- ---------------------------------------------------------------------
-- 6. Pendências: nº da remessa de cada parte e o comprador da compra
-- ---------------------------------------------------------------------
drop function if exists fn_remessa_pendencias(uuid, date, date, uuid[]);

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
         (select string_agg(distinct cp.nome, ', ') from remessa_compra rc join remessa r on r.id = rc.remessa_id
            join cliente cp on cp.id = r.comprador_id where rc.compra_id = c.id),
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

revoke execute on function fn_remessa_pendencias(uuid, date, date, uuid[]) from public, anon;
grant execute on function fn_remessa_pendencias(uuid, date, date, uuid[]) to authenticated, service_role;

-- ---------------------------------------------------------------------
-- 7. Histórico com comprador e metal
-- ---------------------------------------------------------------------
drop function if exists fn_remessas(uuid);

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
         r.comprador_id, cp.nome, cp.documento, r.metal
  from remessa r
  join remessa_compra rc on rc.remessa_id = r.id
  join cliente cp on cp.id = r.comprador_id
  left join usuario u on u.id = r.criada_por
  where r.entidade_id = p_entidade and fn_pode_ler()
  group by r.id, u.nome, cp.nome, cp.documento
  order by r.criada_em desc, r.numero desc;
$$;

revoke execute on function fn_remessas(uuid) from public, anon;
grant execute on function fn_remessas(uuid) to authenticated, service_role;

-- ---------------------------------------------------------------------
-- Conferência
-- ---------------------------------------------------------------------
do $$
begin
  if exists (select 1 from remessa where comprador_id is null) then
    raise exception '9078: remessa sem comprador';
  end if;
  if exists (select 1 from remessa_compra where parte <> 'ouro') then
    raise exception '9078: remessa antiga com parte diferente de ouro';
  end if;
  if exists (select 1 from pg_proc where proname = 'fn_registrar_remessa' and pronargs = 2) then
    raise exception '9078: assinatura antiga de fn_registrar_remessa ainda existe';
  end if;
end $$;
