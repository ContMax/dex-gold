-- =====================================================================
-- Portal Financeiro — BPO Dex Gold
-- 9037_login_consulta.sql — login de consulta: lê tudo, não escreve nada
--
-- Faixa 9000–9999: território do cliente.
-- =====================================================================
--
-- O papel 'consulta' (9036) é do dono que acompanha o negócio pelo celular.
-- Decidido com o usuário: vê todas as empresas e PFs; não cria, não cadastra,
-- não importa, não concilia, não chama o Bling.
--
--   · pode_consultar(): usuário ativo com qualquer papel — consulta incluído.
--   · Toda policy de SELECT do schema public que exigia pode_operar() passa a
--     exigir pode_consultar(). Feito lendo pg_policies, para não depender de
--     uma lista escrita à mão (são as do loop da 0005 mais as de 9011, 9013 e
--     9016). usuario_sel e o storage não mudam.
--   · Escrita não muda: insert/update/delete continuam em pode_operar(),
--     pode_supervisionar() ou is_admin(), e as funções que escrevem continuam
--     em fn_exigir_operador(). O consulta fica de fora de todas — o banco
--     recusa, mesmo que a tela falhe.
--   · fn_painel_diario: vendas, entradas e saídas por dia (ou por mês, quando o
--     período passa de 62 dias), para o gráfico do Início do consulta.
--   · fn_cadastrar_usuario: liga um login que já existe em Authentication a um
--     papel, pelo e-mail. Roda no SQL Editor (sem JWT), com service_role ou por admin.
-- =====================================================================

create or replace function pode_consultar()
returns boolean
language sql
stable
security definer
set search_path = public, pg_temp
as $$
  select fn_papel_atual() is not null;
$$;

do $$
declare
  p record;
begin
  for p in
    select tablename, policyname
    from pg_policies
    where schemaname = 'public' and cmd = 'SELECT' and qual = 'pode_operar()'
  loop
    execute format('alter policy %I on public.%I using (pode_consultar())', p.policyname, p.tablename);
  end loop;
end $$;

-- ---------------------------------------------------------------------
-- Série do gráfico: vendas, entradas e saídas por dia (ou mês)
-- ---------------------------------------------------------------------
create or replace function fn_painel_diario(p_entidade uuid, p_de date default null, p_ate date default null)
returns table (dia date, vendas numeric, entradas numeric, saidas numeric)
language sql
stable
set search_path = public, pg_temp
as $$
  with lim as (
    select coalesce(p_de, (
             select least(
               (select min(v.data) from venda_balcao v where v.entidade_id = p_entidade),
               (select min(b.data) from baixa b join lancamento l on l.id = b.lancamento_id where l.entidade_id = p_entidade)
             )), current_date) as de,
           coalesce(p_ate, current_date) as ate
  ),
  cfg as (select de, ate, (ate - de) > 62 as mensal from lim),
  balde as (
    select case when cfg.mensal then date_trunc('month', d)::date else d::date end as dia
    from cfg, generate_series(cfg.de, cfg.ate, interval '1 day') d
    group by 1
  ),
  vend as (
    select case when cfg.mensal then date_trunc('month', v.data)::date else v.data end as dia, sum(v.total) as total
    from vw_venda_balcao v, cfg
    where v.entidade_id = p_entidade and v.situacao <> 'cancelada' and v.data between cfg.de and cfg.ate
    group by 1
  ),
  caixa as (
    select case when cfg.mensal then date_trunc('month', f.data)::date else f.data end as dia,
           sum(f.valor) filter (where f.natureza = 'receber') as entradas,
           -sum(f.valor) filter (where f.natureza = 'pagar') as saidas
    from vw_fluxo_caixa f, cfg
    where f.entidade_id = p_entidade and f.tipo = 'realizado' and coalesce(f.operacional, true)
      and f.data between cfg.de and cfg.ate
    group by 1
  )
  select b.dia, coalesce(v.total, 0), coalesce(c.entradas, 0), coalesce(c.saidas, 0)
  from balde b
  left join vend v on v.dia = b.dia
  left join caixa c on c.dia = b.dia
  order by b.dia;
$$;

revoke all on function fn_painel_diario(uuid, date, date) from public, anon;
grant execute on function fn_painel_diario(uuid, date, date) to authenticated, service_role;

-- ---------------------------------------------------------------------
-- Ligar um login (Authentication) a um papel
-- ---------------------------------------------------------------------
create or replace function fn_cadastrar_usuario(p_email text, p_nome text, p_papel papel_usuario)
returns uuid
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_id uuid;
begin
  if not (coalesce(auth.jwt() ->> 'role', '') in ('', 'service_role') or is_admin()) then
    raise exception 'Só administrador cadastra usuário.' using errcode = 'insufficient_privilege';
  end if;

  select u.id into v_id from auth.users u where lower(u.email) = lower(btrim(p_email));
  if v_id is null then
    raise exception 'Não existe login com o e-mail %. Crie antes em Authentication → Users → Add user.', p_email;
  end if;

  insert into usuario (id, nome, papel, ativo)
  values (v_id, coalesce(nullif(btrim(p_nome), ''), p_email), p_papel, true)
  on conflict (id) do update set nome = excluded.nome, papel = excluded.papel, ativo = true;

  return v_id;
end;
$$;

revoke all on function fn_cadastrar_usuario(text, text, papel_usuario) from public, anon;
grant execute on function fn_cadastrar_usuario(text, text, papel_usuario) to authenticated, service_role;

-- ---------------------------------------------------------------------
-- Verificação: um consulta de mentira lê e não escreve. Desfeita no fim.
-- ---------------------------------------------------------------------
do $$
declare
  v_uid   uuid := gen_random_uuid();
  v_ent   uuid;
  v_conta uuid;
  v_n     integer;
  v_ok    boolean;
begin
  if exists (select 1 from pg_policies where schemaname = 'public' and cmd = 'SELECT' and qual = 'pode_operar()') then
    raise exception '9037: sobrou policy de leitura em pode_operar()';
  end if;

  select id into v_ent from entidade order by created_at limit 1;
  select id into v_conta from conta where entidade_id = v_ent limit 1;
  if v_ent is null then
    raise notice '9037: sem entidade — teste do consulta pulado.';
    return;
  end if;

  begin
    insert into auth.users (id, email, aud, role) values (v_uid, '__consulta_9037__@teste.invalid', 'authenticated', 'authenticated');
    perform fn_cadastrar_usuario('__consulta_9037__@teste.invalid', 'Consulta de teste', 'consulta');

    perform set_config('request.jwt.claims', json_build_object('sub', v_uid, 'role', 'authenticated')::text, true);
    execute 'set local role authenticated';

    -- Lê
    if not pode_consultar() then raise exception 'consulta não passa em pode_consultar()'; end if;
    if pode_operar() then raise exception 'consulta passa em pode_operar()'; end if;
    select count(*) into v_n from entidade;
    if v_n = 0 then raise exception 'consulta não enxerga as entidades'; end if;
    perform * from fn_painel_periodo(v_ent);

    -- Não escreve
    v_ok := false;
    begin
      insert into categoria (codigo, nome, natureza) values ('9.9', 'x', 'pagar');
    exception when insufficient_privilege then v_ok := true;
    end;
    if not v_ok then raise exception 'consulta inseriu categoria'; end if;

    v_ok := false;
    begin
      insert into venda_balcao (entidade_id, data) values (v_ent, current_date);
    exception when insufficient_privilege then v_ok := true;
    end;
    if not v_ok then raise exception 'consulta inseriu venda'; end if;

    v_ok := false;
    begin
      perform fn_importar_venda_nfe(v_ent, null, '{}'::jsonb, '[{"descricao":"x","quantidade":1,"valor_unitario":1}]'::jsonb);
    exception when insufficient_privilege then v_ok := true;
    end;
    if not v_ok then raise exception 'consulta importou venda'; end if;

    if v_conta is not null then
      v_ok := false;
      begin
        perform fn_transferir(v_conta, v_conta, current_date, 1, null);
      exception when insufficient_privilege then v_ok := true;
      end;
      if not v_ok then raise exception 'consulta transferiu'; end if;
    end if;

    execute 'reset role';
    raise exception '__ok_9037__';
  exception when raise_exception then
    if sqlerrm <> '__ok_9037__' then raise; end if;
  end;
end $$;
