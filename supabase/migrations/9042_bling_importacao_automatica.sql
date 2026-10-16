-- =====================================================================
-- Portal Financeiro — BPO Dex Gold
-- 9042_bling_importacao_automatica.sql — a NF-e do Bling entra sozinha
--
-- Faixa 9000–9999: território do cliente.
-- =====================================================================
--
-- Até a 9041 a nota emitida no Bling só entrava quando alguém buscava o
-- período e clicava em Importar. Decidido em 16/10/2026: ela entra sozinha,
-- com os mesmos padrões da tela (compra = forma da nota ou PIX; venda = forma
-- e prazo da nota; refinaria = TED em 30 dias).
--
-- Dois caminhos levam a nota até aqui, e os dois passam pelo mesmo código
-- (supabase/functions/_shared/importarNota.ts):
--   · bling-webhook — o Bling avisa `invoice.created/updated` na hora;
--   · bling-sincronizar — varredura de hora em hora pelo pg_cron, para o que
--     o webhook perder (o Bling desliga o webhook depois de 3 dias falhando).
--
-- integracao.bling_nota é o registro de cada nota vista pelo automático: o
-- que foi feito com ela e por quê. É também a fila de nova tentativa.
--
-- fn_importar_compra_nfe é o par da fn_importar_venda_nfe (9032): o fluxo de
-- Nova compra numa função só — rascunho → fn_avaliar_compra → confirmada.
-- Compra com bloqueio (teto de isenção) fica em rascunho com os alertas,
-- esperando justificativa na tela. A confirmação roda num sub-bloco: se o
-- trigger recusar, o rascunho e os alertas não são desfeitos junto (o
-- gotcha do CLAUDE.md, aqui resolvido dentro do banco).
--
-- O agendamento lê a URL e o segredo do Vault (nomes abaixo). Sem eles, a
-- varredura não dispara — nada quebra. Configuração em CLAUDE.md, seção Bling.
-- =====================================================================

-- ---------------------------------------------------------------------
-- Registro das notas
-- ---------------------------------------------------------------------
alter table integracao.bling_conexao
  add column if not exists ultima_varredura_em timestamptz;

comment on column integracao.bling_conexao.ultima_varredura_em is
  'Fim da última varredura de notas (bling-sincronizar). A seguinte volta 3 dias antes disso.';

create table integracao.bling_nota (
  id               bigint generated always as identity primary key,
  entidade_id      uuid not null references integracao.bling_conexao (entidade_id),
  bling_id         bigint not null,
  tipo             smallint,
  numero           text,
  chave            text,
  origem           text not null,
  estado           text not null default 'pendente',
  mensagem         text,
  compra_id        uuid references public.compra (id) on delete set null,
  venda_balcao_id  uuid references public.venda_balcao (id) on delete set null,
  tentativas       integer not null default 0,
  recebida_em      timestamptz not null default now(),
  processada_em    timestamptz,

  constraint bling_nota_uk unique (entidade_id, bling_id),
  constraint bling_nota_origem check (origem in ('webhook', 'varredura')),
  constraint bling_nota_estado check (estado in ('pendente', 'importada', 'rascunho', 'ignorada', 'erro'))
);

create index bling_nota_recentes_idx on integracao.bling_nota (entidade_id, recebida_em desc);

comment on table integracao.bling_nota is
  'Cada NF-e que o automático do Bling viu: importada, em rascunho (bloqueio na compra), ignorada (com o motivo) ou com erro.';

alter table integracao.bling_nota enable row level security;

-- ---------------------------------------------------------------------
-- Compra a partir da NF-e de entrada
-- ---------------------------------------------------------------------
create or replace function fn_importar_compra_nfe(
  p_entidade uuid,
  p_vendedor jsonb,   -- {documento, nome, cep, logradouro, numero, complemento, bairro, cidade, uf}: CPF → pessoa, CNPJ → cliente
  p_compra   jsonb    -- {data, valor_pago, forma_pagamento, nf_entrada, nf_entrada_chave, peso_bruto_g, descricao_joias}
)
returns table (compra_id uuid, situacao text, mensagem text)
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_doc       text := nullif(regexp_replace(coalesce(p_vendedor ->> 'documento', ''), '\D', '', 'g'), '');
  v_pessoa    uuid;
  v_cliente   uuid;
  v_compra    uuid;
  v_bloqueios integer;
begin
  perform fn_exigir_operador();

  if v_doc is null or length(v_doc) not in (11, 14) then
    raise exception 'A nota não traz CPF nem CNPJ de quem vendeu.';
  end if;

  if length(v_doc) = 14 then
    v_cliente := fn_garantir_cliente(p_vendedor);
  else
    select p.id into v_pessoa from pessoa p where p.cpf = v_doc;
    if v_pessoa is null then
      insert into pessoa (cpf, nome, logradouro, numero, complemento, bairro, cidade, uf, cep)
      values (
        v_doc,
        coalesce(nullif(btrim(p_vendedor ->> 'nome'), ''), 'Pessoa ' || v_doc),
        nullif(p_vendedor ->> 'logradouro', ''),
        nullif(p_vendedor ->> 'numero', ''),
        nullif(p_vendedor ->> 'complemento', ''),
        nullif(p_vendedor ->> 'bairro', ''),
        nullif(p_vendedor ->> 'cidade', ''),
        nullif(upper(p_vendedor ->> 'uf'), ''),
        nullif(p_vendedor ->> 'cep', '')
      )
      returning id into v_pessoa;
    end if;
  end if;

  insert into compra (
    entidade_id, pessoa_id, cliente_id, data, valor_pago, forma_pagamento,
    nf_entrada, nf_entrada_chave, peso_bruto_g, descricao_joias, situacao, criado_por
  ) values (
    p_entidade,
    v_pessoa,
    v_cliente,
    (p_compra ->> 'data')::date,
    (p_compra ->> 'valor_pago')::numeric,
    coalesce(p_compra ->> 'forma_pagamento', 'pix')::forma_pagamento,
    nullif(p_compra ->> 'nf_entrada', ''),
    nullif(p_compra ->> 'nf_entrada_chave', ''),
    (p_compra ->> 'peso_bruto_g')::numeric,
    nullif(p_compra ->> 'descricao_joias', ''),
    'rascunho',
    auth.uid()
  )
  returning id into v_compra;

  v_bloqueios := fn_avaliar_compra(v_compra);
  if v_bloqueios > 0 then
    return query select v_compra, 'rascunho'::text, 'Bloqueada pelas regras da compra: falta justificativa em Compras.'::text;
    return;
  end if;

  begin
    update compra set situacao = 'confirmada' where id = v_compra;
  exception when others then
    return query select v_compra, 'rascunho'::text, sqlerrm;
    return;
  end;

  return query select v_compra, 'confirmada'::text, null::text;
end;
$$;

revoke all on function fn_importar_compra_nfe(uuid, jsonb, jsonb) from public, anon, authenticated;
grant execute on function fn_importar_compra_nfe(uuid, jsonb, jsonb) to service_role;

-- ---------------------------------------------------------------------
-- Funções das Edge Functions (só service_role)
-- ---------------------------------------------------------------------

-- Conexões para o webhook achar o app pela assinatura e a varredura saber
-- de onde começar. Sem token: o token continua só em fn_bling_credenciais.
create or replace function fn_bling_conexoes()
returns table (entidade_id uuid, chave text, conectado boolean, ultima_varredura_em timestamptz)
language sql
stable
security definer
set search_path = public, pg_temp
as $$
  select c.entidade_id, c.chave, c.refresh_token is not null, c.ultima_varredura_em
  from integracao.bling_conexao c;
$$;

-- Registra a nota como pendente. Devolve false se ela já foi resolvida
-- (importada ou em rascunho): evento repetido, nada a fazer.
create or replace function fn_bling_nota_receber(p_entidade uuid, p_bling_id bigint, p_origem text)
returns boolean
language plpgsql
security definer
set search_path = public, pg_temp
as $$
begin
  insert into integracao.bling_nota (entidade_id, bling_id, origem)
  values (p_entidade, p_bling_id, p_origem)
  on conflict (entidade_id, bling_id) do update
    set estado = 'pendente', origem = excluded.origem
    where integracao.bling_nota.estado not in ('importada', 'rascunho');
  return found;
end;
$$;

create or replace function fn_bling_nota_resultado(
  p_entidade  uuid,
  p_bling_id  bigint,
  p_estado    text,
  p_mensagem  text,
  p_tipo      smallint default null,
  p_numero    text default null,
  p_chave     text default null,
  p_compra    uuid default null,
  p_venda     uuid default null
)
returns void
language sql
security definer
set search_path = public, pg_temp
as $$
  update integracao.bling_nota n set
    estado          = p_estado,
    mensagem        = p_mensagem,
    tipo            = coalesce(p_tipo, n.tipo),
    numero          = coalesce(p_numero, n.numero),
    chave           = coalesce(p_chave, n.chave),
    compra_id       = coalesce(p_compra, n.compra_id),
    venda_balcao_id = coalesce(p_venda, n.venda_balcao_id),
    tentativas      = n.tentativas + 1,
    processada_em   = now()
  where n.entidade_id = p_entidade and n.bling_id = p_bling_id;
$$;

-- O que a varredura deve tentar de novo: pendente ou erro, até 5 vezes.
create or replace function fn_bling_notas_a_refazer(p_entidade uuid)
returns table (bling_id bigint)
language sql
stable
security definer
set search_path = public, pg_temp
as $$
  select n.bling_id from integracao.bling_nota n
  where n.entidade_id = p_entidade and n.estado in ('pendente', 'erro') and n.tentativas < 5
  order by n.recebida_em
  limit 100;
$$;

-- Estado das notas que a varredura achou no Bling, para pular as resolvidas.
create or replace function fn_bling_notas_estado(p_entidade uuid, p_ids bigint[])
returns table (bling_id bigint, estado text)
language sql
stable
security definer
set search_path = public, pg_temp
as $$
  select n.bling_id, n.estado from integracao.bling_nota n
  where n.entidade_id = p_entidade and n.bling_id = any (p_ids);
$$;

create or replace function fn_bling_varredura_feita(p_entidade uuid, p_ate timestamptz)
returns void
language sql
security definer
set search_path = public, pg_temp
as $$
  update integracao.bling_conexao set ultima_varredura_em = p_ate where entidade_id = p_entidade;
$$;

revoke all on function fn_bling_conexoes()                                                         from public, anon, authenticated;
revoke all on function fn_bling_nota_receber(uuid, bigint, text)                                   from public, anon, authenticated;
revoke all on function fn_bling_nota_resultado(uuid, bigint, text, text, smallint, text, text, uuid, uuid) from public, anon, authenticated;
revoke all on function fn_bling_notas_a_refazer(uuid)                                              from public, anon, authenticated;
revoke all on function fn_bling_notas_estado(uuid, bigint[])                                       from public, anon, authenticated;
revoke all on function fn_bling_varredura_feita(uuid, timestamptz)                                 from public, anon, authenticated;

grant execute on function fn_bling_conexoes()                                                         to service_role;
grant execute on function fn_bling_nota_receber(uuid, bigint, text)                                   to service_role;
grant execute on function fn_bling_nota_resultado(uuid, bigint, text, text, smallint, text, text, uuid, uuid) to service_role;
grant execute on function fn_bling_notas_a_refazer(uuid)                                              to service_role;
grant execute on function fn_bling_notas_estado(uuid, bigint[])                                       to service_role;
grant execute on function fn_bling_varredura_feita(uuid, timestamptz)                                 to service_role;

-- ---------------------------------------------------------------------
-- Função da tela: o que o automático fez, por empresa
-- ---------------------------------------------------------------------
create or replace function fn_bling_importacoes(p_entidade uuid, p_limite integer default 20)
returns table (
  bling_id            bigint,
  tipo                smallint,
  numero              text,
  origem              text,
  estado              text,
  mensagem            text,
  compra_id           uuid,
  venda_balcao_id     uuid,
  recebida_em         timestamptz,
  processada_em       timestamptz,
  ultima_varredura_em timestamptz
)
language sql
stable
security definer
set search_path = public, pg_temp
as $$
  select n.bling_id, n.tipo, n.numero, n.origem, n.estado, n.mensagem, n.compra_id, n.venda_balcao_id,
         n.recebida_em, n.processada_em, c.ultima_varredura_em
  from integracao.bling_conexao c
  left join lateral (
    select * from integracao.bling_nota x
    where x.entidade_id = c.entidade_id
    order by x.recebida_em desc
    limit least(greatest(p_limite, 1), 100)
  ) n on true
  where c.entidade_id = p_entidade and fn_pode_executar();
$$;

revoke all on function fn_bling_importacoes(uuid, integer) from public, anon;
grant execute on function fn_bling_importacoes(uuid, integer) to authenticated, service_role;

-- ---------------------------------------------------------------------
-- Varredura de hora em hora (pg_cron + pg_net)
-- ---------------------------------------------------------------------
create extension if not exists pg_cron with schema pg_catalog;
create extension if not exists pg_net with schema extensions;

-- Dispara a bling-sincronizar. URL e segredo vêm do Vault:
--   select vault.create_secret('https://<projeto>.supabase.co/functions/v1/bling-sincronizar', 'bling_sincronizar_url');
--   select vault.create_secret('<mesmo valor do secret BLING_CRON_SECRET>', 'bling_cron_secret');
-- Sem os dois, não dispara (devolve null).
create or replace function fn_bling_disparar_varredura()
returns bigint
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_url     text;
  v_segredo text;
begin
  select decrypted_secret into v_url     from vault.decrypted_secrets where name = 'bling_sincronizar_url';
  select decrypted_secret into v_segredo from vault.decrypted_secrets where name = 'bling_cron_secret';
  if v_url is null or v_segredo is null then
    return null;
  end if;
  return net.http_post(
    url                  := v_url,
    headers              := jsonb_build_object('Content-Type', 'application/json', 'x-cron-secret', v_segredo),
    body                 := '{}'::jsonb,
    timeout_milliseconds := 120000
  );
end;
$$;

revoke all on function fn_bling_disparar_varredura() from public, anon, authenticated;

select cron.unschedule(jobid) from cron.job where jobname = 'bling-sincronizar';
select cron.schedule('bling-sincronizar', '17 * * * *', 'select public.fn_bling_disparar_varredura()');

-- ---------------------------------------------------------------------
-- Verificação: desfeita pelo rollback do sub-bloco.
-- ---------------------------------------------------------------------
do $$
declare
  v_ent    uuid;
  v_chave  text := '43261099999999000191550010000004201000004207';
  r        record;
  v_n      integer;
begin
  begin
    insert into entidade (tipo, nome) values ('pj', '__verificacao_9042__') returning id into v_ent;
    insert into conta (entidade_id, nome, saldo_inicial, data_inicial) values (v_ent, 'Conta teste', 0, current_date - 10);
    insert into integracao.bling_conexao (entidade_id, chave) values (v_ent, 'VERIFICACAO_9042');

    -- vendedor PJ: sem regra de PF, confirma direto
    select * into r from fn_importar_compra_nfe(
      v_ent,
      '{"documento": "99.888.777/0001-44", "nome": "Vendedora Teste 9042", "uf": "rs"}',
      jsonb_build_object('data', current_date, 'valor_pago', 1200, 'forma_pagamento', 'pix',
                         'nf_entrada', '420', 'nf_entrada_chave', v_chave, 'peso_bruto_g', 3.5,
                         'descricao_joias', 'JOIAS DIVERSAS'));
    if r.situacao <> 'confirmada' then raise exception 'compra importada ficou % (%)', r.situacao, r.mensagem; end if;
    if (select situacao::text from compra where id = r.compra_id) <> 'confirmada' then
      raise exception 'compra importada não está confirmada na tabela';
    end if;
    select count(*) into v_n from lancamento where compra_id = r.compra_id;
    if v_n <> 1 then raise exception 'compra importada gerou % títulos', v_n; end if;

    -- mesma chave: recusada pelo índice da 9030
    begin
      perform fn_importar_compra_nfe(v_ent, '{"documento": "99888777000144"}',
        jsonb_build_object('data', current_date, 'valor_pago', 10, 'nf_entrada_chave', v_chave));
      raise exception 'chave duplicada foi aceita';
    exception when unique_violation then
      null;
    end;

    -- vendedor PF novo nasce em pessoa
    select * into r from fn_importar_compra_nfe(
      v_ent, '{"documento": "999.999.999-42", "nome": "Fulano 9042"}',
      jsonb_build_object('data', current_date, 'valor_pago', 50, 'nf_entrada', '421'));
    if not exists (select 1 from pessoa where cpf = '99999999942') then raise exception 'pessoa não foi cadastrada'; end if;
    if r.situacao not in ('confirmada', 'rascunho') then raise exception 'compra PF ficou %', r.situacao; end if;

    -- registro das notas: evento repetido de nota resolvida não reabre
    if not fn_bling_nota_receber(v_ent, 777, 'webhook') then raise exception 'nota nova não foi registrada'; end if;
    perform fn_bling_nota_resultado(v_ent, 777, 'importada', null, 0::smallint, '420', v_chave, r.compra_id, null);
    if fn_bling_nota_receber(v_ent, 777, 'varredura') then raise exception 'nota importada foi reaberta'; end if;
    if not fn_bling_nota_receber(v_ent, 778, 'webhook') then raise exception 'segunda nota não foi registrada'; end if;
    perform fn_bling_nota_resultado(v_ent, 778, 'erro', 'teste');
    if not exists (select 1 from fn_bling_notas_a_refazer(v_ent) where bling_id = 778) then
      raise exception 'nota com erro não volta para a fila';
    end if;
    if not exists (select 1 from cron.job where jobname = 'bling-sincronizar') then
      raise exception 'varredura não foi agendada';
    end if;

    if has_function_privilege('anon', 'fn_importar_compra_nfe(uuid, jsonb, jsonb)', 'execute')
       or has_function_privilege('authenticated', 'fn_importar_compra_nfe(uuid, jsonb, jsonb)', 'execute')
       or has_function_privilege('authenticated', 'fn_bling_nota_receber(uuid, bigint, text)', 'execute')
       or has_function_privilege('authenticated', 'fn_bling_disparar_varredura()', 'execute')
       or has_function_privilege('anon', 'fn_bling_importacoes(uuid, integer)', 'execute') then
      raise exception 'função do automático do Bling alcançável fora da service_role';
    end if;

    raise exception '__ok_9042__';
  exception when raise_exception then
    if sqlerrm <> '__ok_9042__' then
      raise;
    end if;
  end;
end $$;
