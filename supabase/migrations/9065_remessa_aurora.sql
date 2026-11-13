-- =====================================================================
-- Portal Financeiro — BPO Dex Gold
-- 9065_remessa_aurora.sql — arquivos da compra e histórico de remessas
--
-- Faixa 9000–9999: território do cliente.
-- =====================================================================
--
-- Quando vende o ouro à Aurora, a Dex manda, além da planilha, um .zip com uma
-- pasta por compra: foto do documento do cliente (frente e verso, às vezes em
-- dois arquivos), foto(s) da balança, a Nota Fiscal e o comprovante de
-- pagamento. Até aqui o portal só montava o zip das DANFEs.
--
--   · Arquivos: tabela `documento` (0002, nunca usada pelo front) — tipos
--     identidade, foto_balanca, danfe_entrada (NF enviada à mão; sem ela, a
--     DANFE vem do Bling) e comprovante_pagamento. Bucket privado `remessa`,
--     caminho "{compra_id}/{uuid}-{nome}", PNG/JPG/PDF até 20 MB.
--   · Quem anexa: ContMax (pode_operar) e o FUNCIONÁRIO da empresa da compra
--     (usuario_entidade) — decisão de 13/11/2026: a foto é tirada no balcão.
--     O funcionário não lê compra (financeiro); vê a lista pela
--     fn_remessa_pendencias, sem valor. Remove só o que ele mesmo enviou.
--     Dono lê (pode_consultar), não anexa.
--   · Pendência: fn_compra_faltando — Documento, Balança, Nota Fiscal (sem
--     arquivo e sem chave para buscar no Bling) e Comprovante. Não usa
--     vw_dossie.completo, que exige também a ficha cadastral.
--   · Histórico: remessa + remessa_compra, gravados só por
--     fn_registrar_remessa, que também marca as compras como enviadas
--     (decisão de 13/11/2026: gerar a remessa = enviado).
-- =====================================================================

-- ---------------------------------------------------------------------
-- 1. documento: nome original e caminho preso à compra
-- ---------------------------------------------------------------------

alter table documento add column if not exists nome text;
alter table documento alter column enviado_por set default auth.uid();
alter table documento
  add constraint documento_caminho_da_compra check (storage_path like compra_id::text || '/%');

-- ---------------------------------------------------------------------
-- 2. Quem anexa / quem vê
-- ---------------------------------------------------------------------

create or replace function fn_pode_anexar_compra(p_compra uuid)
returns boolean
language sql
stable
security definer
set search_path = public, pg_temp
as $$
  select pode_operar()
      or (coalesce(fn_papel_atual() = 'funcionario', false)
          and exists (select 1 from compra c where c.id = p_compra and fn_pode_ver_entidade(c.entidade_id)));
$$;

revoke execute on function fn_pode_anexar_compra(uuid) from public;
grant execute on function fn_pode_anexar_compra(uuid) to authenticated, service_role;

-- Storage: o primeiro segmento do caminho é o id da compra. Caminho que não
-- começa por uuid é recusado, sem erro de conversão.
create or replace function fn_pode_anexar_caminho(p_caminho text)
returns boolean
language sql
stable
security definer
set search_path = public, pg_temp
as $$
  select case
    when split_part(p_caminho, '/', 1) ~ '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$'
      then fn_pode_anexar_compra(split_part(p_caminho, '/', 1)::uuid)
    else false
  end;
$$;

revoke execute on function fn_pode_anexar_caminho(text) from public;
grant execute on function fn_pode_anexar_caminho(text) to authenticated, service_role;

-- As policies de 0005/9045 (sel = pode_consultar, ins/upd = pode_operar,
-- del = pode_supervisionar) continuam; estas somam o funcionário.
create policy documento_sel_func on documento for select to authenticated
  using (fn_pode_anexar_compra(compra_id));
create policy documento_ins_func on documento for insert to authenticated
  with check (fn_pode_anexar_compra(compra_id) and enviado_por = auth.uid());
create policy documento_del_func on documento for delete to authenticated
  using (fn_pode_anexar_compra(compra_id) and enviado_por = auth.uid());

-- ---------------------------------------------------------------------
-- 3. Bucket `remessa`
-- ---------------------------------------------------------------------

insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('remessa', 'remessa', false, 20971520, array['image/png', 'image/jpeg', 'application/pdf'])
on conflict (id) do update
  set file_size_limit = excluded.file_size_limit, allowed_mime_types = excluded.allowed_mime_types;

create policy remessa_sel on storage.objects
  for select to authenticated
  using (bucket_id = 'remessa' and (pode_consultar() or fn_pode_anexar_caminho(name)));

create policy remessa_ins on storage.objects
  for insert to authenticated
  with check (bucket_id = 'remessa' and fn_pode_anexar_caminho(name));

create policy remessa_del on storage.objects
  for delete to authenticated
  using (bucket_id = 'remessa' and fn_pode_anexar_caminho(name) and (owner_id = auth.uid()::text or pode_operar()));

-- ---------------------------------------------------------------------
-- 4. O que falta em cada compra
-- ---------------------------------------------------------------------

create or replace function fn_compra_faltando(p_compra uuid)
returns text[]
language sql
stable
security definer
set search_path = public, pg_temp
as $$
  select array_remove(array[
    case when not exists (select 1 from documento d where d.compra_id = c.id and d.tipo = 'identidade') then 'Documento' end,
    case when not exists (select 1 from documento d where d.compra_id = c.id and d.tipo = 'foto_balanca') then 'Balança' end,
    case when c.nf_entrada_chave is null
          and not exists (select 1 from documento d where d.compra_id = c.id and d.tipo = 'danfe_entrada') then 'Nota Fiscal' end,
    case when not exists (select 1 from documento d where d.compra_id = c.id and d.tipo = 'comprovante_pagamento') then 'Comprovante' end
  ], null)
  from compra c
  where c.id = p_compra;
$$;

revoke execute on function fn_compra_faltando(uuid) from public, anon, authenticated;

-- ---------------------------------------------------------------------
-- 5. Histórico
-- ---------------------------------------------------------------------

create table remessa (
  id          uuid primary key default gen_random_uuid(),
  entidade_id uuid not null references entidade (id),
  numero      integer not null,
  criada_em   timestamptz not null default now(),
  criada_por  uuid references usuario (id) default auth.uid(),
  observacao  text,
  unique (entidade_id, numero)
);

create table remessa_compra (
  remessa_id uuid not null references remessa (id) on delete cascade,
  compra_id  uuid not null references compra (id) on delete restrict,
  faltando   text[] not null default '{}',
  primary key (remessa_id, compra_id)
);

create index remessa_compra_compra_idx on remessa_compra (compra_id);

alter table remessa enable row level security;
alter table remessa_compra enable row level security;

-- Só leitura pela API; grava-se pela fn_registrar_remessa.
create policy remessa_sel on remessa for select to authenticated using (pode_consultar());
create policy remessa_compra_sel on remessa_compra for select to authenticated using (pode_consultar());

-- ---------------------------------------------------------------------
-- 6. Lista de pendências (ContMax, dono e funcionário da empresa)
-- ---------------------------------------------------------------------
-- Sem valor: o funcionário não vê o financeiro. Com p_compras, ignora o
-- período (o zip pede as compras escolhidas).

create or replace function fn_remessa_pendencias(
  p_entidade uuid,
  p_de       date default null,
  p_ate      date default null,
  p_compras  uuid[] default null
)
returns table (
  compra_id     uuid,
  data          date,
  pessoa_nome   text,
  nf_entrada    text,
  tem_chave     boolean,
  enviado       boolean,
  documentos    integer,
  balanca       integer,
  notas         integer,
  comprovantes  integer,
  faltando      text[],
  ultima_remessa integer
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
         (select max(r.numero) from remessa_compra rc join remessa r on r.id = rc.remessa_id where rc.compra_id = c.id)
  from compra c
  left join pessoa p on p.id = c.pessoa_id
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

-- Histórico para a tela: nº, quando, quem, quantas e quantas incompletas.
create or replace function fn_remessas(p_entidade uuid)
returns table (
  id           uuid,
  numero       integer,
  criada_em    timestamptz,
  criada_por   text,
  compras      uuid[],
  incompletas  integer
)
language sql
stable
security definer
set search_path = public, pg_temp
as $$
  select r.id, r.numero, r.criada_em, u.nome,
         array_agg(rc.compra_id order by rc.compra_id),
         count(*) filter (where cardinality(rc.faltando) > 0)::int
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
-- 7. Registrar a remessa (e marcar enviadas)
-- ---------------------------------------------------------------------

create or replace function fn_registrar_remessa(p_entidade uuid, p_compras uuid[])
returns integer
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_id     uuid;
  v_numero integer;
  v_fora   integer;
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
  select coalesce(max(numero), 0) + 1 into v_numero from remessa where entidade_id = p_entidade;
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
-- Verificação: desfeita pelo rollback do sub-bloco.
-- ---------------------------------------------------------------------
do $$
declare
  v_ent  uuid;
  r1     record;
  r2     record;
  v_falt text[];
  v_num  integer;
begin
  begin
    insert into entidade (tipo, nome) values ('pj', '__verificacao_9065__') returning id into v_ent;
    insert into conta (entidade_id, nome, saldo_inicial, data_inicial)
      values (v_ent, 'Conta teste', 0, current_date - 10);
    select * into r1 from fn_importar_compra_nfe(v_ent, '{"documento": "99.888.777/0001-55", "nome": "Vendedora Teste 9065"}',
      jsonb_build_object('data', current_date, 'valor_pago', 900, 'forma_pagamento', 'pix',
                         'nf_entrada', '650', 'nf_entrada_chave', '43261199999999000191550010000006501000006509', 'peso_bruto_g', 2.5));
    select * into r2 from fn_importar_compra_nfe(v_ent, '{"documento": "99.888.777/0001-55"}',
      jsonb_build_object('data', current_date, 'valor_pago', 800, 'forma_pagamento', 'pix',
                         'nf_entrada', '651', 'peso_bruto_g', 2));

    v_falt := fn_compra_faltando(r1.compra_id);
    if v_falt <> array['Documento', 'Balança', 'Comprovante'] then
      raise exception 'faltando com chave: %', v_falt;
    end if;
    v_falt := fn_compra_faltando(r2.compra_id);
    if v_falt <> array['Documento', 'Balança', 'Nota Fiscal', 'Comprovante'] then
      raise exception 'faltando sem chave: %', v_falt;
    end if;

    insert into documento (compra_id, tipo, storage_path, nome)
      values (r1.compra_id, 'identidade', r1.compra_id || '/a-frente.jpg', 'frente.jpg'),
             (r1.compra_id, 'identidade', r1.compra_id || '/b-verso.jpg', 'verso.jpg'),
             (r1.compra_id, 'foto_balanca', r1.compra_id || '/c.png', 'balanca.png'),
             (r1.compra_id, 'comprovante_pagamento', r1.compra_id || '/d.pdf', 'pix.pdf');
    if cardinality(fn_compra_faltando(r1.compra_id)) <> 0 then
      raise exception 'compra completa ainda com pendência';
    end if;

    begin
      insert into documento (compra_id, tipo, storage_path) values (r1.compra_id, 'outro', r2.compra_id || '/x.pdf');
      raise exception 'aceitou caminho de outra compra';
    exception when check_violation then null;
    end;

    v_num := fn_registrar_remessa(v_ent, array[r1.compra_id, r2.compra_id]);
    if v_num <> 1 then raise exception 'primeira remessa com nº %', v_num; end if;
    if exists (select 1 from compra where id in (r1.compra_id, r2.compra_id) and not enviado) then
      raise exception 'remessa não marcou enviadas';
    end if;
    if (select faltando from remessa_compra rc join remessa r on r.id = rc.remessa_id
         where r.entidade_id = v_ent and rc.compra_id = r2.compra_id) <> array['Documento', 'Balança', 'Nota Fiscal', 'Comprovante'] then
      raise exception 'histórico sem a pendência';
    end if;
    if fn_registrar_remessa(v_ent, array[r1.compra_id]) <> 2 then
      raise exception 'numeração da segunda remessa';
    end if;
    if (select count(*) from fn_remessa_pendencias(v_ent)) <> 2
       or (select ultima_remessa from fn_remessa_pendencias(v_ent, null, null, array[r1.compra_id])) <> 2 then
      raise exception 'fn_remessa_pendencias';
    end if;

    -- Cancelada não entra em remessa (e 9062 tira o enviado).
    update compra set situacao = 'cancelada', cancelada_motivo = 'teste 9065' where id = r2.compra_id;
    begin
      perform fn_registrar_remessa(v_ent, array[r2.compra_id]);
      raise exception 'aceitou compra cancelada';
    exception when raise_exception then
      if sqlerrm not like 'Remessa com %' then raise; end if;
    end;

    -- Login sem papel (uid qualquer): não anexa nem registra.
    perform set_config('request.jwt.claims', json_build_object('sub', gen_random_uuid(), 'role', 'authenticated')::text, true);
    if fn_pode_anexar_compra(r1.compra_id) or fn_pode_anexar_caminho(r1.compra_id || '/x.pdf') then
      raise exception 'login sem papel pode anexar';
    end if;
    if (select count(*) from fn_remessa_pendencias(v_ent)) <> 0 then
      raise exception 'login sem papel vê pendências';
    end if;
    begin
      perform fn_registrar_remessa(v_ent, array[r1.compra_id]);
      raise exception 'login sem papel registrou remessa';
    exception when insufficient_privilege then null;
    end;
    perform set_config('request.jwt.claims', '', true);

    raise exception using errcode = 'P0001', message = '__ok_9065__';
  exception when others then
    perform set_config('request.jwt.claims', '', true);
    if sqlerrm <> '__ok_9065__' then raise; end if;
  end;
end $$;
