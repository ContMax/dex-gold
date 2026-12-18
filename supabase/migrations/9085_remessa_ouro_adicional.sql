-- =====================================================================
-- Portal Financeiro — BPO Dex Gold
-- 9085_remessa_ouro_adicional.sql — ouro adicional (sem NF) na remessa
--
-- Faixa 9000–9999: território do cliente.
-- =====================================================================
--
-- Pedido do usuário (18/12/2026), do "LEVANTAMENTO FÁBRICA": além das compras,
-- a leva leva ouro que não é compra de CPF — moedas, ouro puro, "ouro 10" —
-- lançado à mão com descrição, teor e gramas. Tudo que foi comprado de CPF
-- continua precisando de NF (é compra); o adicional é só o que não tem nota.
--
-- 1. remessa_adicional: uma linha por item. A pureza é copiada de teor.pureza
--    na inserção (como compra_item.pureza_declarada) e só para teor de OURO:
--    prata/outros têm pureza null e não entram no ouro puro (calculo-ouro-puro).
-- 2. fn_registrar_remessa ganha p_adicionais jsonb [{descricao, teor_id,
--    gramas}], gravados na mesma transação. Teor fora do metal da remessa é
--    recusado. Continua exigindo ao menos uma compra.
-- 3. fn_remessa_adicionar / fn_remessa_remover_adicional: só admin/operador e
--    só com a remessa montada.
-- Leitura pela tabela (policy pode_consultar(), como remessa_compra). Excluir
-- a remessa (fn_excluir_remessa) leva os adicionais junto (on delete cascade).
-- =====================================================================

-- ---------------------------------------------------------------------
-- 1. Tabela
-- ---------------------------------------------------------------------
create table if not exists remessa_adicional (
  id             uuid primary key default gen_random_uuid(),
  remessa_id     uuid not null references remessa (id) on delete cascade,
  descricao      text not null check (btrim(descricao) <> ''),
  teor_id        smallint not null references teor (id) on delete restrict,
  gramas_brutas  numeric(10,3) not null check (gramas_brutas > 0),
  pureza         numeric(6,5),
  gramas_finas   numeric(12,4) generated always as (round(gramas_brutas * pureza, 4)) stored,
  criado_por     uuid default auth.uid(),
  criado_em      timestamptz not null default now()
);

create index if not exists remessa_adicional_remessa_idx on remessa_adicional (remessa_id);

comment on table remessa_adicional is
  'Ouro sem NF (moedas, ouro puro, sobras) lançado à mão numa remessa, com descrição, teor e gramas (9085). Compra de CPF não entra aqui: precisa de NF.';
comment on column remessa_adicional.pureza is
  'Copiada de teor.pureza na inserção, só para teor de ouro; prata/outros = null (não entram no ouro puro).';

alter table remessa_adicional enable row level security;

drop policy if exists remessa_adicional_sel on remessa_adicional;
create policy remessa_adicional_sel on remessa_adicional for select using (pode_consultar());

revoke all on remessa_adicional from anon;
grant select on remessa_adicional to authenticated;
grant all on remessa_adicional to service_role;

create or replace function fn_trg_remessa_adicional_pureza()
returns trigger
language plpgsql
set search_path = public, pg_temp
as $$
begin
  new.descricao := regexp_replace(btrim(new.descricao), '\s+', ' ', 'g');
  select case when t.metal = 'ouro' then t.pureza end into new.pureza
    from teor t where t.id = new.teor_id;
  return new;
end;
$$;

drop trigger if exists remessa_adicional_pureza on remessa_adicional;
create trigger remessa_adicional_pureza
  before insert or update of teor_id, descricao on remessa_adicional
  for each row execute function fn_trg_remessa_adicional_pureza();

-- Confere um adicional contra a remessa (metal) e grava. Interna: chamada só
-- pelas funções abaixo, que já exigiram operador.
create or replace function fn_remessa_inserir_adicional(p_remessa uuid, p_descricao text, p_teor smallint, p_gramas numeric)
returns uuid
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_metal_remessa text;
  v_metal_teor    text;
  v_rotulo        text;
  v_id            uuid;
begin
  perform fn_exigir_operador();
  select metal into v_metal_remessa from remessa where id = p_remessa;
  if v_metal_remessa is null then
    raise exception 'Remessa não encontrada.';
  end if;
  if nullif(btrim(p_descricao), '') is null then
    raise exception 'Ouro adicional sem descrição (ex.: MOEDAS).';
  end if;
  if p_gramas is null or p_gramas <= 0 then
    raise exception 'Ouro adicional "%" sem gramas.', btrim(p_descricao);
  end if;
  select metal::text, rotulo into v_metal_teor, v_rotulo from teor where id = p_teor;
  if v_metal_teor is null then
    raise exception 'Teor inválido no adicional "%".', btrim(p_descricao);
  end if;
  if v_metal_remessa = 'ouro' and v_metal_teor <> 'ouro' then
    raise exception 'A remessa é só de ouro: "%" (%) não pode entrar.', btrim(p_descricao), v_rotulo;
  end if;
  if v_metal_remessa = 'outros' and v_metal_teor = 'ouro' then
    raise exception 'A remessa é só de prata e outros metais: "%" (%) não pode entrar.', btrim(p_descricao), v_rotulo;
  end if;
  insert into remessa_adicional (remessa_id, descricao, teor_id, gramas_brutas)
    values (p_remessa, p_descricao, p_teor, round(p_gramas, 3))
    returning id into v_id;
  return v_id;
end;
$$;

revoke execute on function fn_remessa_inserir_adicional(uuid, text, smallint, numeric) from public, anon, authenticated;
grant execute on function fn_remessa_inserir_adicional(uuid, text, smallint, numeric) to service_role;

-- ---------------------------------------------------------------------
-- 2. Registrar com adicionais (corpo da 9079 + p_adicionais)
-- ---------------------------------------------------------------------
drop function if exists fn_registrar_remessa(uuid, uuid[], uuid, text, text);

create or replace function fn_registrar_remessa(
  p_entidade       uuid,
  p_compras        uuid[],
  p_comprador      uuid default null,
  p_metal          text default 'ouro',
  p_comprador_nome text default null,
  p_adicionais     jsonb default '[]'::jsonb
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
begin
  perform fn_exigir_operador();
  if coalesce(cardinality(p_compras), 0) = 0 then
    raise exception 'Remessa sem compras.';
  end if;
  if p_metal is null or p_metal not in ('ouro', 'outros', 'tudo') then
    raise exception 'O que vai na remessa: ouro, outros ou tudo.';
  end if;
  if p_adicionais is not null and jsonb_typeof(p_adicionais) <> 'array' then
    raise exception 'Ouro adicional em formato inválido.';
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

  -- Ouro adicional (9085): um erro aqui desfaz a remessa inteira.
  for v_ad in select * from jsonb_array_elements(coalesce(p_adicionais, '[]'::jsonb)) loop
    perform fn_remessa_inserir_adicional(v_id, v_ad ->> 'descricao', (v_ad ->> 'teor_id')::smallint, (v_ad ->> 'gramas')::numeric);
  end loop;

  update compra set enviado = true, comprador_id = p_comprador, comprador_nome = p_comprador_nome
   where id = any (p_compras) and not enviado;
  return v_numero;
end;
$$;

revoke execute on function fn_registrar_remessa(uuid, uuid[], uuid, text, text, jsonb) from public, anon;
grant execute on function fn_registrar_remessa(uuid, uuid[], uuid, text, text, jsonb) to authenticated, service_role;

comment on function fn_registrar_remessa(uuid, uuid[], uuid, text, text, jsonb) is
  'Grava a remessa ao comprador (cliente com compra_ouro ou nome digitado), numerada por comprador, com a parte escolhida (ouro/outros/tudo) e o ouro adicional sem NF (9085), e marca as compras como vendidas a ele.';

-- ---------------------------------------------------------------------
-- 3. Adicionar / remover com a remessa montada
-- ---------------------------------------------------------------------
create or replace function fn_remessa_adicionar(p_remessa uuid, p_descricao text, p_teor smallint, p_gramas numeric)
returns uuid
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_situacao text;
begin
  perform fn_exigir_operador();
  select situacao into v_situacao from remessa where id = p_remessa for update;
  if v_situacao is null then
    raise exception 'Remessa não encontrada.';
  end if;
  if v_situacao <> 'montada' then
    raise exception 'A remessa já está %: o ouro adicional só muda enquanto ela está montada.', v_situacao;
  end if;
  return fn_remessa_inserir_adicional(p_remessa, p_descricao, p_teor, p_gramas);
end;
$$;

revoke execute on function fn_remessa_adicionar(uuid, text, smallint, numeric) from public, anon;
grant execute on function fn_remessa_adicionar(uuid, text, smallint, numeric) to authenticated, service_role;

create or replace function fn_remessa_remover_adicional(p_adicional uuid)
returns void
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_situacao text;
begin
  perform fn_exigir_operador();
  select r.situacao into v_situacao
    from remessa_adicional a join remessa r on r.id = a.remessa_id
   where a.id = p_adicional
     for update of r;
  if v_situacao is null then
    raise exception 'Ouro adicional não encontrado.';
  end if;
  if v_situacao <> 'montada' then
    raise exception 'A remessa já está %: o ouro adicional só muda enquanto ela está montada.', v_situacao;
  end if;
  delete from remessa_adicional where id = p_adicional;
end;
$$;

revoke execute on function fn_remessa_remover_adicional(uuid) from public, anon;
grant execute on function fn_remessa_remover_adicional(uuid) to authenticated, service_role;

comment on function fn_remessa_adicionar(uuid, text, smallint, numeric) is
  'Acrescenta ouro adicional (sem NF) a uma remessa montada (9085).';
comment on function fn_remessa_remover_adicional(uuid) is
  'Tira um ouro adicional de uma remessa montada (9085).';
