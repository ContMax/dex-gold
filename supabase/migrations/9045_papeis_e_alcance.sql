-- =====================================================================
-- Portal Financeiro — BPO Dex Gold
-- 9045_papeis_e_alcance.sql — o que cada um dos quatro papéis pode fazer
--
-- Faixa 9000–9999: território do cliente.
-- =====================================================================
--
-- Decidido com o usuário (22/10/2026). Depende da 9044 (valores do enum),
-- aplicada antes, em transação própria.
--
--   papel        financeiro          Cadastros   demandas (9046)
--   admin        grava tudo          sim         todas
--   operador     grava tudo          não         todas
--   dono         só lê               não         as das empresas dele
--   funcionario  nada                não         as dele
--
-- Como:
--   · pode_operar() / pode_supervisionar() voltam a incluir o operador. ⚠ É
--     a inversão da 9039: lá operador era só leitura; agora ele escreve.
--     Cadastros já eram guardados por is_admin() (entidade, conta, categoria,
--     centro_custo, parametro, teor, fornecedor, cliente) e continuam só
--     admin. Cotação do ouro também é Cadastro: as policies dela passam a
--     is_admin().
--   · pode_consultar() — a leitura de todo o financeiro — passa a ser
--     admin, operador e dono. Funcionário não lê nada do financeiro.
--   · fn_pode_ler(): leitura dentro de RPC security definer. Os RPCs de
--     leitura (fn_parametro, fn_cotacao, fn_lacunas_nf, fn_projecao_caixa,
--     fn_acumulado_mes) filtravam por fn_pode_executar(), que é de quem
--     escreve: o dono receberia vazio, sem erro. Corpos copiados de produção
--     (22/10/2026), só a guarda muda.
--   · usuario_entidade: o alcance de dono e funcionário — a quais empresas e
--     PFs o login está ligado. Admin e operador não precisam de linha.
--     Hoje só a tabela entidade (o seletor e a marca do cabeçalho) e as
--     demandas (9046) olham para ela. O dono lê o financeiro inteiro por
--     pode_consultar(), que é o combinado (os donos veem as 4 entidades). Se
--     um dia um dono tiver de ver só parte, as policies _sel das tabelas com
--     entidade_id passam a fn_pode_ver_entidade(entidade_id).
--   · Login novo (trigger da 9038) e default da coluna: funcionario, o papel
--     que não vê nada. Com o operador escrevendo, login novo não pode mais
--     nascer operador.
--   · Não deixar o portal sem administrador: trigger recusa tirar ou
--     desativar o último admin ativo.
--   · fn_usuarios(): a lista para Cadastros → Usuários (e-mail vem de
--     auth.users, que a API não expõe). Só admin.
--   · bpo@contmaxcontabilidade.com.br passa de admin a operador — não aqui:
--     pela aba Usuários, depois que o front novo subir. Com o front antigo,
--     operador ainda cai só no Dashboard.
-- =====================================================================

-- ---------------------------------------------------------------------
-- 1. As guardas de papel
-- ---------------------------------------------------------------------

create or replace function pode_operar()
returns boolean
language sql
stable
security definer
set search_path = public, pg_temp
as $$
  select coalesce(fn_papel_atual() in ('admin', 'operador'), false);
$$;

create or replace function pode_supervisionar()
returns boolean
language sql
stable
security definer
set search_path = public, pg_temp
as $$
  select coalesce(fn_papel_atual() in ('admin', 'operador'), false);
$$;

create or replace function pode_consultar()
returns boolean
language sql
stable
security definer
set search_path = public, pg_temp
as $$
  select coalesce(fn_papel_atual() in ('admin', 'operador', 'dono'), false);
$$;

-- Mesmo molde de fn_pode_executar() (9020): leitura de quem consulta, de
-- service_role ou do próprio banco (sem JWT). Só chamada de dentro de
-- funções security definer.
create or replace function fn_pode_ler()
returns boolean
language sql
stable
set search_path = public, pg_temp
as $$
  select pode_consultar()
      or coalesce(auth.jwt() ->> 'role', '') in ('', 'service_role');
$$;

revoke execute on function fn_pode_ler() from public, anon, authenticated;

-- ---------------------------------------------------------------------
-- 2. Cotação do ouro é Cadastro: só admin grava
-- ---------------------------------------------------------------------

drop policy if exists cotacao_ins on cotacao;
drop policy if exists cotacao_upd on cotacao;
drop policy if exists cotacao_del on cotacao;
create policy cotacao_ins on cotacao for insert with check (is_admin());
create policy cotacao_upd on cotacao for update using (is_admin()) with check (is_admin());
create policy cotacao_del on cotacao for delete using (is_admin());

-- ---------------------------------------------------------------------
-- 3. RPCs de leitura: fn_pode_executar() → fn_pode_ler()
-- ---------------------------------------------------------------------

create or replace function fn_parametro(p_chave text, p_data date default current_date)
returns numeric
language sql
stable
security definer
set search_path = public, pg_temp
as $$
  select p.valor
  from parametro p
  where fn_pode_ler()
    and p.chave = p_chave
    and p.vigencia_ini <= p_data
    and (p.vigencia_fim is null or p.vigencia_fim >= p_data)
  order by p.vigencia_ini desc
  limit 1;
$$;

create or replace function fn_cotacao(p_metal metal, p_data date)
returns numeric
language sql
stable
security definer
set search_path = public, pg_temp
as $$
  select c.valor_grama_fina
  from cotacao c
  where fn_pode_ler()
    and c.metal = p_metal and c.data <= p_data
  order by c.data desc
  limit 1;
$$;

create or replace function fn_lacunas_nf(p_entidade uuid, p_competencia date)
returns table(nf_de bigint, nf_ate bigint, faltando integer)
language sql
stable
security definer
set search_path = public, pg_temp
as $$
  with seq as (
    select nf_entrada::bigint as nf,
           lead(nf_entrada::bigint) over (order by nf_entrada::bigint) as prox
    from compra
    where fn_pode_ler()
      and entidade_id = p_entidade
      and competencia = p_competencia
      and situacao <> 'cancelada'
      and nf_entrada is not null
  )
  select nf, prox, (prox - nf - 1)::integer
  from seq
  where prox is not null and prox - nf > 1;
$$;

-- Continua ignorando título já vencido (bug conhecido, ver CLAUDE.md).
create or replace function fn_projecao_caixa(p_entidade uuid, p_dias integer default 90)
returns table(data date, entradas numeric, saidas numeric, resultado_dia numeric, saldo_projetado numeric)
language sql
stable
security definer
set search_path = public, pg_temp
as $$
  with saldo_hoje as (
    select coalesce(sum(saldo_sistema), 0) as s
    from vw_saldo_conta where entidade_id = p_entidade
  ),
  dias as (
    select generate_series(current_date, current_date + p_dias, '1 day')::date as d
  ),
  mov as (
    select f.data as d,
           sum(case when f.valor > 0 then f.valor else 0 end)  as ent,
           sum(case when f.valor < 0 then -f.valor else 0 end) as sai
    from vw_fluxo_caixa f
    where f.entidade_id = p_entidade
      and f.tipo = 'previsto'
      and f.data between current_date and current_date + p_dias
    group by f.data
  )
  select
    dias.d,
    coalesce(mov.ent, 0),
    coalesce(mov.sai, 0),
    coalesce(mov.ent, 0) - coalesce(mov.sai, 0),
    (select s from saldo_hoje)
      + sum(coalesce(mov.ent, 0) - coalesce(mov.sai, 0)) over (order by dias.d)
  from dias
  left join mov on mov.d = dias.d
  where fn_pode_ler()
  order by dias.d;
$$;

create or replace function fn_acumulado_mes(p_entidade_id uuid, p_pessoa_id uuid, p_data date, p_excluir_compra uuid default null)
returns numeric
language sql
stable
security definer
set search_path = public, pg_temp
as $$
  select coalesce(sum(c.valor_pago), 0)
  from compra c
  where fn_pode_ler()
    and c.entidade_id = p_entidade_id
    and c.pessoa_id = p_pessoa_id
    and c.competencia = date_trunc('month', p_data)::date
    and c.situacao <> 'cancelada'
    and (p_excluir_compra is null or c.id <> p_excluir_compra);
$$;

-- ---------------------------------------------------------------------
-- 4. Alcance: usuario_entidade
-- ---------------------------------------------------------------------

create table usuario_entidade (
  usuario_id  uuid not null references usuario(id) on delete cascade,
  entidade_id uuid not null references entidade(id) on delete cascade,
  created_at  timestamptz not null default now(),
  primary key (usuario_id, entidade_id)
);

comment on table usuario_entidade is
  'A quais empresas/PFs um login dono ou funcionario está ligado (9045). Admin e operador veem tudo sem linha aqui.';

create index usuario_entidade_entidade_idx on usuario_entidade (entidade_id);

alter table usuario_entidade enable row level security;

create policy usuario_entidade_sel on usuario_entidade for select
  using (usuario_id = auth.uid() or pode_operar());
create policy usuario_entidade_ins on usuario_entidade for insert with check (is_admin());
create policy usuario_entidade_del on usuario_entidade for delete using (is_admin());

create or replace function fn_pode_ver_entidade(p_entidade uuid)
returns boolean
language sql
stable
security definer
set search_path = public, pg_temp
as $$
  select coalesce(fn_papel_atual() in ('admin', 'operador'), false)
      or exists (
        select 1
        from usuario_entidade ue
        join usuario u on u.id = ue.usuario_id and u.ativo
        where ue.usuario_id = auth.uid() and ue.entidade_id = p_entidade
      );
$$;

revoke execute on function fn_pode_ver_entidade(uuid) from public;
grant execute on function fn_pode_ver_entidade(uuid) to authenticated, service_role;

-- O funcionário enxerga a(s) empresa(s) dele — o seletor e a marca do
-- cabeçalho dependem disso.
drop policy if exists entidade_sel on entidade;
create policy entidade_sel on entidade for select
  using (pode_consultar() or fn_pode_ver_entidade(id));

-- ---------------------------------------------------------------------
-- 5. Login novo nasce funcionario
-- ---------------------------------------------------------------------

alter table usuario alter column papel set default 'funcionario';

create or replace function fn_usuario_de_login()
returns trigger
language plpgsql
security definer
set search_path = public, pg_temp
as $$
begin
  insert into usuario (id, nome, papel, ativo)
  values (
    new.id,
    coalesce(nullif(btrim(new.raw_user_meta_data ->> 'nome'), ''), split_part(new.email, '@', 1), new.id::text),
    'funcionario',
    true
  )
  on conflict (id) do nothing;
  return new;
end;
$$;

revoke execute on function fn_usuario_de_login() from public, anon, authenticated;

-- ---------------------------------------------------------------------
-- 6. Nunca ficar sem administrador
-- ---------------------------------------------------------------------

create or replace function fn_trg_usuario_ultimo_admin()
returns trigger
language plpgsql
security definer
set search_path = public, pg_temp
as $$
begin
  if old.papel = 'admin' and old.ativo
     and (tg_op = 'DELETE' or new.papel <> 'admin' or not new.ativo)
     and not exists (select 1 from usuario u where u.id <> old.id and u.papel = 'admin' and u.ativo) then
    raise exception 'Este é o último administrador ativo do portal: promova outro antes.';
  end if;
  return coalesce(new, old);
end;
$$;

revoke execute on function fn_trg_usuario_ultimo_admin() from public, anon, authenticated;

create trigger usuario_ultimo_admin
  before update of papel, ativo or delete on usuario
  for each row execute function fn_trg_usuario_ultimo_admin();

-- ---------------------------------------------------------------------
-- 7. Lista de usuários para Cadastros → Usuários
-- ---------------------------------------------------------------------

create or replace function fn_usuarios()
returns table(id uuid, nome text, email text, papel papel_usuario, ativo boolean, ultimo_acesso timestamptz, entidades uuid[])
language plpgsql
stable
security definer
set search_path = public, pg_temp
as $$
begin
  if not is_admin() then
    raise exception 'Só administrador vê a lista de usuários.' using errcode = 'insufficient_privilege';
  end if;
  return query
    select u.id, u.nome, a.email::text, u.papel, u.ativo, a.last_sign_in_at,
           coalesce(array_agg(ue.entidade_id order by ue.entidade_id) filter (where ue.entidade_id is not null), '{}')
    from usuario u
    join auth.users a on a.id = u.id
    left join usuario_entidade ue on ue.usuario_id = u.id
    group by u.id, a.email, a.last_sign_in_at
    order by u.ativo desc, u.nome;
end;
$$;

revoke execute on function fn_usuarios() from public, anon;
grant execute on function fn_usuarios() to authenticated, service_role;
