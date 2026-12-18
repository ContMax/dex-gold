-- 9088 — Retornar a avulsa (18/12/2026)
--
-- A avulsa vai para um levantamento (ex.: a fábrica) e volta. "Retornar"
-- registra a volta sem apagar o histórico:
--   * remessa.situacao = 'retornada' + retornada_em (só avulsa);
--   * remessa_compra.ativa = false nas linhas dela: a NF sai da trava
--     (índice único só das ativas) e pode entrar em outra remessa;
--   * as compras voltam para "Não enviado" (o trigger compra_comprador limpa
--     o comprador).
-- Toda checagem de "a compra já está em remessa" passa a olhar só as linhas
-- ativas. O histórico (fn_remessas, detalhe, relatório) continua mostrando
-- as NFs e as quantidades da avulsa retornada.

-- ---------------------------------------------------------------------
-- 1. Colunas e restrições
-- ---------------------------------------------------------------------
alter table remessa add column if not exists retornada_em date;
alter table remessa drop constraint if exists remessa_situacao_chk;
alter table remessa add constraint remessa_situacao_chk
  check (situacao in ('montada', 'enviada', 'parada', 'retornada'));
alter table remessa drop constraint if exists remessa_retornada_chk;
alter table remessa add constraint remessa_retornada_chk
  check ((situacao = 'retornada') = (retornada_em is not null) and (situacao <> 'retornada' or tipo = 'avulsa'));
comment on column remessa.retornada_em is 'Dia em que a avulsa voltou do levantamento (9088). Só com situacao = retornada.';

alter table remessa_compra add column if not exists ativa boolean not null default true;
comment on column remessa_compra.ativa is
  'false = a remessa (avulsa) retornou (9088): a linha fica para o histórico, mas a NF não está mais presa a ela.';
drop index if exists remessa_compra_parte_uni;
create unique index remessa_compra_parte_uni on remessa_compra (compra_id, parte) where ativa;

-- ---------------------------------------------------------------------
-- 2. Registrar, pendências e a trava da 9080: só as linhas ativas
-- ---------------------------------------------------------------------
create or replace function fn_registrar_remessa(
  p_entidade       uuid,
  p_compras        uuid[],
  p_comprador      uuid default null,
  p_metal          text default 'ouro',
  p_comprador_nome text default null,
  p_adicionais     jsonb default '[]'::jsonb,
  p_tipo           text default 'exportacao',
  p_quantidades    jsonb default null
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
  v_ad       jsonb;
  v_q        jsonb;
  v_compra   uuid;
  v_teor     smallint;
  v_gramas   numeric;
  v_max      numeric;
  v_metal    text;
  v_rotulo   text;
  v_pureza   numeric;
  v_nf       text;
begin
  perform fn_exigir_operador();
  if coalesce(cardinality(p_compras), 0) = 0 then
    raise exception 'Remessa sem compras.';
  end if;
  p_tipo := coalesce(p_tipo, 'exportacao');
  if p_tipo not in ('exportacao', 'avulsa') then
    raise exception 'Tipo de remessa: exportação ou avulsa.';
  end if;
  if p_metal is null or p_metal not in ('ouro', 'outros', 'tudo') then
    raise exception 'O que vai na remessa: ouro, outros ou tudo.';
  end if;
  if p_adicionais is not null and jsonb_typeof(p_adicionais) <> 'array' then
    raise exception 'Ouro adicional em formato inválido.';
  end if;
  if p_tipo = 'avulsa' and (p_quantidades is null or jsonb_typeof(p_quantidades) <> 'array') then
    raise exception 'Remessa avulsa sem as quantidades de cada NF.';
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
    and not exists (select 1 from remessa_compra rc where rc.compra_id = c.id and rc.ativa);
  if v_vendida is not null then
    raise exception '%', array_to_string(v_vendida[1:5], '; ')
      || case when cardinality(v_vendida) > 5 then format(' e mais %s.', cardinality(v_vendida) - 5) else '.' end;
  end if;

  perform pg_advisory_xact_lock(hashtext('remessa:' || p_entidade::text));

  -- A NF inteira trava (9087): compra que está numa avulsa não entra em
  -- remessa nenhuma; na avulsa, compra que está em qualquer remessa não entra.
  select array_agg(format('NF %s (%s) já está %s', coalesce(c.nf_entrada, '—'), coalesce(p.nome, cl.nome, 'sem nome'),
                          (select string_agg(distinct case r.tipo when 'avulsa' then format('na avulsa nº %s', r.numero)
                                                                  else format('na remessa nº %s', r.numero) end, ', ')
                             from remessa_compra rc join remessa r on r.id = rc.remessa_id
                            where rc.compra_id = c.id and rc.ativa
                              and (p_tipo = 'avulsa' or r.tipo = 'avulsa')))
                   order by c.nf_entrada)
    into v_ja
  from (select distinct unnest(p_compras) as id) x
  join compra c on c.id = x.id
  left join pessoa p on p.id = c.pessoa_id
  left join cliente cl on cl.id = c.cliente_id
  where exists (select 1 from remessa_compra rc join remessa r on r.id = rc.remessa_id
                 where rc.compra_id = c.id and rc.ativa and (p_tipo = 'avulsa' or r.tipo = 'avulsa'));
  if v_ja is not null then
    raise exception '%', array_to_string(v_ja[1:5], '; ')
      || case when cardinality(v_ja) > 5 then format(' e mais %s.', cardinality(v_ja) - 5) else '.' end
      || ' A NF inteira fica na remessa em que entrou.';
  end if;

  -- Exportação: recusa a compra que não tem mais nenhuma parte pedida fora de
  -- remessa. No "tudo", a parte que já foi é pulada e segue a que falta.
  if p_tipo = 'exportacao' then
    select array_agg(format('NF %s (%s) já está %s', coalesce(c.nf_entrada, '—'), coalesce(p.nome, cl.nome, 'sem nome'),
                            (select string_agg(format('na remessa nº %s de %s (%s)', r.numero, coalesce(cp.nome, r.comprador_nome),
                                                      case rc.parte when 'ouro' then 'ouro' else 'prata/outros' end), ', ' order by r.numero)
                               from remessa_compra rc
                               join remessa r on r.id = rc.remessa_id
                               left join cliente cp on cp.id = r.comprador_id
                              where rc.compra_id = c.id and rc.ativa and rc.parte = any (v_partes)))
                     order by c.nf_entrada)
      into v_ja
    from (select distinct unnest(p_compras) as id) x
    join compra c on c.id = x.id
    left join pessoa p on p.id = c.pessoa_id
    left join cliente cl on cl.id = c.cliente_id
    where exists (select 1 from remessa_compra rc where rc.compra_id = c.id and rc.ativa and rc.parte = any (v_partes))
      and not exists (select 1 from unnest(v_partes) as pt(parte)
                      where fn_compra_tem_parte(c.id, pt.parte)
                        and not exists (select 1 from remessa_compra rc where rc.compra_id = c.id and rc.ativa and rc.parte = pt.parte));
    if v_ja is not null then
      raise exception '%', array_to_string(v_ja[1:5], '; ')
        || case when cardinality(v_ja) > 5 then format(' e mais %s.', cardinality(v_ja) - 5) else '.' end
        || ' Cada parte de uma compra só pode estar em uma remessa.';
    end if;
    select coalesce(max(numero), 0) + 1 into v_numero
      from remessa where entidade_id = p_entidade and tipo = 'exportacao'
                     and fn_remessa_chave_comprador(comprador_id, comprador_nome) = v_chave;
  else
    select coalesce(max(numero), 0) + 1 into v_numero
      from remessa where entidade_id = p_entidade and tipo = 'avulsa';
  end if;

  insert into remessa (entidade_id, numero, comprador_id, comprador_nome, metal, tipo)
    values (p_entidade, v_numero, p_comprador, p_comprador_nome, p_metal, p_tipo) returning id into v_id;
  insert into remessa_compra (remessa_id, compra_id, parte, faltando)
    select v_id, x.id, pt.parte, fn_compra_faltando(x.id)
    from (select distinct unnest(p_compras) as id) x
    cross join unnest(v_partes) as pt(parte)
    where fn_compra_tem_parte(x.id, pt.parte)
      and not exists (select 1 from remessa_compra rc where rc.compra_id = x.id and rc.ativa and rc.parte = pt.parte);

  -- Avulsa: quanto de cada teor da NF vai.
  if p_tipo = 'avulsa' then
    for v_q in select * from jsonb_array_elements(p_quantidades) loop
      v_compra := (v_q ->> 'compra_id')::uuid;
      v_teor   := (v_q ->> 'teor_id')::smallint;
      v_gramas := round((v_q ->> 'gramas')::numeric, 3);
      select coalesce(nf_entrada, '—') into v_nf from compra where id = v_compra;
      if v_compra is null or not (v_compra = any (p_compras)) then
        raise exception 'Quantidade de uma NF que não está na remessa.';
      end if;
      select t.metal::text, t.rotulo, t.pureza into v_metal, v_rotulo, v_pureza from teor t where t.id = v_teor;
      select sum(ci.gramas_brutas) into v_max from compra_item ci where ci.compra_id = v_compra and ci.teor_id = v_teor;
      if v_max is null then
        raise exception 'NF % não tem %.', v_nf, coalesce(v_rotulo, 'esse teor');
      end if;
      if (v_metal = 'ouro' and not ('ouro' = any (v_partes))) or (v_metal <> 'ouro' and not ('outros' = any (v_partes))) then
        raise exception 'NF %: % não cabe no que vai nesta remessa.', v_nf, v_rotulo;
      end if;
      if v_gramas is null or v_gramas <= 0 then
        continue;
      end if;
      if v_gramas > v_max then
        raise exception 'NF %: % g de % passa do que a NF tem (% g).', v_nf, v_gramas, v_rotulo, v_max;
      end if;
      insert into remessa_compra_item (remessa_id, compra_id, teor_id, gramas_brutas, pureza)
        values (v_id, v_compra, v_teor, v_gramas, case when v_metal = 'ouro' then v_pureza end);
    end loop;

    select string_agg(format('NF %s', coalesce(c.nf_entrada, '—')), ', ' order by c.nf_entrada)
      into v_nf
    from (select distinct unnest(p_compras) as id) x
    join compra c on c.id = x.id
    where not exists (select 1 from remessa_compra_item i where i.remessa_id = v_id and i.compra_id = x.id);
    if v_nf is not null then
      raise exception '% sem quantidade: tire a NF da avulsa ou informe quanto vai.', v_nf;
    end if;
  end if;

  -- Ouro adicional (9085): um erro aqui desfaz a remessa inteira.
  for v_ad in select * from jsonb_array_elements(coalesce(p_adicionais, '[]'::jsonb)) loop
    perform fn_remessa_inserir_adicional(v_id, v_ad ->> 'descricao', (v_ad ->> 'teor_id')::smallint, (v_ad ->> 'gramas')::numeric);
  end loop;

  update compra set enviado = true, comprador_id = p_comprador, comprador_nome = p_comprador_nome
   where id = any (p_compras) and not enviado;
  return v_numero;
end;
$$;

revoke execute on function fn_registrar_remessa(uuid, uuid[], uuid, text, text, jsonb, text, jsonb) from public, anon;
grant execute on function fn_registrar_remessa(uuid, uuid[], uuid, text, text, jsonb, text, jsonb) to authenticated, service_role;

comment on function fn_registrar_remessa(uuid, uuid[], uuid, text, text, jsonb, text, jsonb) is
  'Grava a remessa (exportação, numerada por comprador; ou avulsa, numerada por empresa, com a quantidade de cada teor da NF), o ouro adicional sem NF (9085), e marca as compras como vendidas ao comprador (9087).';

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
  comprador_nome text,
  avulsa_numero  integer,
  avulsa_gramas  numeric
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
         (select max(r.numero) from remessa_compra rc join remessa r on r.id = rc.remessa_id where rc.compra_id = c.id and rc.ativa and r.tipo = 'exportacao'),
         (select max(r.numero) from remessa_compra rc join remessa r on r.id = rc.remessa_id where rc.compra_id = c.id and rc.ativa and rc.parte = 'ouro' and r.tipo = 'exportacao'),
         (select max(r.numero) from remessa_compra rc join remessa r on r.id = rc.remessa_id where rc.compra_id = c.id and rc.ativa and rc.parte = 'outros' and r.tipo = 'exportacao'),
         (select string_agg(distinct coalesce(cp.nome, r.comprador_nome), ', ') from remessa_compra rc join remessa r on r.id = rc.remessa_id
            left join cliente cp on cp.id = r.comprador_id where rc.compra_id = c.id and rc.ativa),
         c.comprador_id,
         coalesce(cpc.nome, c.comprador_nome),
         (select max(r.numero) from remessa_compra rc join remessa r on r.id = rc.remessa_id where rc.compra_id = c.id and rc.ativa and r.tipo = 'avulsa'),
         (select sum(i.gramas_brutas) from remessa_compra_item i where i.compra_id = c.id
            and exists (select 1 from remessa_compra rc where rc.remessa_id = i.remessa_id and rc.compra_id = i.compra_id and rc.ativa))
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

create or replace function fn_trg_compra_em_remessa()
returns trigger
language plpgsql
set search_path = public, pg_temp
as $$
declare
  v_onde text;
begin
  if new.situacao = 'cancelada' or not old.enviado then
    return new;
  end if;
  if new.enviado
     and new.comprador_id is not distinct from old.comprador_id
     and new.comprador_nome is not distinct from old.comprador_nome then
    return new;
  end if;

  select string_agg(distinct format('%s nº %s (%s)', case r.tipo when 'avulsa' then 'avulsa' else 'remessa' end,
                                    r.numero, coalesce(cp.nome, r.comprador_nome)), ', ')
    into v_onde
  from remessa_compra rc
  join remessa r on r.id = rc.remessa_id
  left join cliente cp on cp.id = r.comprador_id
  where rc.compra_id = new.id and rc.ativa;

  if v_onde is not null then
    raise exception 'Essa compra já está na %. Para mudar, exclua a remessa no histórico.', v_onde;
  end if;
  return new;
end;
$$;

-- ---------------------------------------------------------------------
-- 3. Histórico: devolve retornada_em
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
  metal               text,
  tipo                text,
  retornada_em        date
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
         r.comprador_id, coalesce(cp.nome, r.comprador_nome), cp.documento, r.metal, r.tipo, r.retornada_em
  from remessa r
  join remessa_compra rc on rc.remessa_id = r.id
  left join cliente cp on cp.id = r.comprador_id
  left join usuario u on u.id = r.criada_por
  where r.entidade_id = p_entidade and fn_pode_ler()
  group by r.id, u.nome, cp.nome, cp.documento
  order by r.criada_em desc, r.numero desc;
$$;

revoke execute on function fn_remessas(uuid) from public, anon;
grant execute on function fn_remessas(uuid) to authenticated, service_role;

-- ---------------------------------------------------------------------
-- 4. Excluir: só mexe nas compras que ainda estão presas a esta remessa
-- ---------------------------------------------------------------------
create or replace function fn_excluir_remessa(p_remessa uuid)
returns integer
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_numero  integer;
  v_compras uuid[];
begin
  perform fn_exigir_operador();

  select r.numero, array_agg(distinct rc.compra_id) filter (where rc.ativa)
    into v_numero, v_compras
  from remessa r
  left join remessa_compra rc on rc.remessa_id = r.id
  where r.id = p_remessa
  group by r.numero;
  if v_numero is null then
    raise exception 'Remessa não encontrada.';
  end if;

  delete from remessa where id = p_remessa;

  update compra c set enviado = false
   where c.id = any (coalesce(v_compras, '{}'))
     and c.enviado
     and not exists (select 1 from remessa_compra rc where rc.compra_id = c.id and rc.ativa);

  return v_numero;
end;
$$;

-- ---------------------------------------------------------------------
-- 5. Situação manual: a retornada não volta, e só se retorna pelo botão
-- ---------------------------------------------------------------------
create or replace function fn_situacao_remessa(p_remessa uuid, p_situacao text, p_enviada_em date default null)
returns void
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_atual text;
begin
  perform fn_exigir_operador();

  select situacao into v_atual from remessa where id = p_remessa for update;
  if v_atual is null then
    raise exception 'Remessa não encontrada.';
  end if;
  if v_atual = 'retornada' then
    raise exception 'Essa avulsa já retornou: a situação não muda mais.';
  end if;
  if p_situacao = 'retornada' then
    raise exception 'Para marcar a volta, use "Retornar avulsa".';
  end if;

  update remessa
     set situacao = p_situacao,
         enviada_em = case when p_situacao = 'enviada'
           then coalesce(p_enviada_em, enviada_em, (now() at time zone 'America/Sao_Paulo')::date)
           else enviada_em end
   where id = p_remessa;
end;
$$;

-- ---------------------------------------------------------------------
-- 6. Retornar a avulsa
-- ---------------------------------------------------------------------
create or replace function fn_retornar_remessa(p_remessa uuid, p_data date default null)
returns integer
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_r       remessa%rowtype;
  v_compras uuid[];
begin
  perform fn_exigir_operador();

  select * into v_r from remessa where id = p_remessa for update;
  if v_r.id is null then
    raise exception 'Remessa não encontrada.';
  end if;
  if v_r.tipo <> 'avulsa' then
    raise exception 'Só a remessa avulsa retorna. A remessa nº % é de exportação.', v_r.numero;
  end if;
  if v_r.situacao = 'retornada' then
    raise exception 'A avulsa nº % já retornou em %.', v_r.numero, to_char(v_r.retornada_em, 'DD/MM/YYYY');
  end if;

  update remessa
     set situacao = 'retornada',
         retornada_em = coalesce(p_data, (now() at time zone 'America/Sao_Paulo')::date)
   where id = p_remessa;

  -- Solta a trava primeiro: assim o "Não enviado" passa pelo trigger da 9080.
  update remessa_compra set ativa = false
   where remessa_id = p_remessa and ativa;
  select array_agg(distinct compra_id) into v_compras from remessa_compra where remessa_id = p_remessa;

  update compra c set enviado = false
   where c.id = any (coalesce(v_compras, '{}'))
     and c.enviado
     and not exists (select 1 from remessa_compra rc where rc.compra_id = c.id and rc.ativa);

  return v_r.numero;
end;
$$;

revoke execute on function fn_retornar_remessa(uuid, date) from public, anon;
grant execute on function fn_retornar_remessa(uuid, date) to authenticated, service_role;

comment on function fn_retornar_remessa(uuid, date) is
  'A avulsa voltou do levantamento (9088): fica no histórico como retornada, e as NFs voltam a "Não enviado", livres para outra remessa.';
