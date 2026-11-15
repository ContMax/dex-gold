-- =====================================================================
-- Portal Financeiro — BPO Dex Gold
-- 9072_remessa_unica.sql — uma compra só pode estar em uma remessa
--
-- Faixa 9000–9999: território do cliente.
-- =====================================================================
--
-- Pedido do usuário (14/11/2026). A 9065 deixava a mesma compra entrar em
-- mais de uma remessa, e foi o que aconteceu: a remessa 12 (13/11 19:19)
-- era a 11 (13/11 17:57) refeita com mais uma NF (63990412). O ZIP que a
-- Dex guardou como "décima primeira leva" tem as 15 compras.
--
-- 1. Corrige: a 63990412 entra na remessa 11 e a remessa 12 sai.
-- 2. Índice único em remessa_compra(compra_id): a garantia final.
-- 3. remessa.situacao (montada | enviada | parada) e enviada_em. Remessa
--    nova nasce "montada"; os demais estados o usuário ainda vai definir
--    na tela. As levas antigas (9073) entram como enviada/parada.
-- 4. fn_registrar_remessa recusa, com o nome e o nº, a compra que já está
--    em alguma remessa.
-- 5. fn_remessas devolve situacao, enviada_em e observacao.
-- =====================================================================

-- ---------------------------------------------------------------------
-- 1. Remessa 11 com as 15 compras; remessa 12 sai
-- ---------------------------------------------------------------------
do $$
declare
  v_ent uuid;
  v_11  uuid;
  v_12  uuid;
  v_n   integer;
begin
  select id into v_ent from entidade where regexp_replace(coalesce(documento, ''), '\D', '', 'g') like '44439352%' and tipo = 'pj';
  select id into v_11 from remessa where entidade_id = v_ent and numero = 11;
  select id into v_12 from remessa where entidade_id = v_ent and numero = 12;
  if v_12 is null then
    return; -- já corrigido (ou banco sem essas remessas)
  end if;

  -- A 12 tem que ser a 11 mais compras novas; senão, não é o caso conhecido.
  if exists (
    select compra_id from remessa_compra where remessa_id = v_11
    except
    select compra_id from remessa_compra where remessa_id = v_12
  ) then
    raise exception '9072: a remessa 12 não contém todas as compras da 11; corrigir à mão.';
  end if;

  insert into remessa_compra (remessa_id, compra_id, faltando)
    select v_11, rc.compra_id, rc.faltando
    from remessa_compra rc
    where rc.remessa_id = v_12
      and not exists (select 1 from remessa_compra x where x.remessa_id = v_11 and x.compra_id = rc.compra_id);

  delete from remessa where id = v_12; -- remessa_compra sai em cascata

  select count(*) into v_n from remessa_compra where remessa_id = v_11;
  if v_n <> 15 then
    raise exception '9072: a remessa 11 ficou com % compras (esperado 15).', v_n;
  end if;
end $$;

-- ---------------------------------------------------------------------
-- 2. Uma compra, uma remessa
-- ---------------------------------------------------------------------
drop index if exists remessa_compra_compra_idx;
create unique index if not exists remessa_compra_compra_uni on remessa_compra (compra_id);

-- ---------------------------------------------------------------------
-- 3. Situação da remessa
-- ---------------------------------------------------------------------
alter table remessa add column if not exists situacao text not null default 'montada';
alter table remessa add column if not exists enviada_em date;
alter table remessa drop constraint if exists remessa_situacao_chk;
alter table remessa add constraint remessa_situacao_chk check (situacao in ('montada', 'enviada', 'parada'));

comment on column remessa.situacao is
  'montada (criada no portal), enviada (entregue à Aurora, com enviada_em) ou parada (não seguiu; motivo em observacao).';
comment on column remessa.enviada_em is 'Dia em que a remessa foi entregue à Aurora.';

-- ---------------------------------------------------------------------
-- 4. Registrar: recusa compra que já está em remessa
-- ---------------------------------------------------------------------
create or replace function fn_registrar_remessa(p_entidade uuid, p_compras uuid[])
returns integer
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_id      uuid;
  v_numero  integer;
  v_fora    integer;
  v_ja      text[];
begin
  perform fn_exigir_operador();
  if coalesce(cardinality(p_compras), 0) = 0 then
    raise exception 'Remessa sem compras.';
  end if;
  select count(*) into v_fora
  from unnest(p_compras) as x(id)
  where not exists (select 1 from compra c where c.id = x.id and c.entidade_id = p_entidade and c.situacao = 'confirmada');
  if v_fora > 0 then
    raise exception 'Remessa com % compra(s) cancelada(s), em rascunho ou de outra empresa.', v_fora;
  end if;

  perform pg_advisory_xact_lock(hashtext('remessa:' || p_entidade::text));

  select array_agg(format('NF %s (%s) já está na remessa nº %s', coalesce(c.nf_entrada, '—'), coalesce(p.nome, cl.nome, 'sem nome'), r.numero)
                   order by r.numero, c.nf_entrada)
    into v_ja
  from (select distinct unnest(p_compras) as id) x
  join remessa_compra rc on rc.compra_id = x.id
  join remessa r on r.id = rc.remessa_id
  join compra c on c.id = x.id
  left join pessoa p on p.id = c.pessoa_id
  left join cliente cl on cl.id = c.cliente_id;
  if v_ja is not null then
    raise exception '%', array_to_string(v_ja[1:5], '; ')
      || case when cardinality(v_ja) > 5 then format(' e mais %s.', cardinality(v_ja) - 5) else '.' end
      || ' Uma compra só pode estar em uma remessa.';
  end if;

  select coalesce(max(numero), 9) + 1 into v_numero from remessa where entidade_id = p_entidade;
  insert into remessa (entidade_id, numero) values (p_entidade, v_numero) returning id into v_id;
  insert into remessa_compra (remessa_id, compra_id, faltando)
    select v_id, x.id, fn_compra_faltando(x.id) from (select distinct unnest(p_compras) as id) x;
  update compra set enviado = true where id = any (p_compras) and not enviado;
  return v_numero;
end;
$$;

revoke execute on function fn_registrar_remessa(uuid, uuid[]) from public, anon;
grant execute on function fn_registrar_remessa(uuid, uuid[]) to authenticated, service_role;

-- ---------------------------------------------------------------------
-- 5. Histórico com a situação
-- ---------------------------------------------------------------------
drop function if exists fn_remessas(uuid);
create function fn_remessas(p_entidade uuid)
returns table (
  id           uuid,
  numero       integer,
  criada_em    timestamptz,
  criada_por   text,
  compras      uuid[],
  incompletas  integer,
  situacao     text,
  enviada_em   date,
  observacao   text
)
language sql
stable
security definer
set search_path = public, pg_temp
as $$
  select r.id, r.numero, r.criada_em, u.nome,
         array_agg(rc.compra_id order by rc.compra_id),
         count(*) filter (where cardinality(rc.faltando) > 0)::int,
         r.situacao, r.enviada_em, r.observacao
  from remessa r
  join remessa_compra rc on rc.remessa_id = r.id
  left join usuario u on u.id = r.criada_por
  where r.entidade_id = p_entidade and fn_pode_ler()
  group by r.id, u.nome
  order by r.numero desc;
$$;

revoke execute on function fn_remessas(uuid) from public, anon;
grant execute on function fn_remessas(uuid) to authenticated, service_role;

-- ---------------------------------------------------------------------
-- Verificação (desfeita no fim)
-- ---------------------------------------------------------------------
do $$
declare
  v_ent    uuid;
  v_cli    uuid;
  v_compra uuid;
  v_num    integer;
begin
  begin
    insert into entidade (tipo, nome) values ('pj', '__verificacao_9072__') returning id into v_ent;
    v_cli := fn_garantir_cliente('{"documento": "99.888.777/0001-53", "nome": "Vendedor Teste 9072"}');
    insert into compra (entidade_id, cliente_id, data, valor_pago, forma_pagamento, nf_entrada, situacao)
    values (v_ent, v_cli, current_date, 1000, 'dinheiro', '9072', 'confirmada')
    returning id into v_compra;

    v_num := fn_registrar_remessa(v_ent, array[v_compra]);
    if (select situacao from remessa where entidade_id = v_ent and numero = v_num) <> 'montada' then
      raise exception 'remessa nova não nasceu montada';
    end if;

    begin
      perform fn_registrar_remessa(v_ent, array[v_compra]);
      raise exception 'a mesma compra entrou em duas remessas';
    exception when raise_exception then
      if sqlerrm not like '%já está na remessa nº%' then raise; end if;
    end;

    begin
      insert into remessa (entidade_id, numero) values (v_ent, 999);
      insert into remessa_compra (remessa_id, compra_id)
        select id, v_compra from remessa where entidade_id = v_ent and numero = 999;
      raise exception 'o índice único não segurou a duplicata';
    exception when unique_violation then
      null;
    end;

    raise exception '__ok_9072__';
  exception when raise_exception then
    if sqlerrm <> '__ok_9072__' then raise; end if;
  end;
end $$;
