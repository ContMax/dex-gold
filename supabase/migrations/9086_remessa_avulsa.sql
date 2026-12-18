-- =====================================================================
-- Portal Financeiro — BPO Dex Gold
-- 9086_remessa_avulsa.sql — remessa avulsa (base de validação)
--
-- Faixa 9000–9999: território do cliente.
-- =====================================================================
--
-- Pedido do usuário (18/12/2026): dentro de Remessas, ao lado do histórico,
-- uma "Remessa avulsa" só para validação — gramas brutas por teor de ouro,
-- ouro puro pela tabela do sistema (calculo-ouro-puro), gravada com um nome
-- para servir de base (ex.: conferir o "LEVANTAMENTO FÁBRICA").
--
-- A avulsa NÃO toca em compra, "Enviado", numeração de remessa, ZIP nem
-- planilha da Aurora. É só uma conta salva, por empresa.
--
-- 1. remessa_avulsa + remessa_avulsa_item (uma linha por teor; pureza
--    copiada de teor.pureza ao gravar; só teor de ouro).
-- 2. fn_salvar_remessa_avulsa (cria/atualiza, troca os itens) e
--    fn_excluir_remessa_avulsa: só admin/operador.
-- Leitura pelas tabelas (policy pode_consultar()).
-- =====================================================================

create table if not exists remessa_avulsa (
  id             uuid primary key default gen_random_uuid(),
  entidade_id    uuid not null references entidade (id) on delete restrict,
  nome           text not null check (btrim(nome) <> ''),
  observacao     text,
  criado_por     uuid default auth.uid(),
  criado_em      timestamptz not null default now(),
  atualizado_em  timestamptz not null default now()
);

create index if not exists remessa_avulsa_entidade_idx on remessa_avulsa (entidade_id);

create table if not exists remessa_avulsa_item (
  avulsa_id      uuid not null references remessa_avulsa (id) on delete cascade,
  teor_id        smallint not null references teor (id) on delete restrict,
  gramas_brutas  numeric(10,3) not null check (gramas_brutas > 0),
  pureza         numeric(6,5) not null,
  gramas_finas   numeric(12,4) generated always as (round(gramas_brutas * pureza, 4)) stored,
  primary key (avulsa_id, teor_id)
);

create index if not exists remessa_avulsa_item_teor_idx on remessa_avulsa_item (teor_id);

comment on table remessa_avulsa is
  'Remessa avulsa: base de validação com gramas por teor de ouro, gravada com um nome (9086). Não toca em compra, enviado, numeração nem Aurora.';
comment on table remessa_avulsa_item is
  'Gramas brutas de um teor de ouro numa remessa avulsa; pureza copiada de teor.pureza ao gravar (9086).';

alter table remessa_avulsa enable row level security;
alter table remessa_avulsa_item enable row level security;

drop policy if exists remessa_avulsa_sel on remessa_avulsa;
create policy remessa_avulsa_sel on remessa_avulsa for select using (pode_consultar());
drop policy if exists remessa_avulsa_item_sel on remessa_avulsa_item;
create policy remessa_avulsa_item_sel on remessa_avulsa_item for select using (pode_consultar());

revoke all on remessa_avulsa, remessa_avulsa_item from anon;
grant select on remessa_avulsa, remessa_avulsa_item to authenticated;
grant all on remessa_avulsa, remessa_avulsa_item to service_role;

-- ---------------------------------------------------------------------
-- Salvar: p_id null cria; com id, atualiza e troca os itens.
-- p_itens = [{teor_id, gramas}]; gramas <= 0 é ignorado.
-- ---------------------------------------------------------------------
create or replace function fn_salvar_remessa_avulsa(
  p_id uuid,
  p_entidade uuid,
  p_nome text,
  p_itens jsonb,
  p_observacao text default null
)
returns uuid
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_id     uuid := p_id;
  v_item   jsonb;
  v_teor   smallint;
  v_gramas numeric;
  v_metal  text;
  v_rotulo text;
  v_pureza numeric;
  v_qtd    int := 0;
begin
  perform fn_exigir_operador();
  if nullif(btrim(p_nome), '') is null then
    raise exception 'Dê um nome à remessa avulsa.';
  end if;
  if p_itens is null or jsonb_typeof(p_itens) <> 'array' then
    raise exception 'Itens da remessa avulsa inválidos.';
  end if;

  if v_id is null then
    if not exists (select 1 from entidade where id = p_entidade) then
      raise exception 'Empresa não encontrada.';
    end if;
    insert into remessa_avulsa (entidade_id, nome, observacao)
      values (p_entidade, regexp_replace(btrim(p_nome), '\s+', ' ', 'g'), nullif(btrim(p_observacao), ''))
      returning id into v_id;
  else
    update remessa_avulsa
       set nome = regexp_replace(btrim(p_nome), '\s+', ' ', 'g'),
           observacao = nullif(btrim(p_observacao), ''),
           atualizado_em = now()
     where id = v_id;
    if not found then
      raise exception 'Remessa avulsa não encontrada.';
    end if;
    delete from remessa_avulsa_item where avulsa_id = v_id;
  end if;

  for v_item in select * from jsonb_array_elements(p_itens) loop
    v_teor := (v_item->>'teor_id')::smallint;
    v_gramas := round(coalesce((v_item->>'gramas')::numeric, 0), 3);
    continue when v_gramas <= 0;
    select metal::text, rotulo, pureza into v_metal, v_rotulo, v_pureza from teor where id = v_teor;
    if v_metal is null then
      raise exception 'Teor inválido na remessa avulsa.';
    end if;
    if v_metal <> 'ouro' then
      raise exception 'A remessa avulsa é só de ouro: % não entra.', v_rotulo;
    end if;
    insert into remessa_avulsa_item (avulsa_id, teor_id, gramas_brutas, pureza)
      values (v_id, v_teor, v_gramas, v_pureza)
      on conflict (avulsa_id, teor_id) do update
        set gramas_brutas = remessa_avulsa_item.gramas_brutas + excluded.gramas_brutas;
    v_qtd := v_qtd + 1;
  end loop;

  if v_qtd = 0 then
    raise exception 'Informe as gramas de pelo menos um teor.';
  end if;
  return v_id;
end;
$$;

revoke execute on function fn_salvar_remessa_avulsa(uuid, uuid, text, jsonb, text) from public, anon;
grant execute on function fn_salvar_remessa_avulsa(uuid, uuid, text, jsonb, text) to authenticated, service_role;

create or replace function fn_excluir_remessa_avulsa(p_id uuid)
returns void
language plpgsql
security definer
set search_path = public, pg_temp
as $$
begin
  perform fn_exigir_operador();
  delete from remessa_avulsa where id = p_id;
  if not found then
    raise exception 'Remessa avulsa não encontrada.';
  end if;
end;
$$;

revoke execute on function fn_excluir_remessa_avulsa(uuid) from public, anon;
grant execute on function fn_excluir_remessa_avulsa(uuid) to authenticated, service_role;

comment on function fn_salvar_remessa_avulsa(uuid, uuid, text, jsonb, text) is
  'Cria ou atualiza uma remessa avulsa (base de validação) e troca os itens por teor (9086).';
comment on function fn_excluir_remessa_avulsa(uuid) is
  'Exclui uma remessa avulsa e os itens dela (9086).';
