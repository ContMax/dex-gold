-- =====================================================================
-- Portal Financeiro — BPO Dex Gold
-- supabase/seed/demo.sql — dados de demonstração para o MVP local
-- =====================================================================
-- Roda em `supabase db reset`, depois das migrations, num banco limpo.
-- Datas são fixas (operação de mai–set/2026); a cotação vai até hoje.
--
-- Usuário de demonstração:  demo@dexgold.com.br  /  demo1234  (papel admin)
--
-- Casos plantados de propósito:
--   · NF 63990229 — 19,6 g de 18k por R$ 1.000 → AVISO custo por grama fina baixo
--   · NF 63990236 — 38,1 g de 18k por R$ 17.630 → BLOQUEIO custo alto, confirmada
--     com justificativa em override_motivo (o alerta fica aberto no histórico)
--   · CPF 56684860010 com R$ 31.500 em agosto → AVISO 90% do teto mensal
--   · Extrato de agosto com duas linhas sem lançamento (tarifa e PIX avulso)
-- =====================================================================


-- ---------------------------------------------------------------------
-- Usuário de demonstração (auth.users + public.usuario)
-- ---------------------------------------------------------------------
-- ARMADILHA: sem a linha em public.usuario ativa, pode_operar() é false e
-- o app loga mas enxerga tudo vazio.

insert into auth.users (
  instance_id, id, aud, role, email, encrypted_password, email_confirmed_at,
  raw_app_meta_data, raw_user_meta_data, created_at, updated_at,
  confirmation_token, recovery_token, email_change_token_new, email_change,
  is_sso_user, is_anonymous
) values (
  '00000000-0000-0000-0000-000000000000',
  '11111111-1111-1111-1111-111111111111',
  'authenticated', 'authenticated',
  'demo@dexgold.com.br',
  extensions.crypt('demo1234', extensions.gen_salt('bf')),
  now(),
  '{"provider":"email","providers":["email"]}'::jsonb,
  '{"nome":"Operadora Demo"}'::jsonb,
  now(), now(), '', '', '', '', false, false
);

insert into auth.identities (
  id, provider_id, user_id, identity_data, provider, last_sign_in_at, created_at, updated_at
) values (
  gen_random_uuid(),
  '11111111-1111-1111-1111-111111111111',
  '11111111-1111-1111-1111-111111111111',
  '{"sub":"11111111-1111-1111-1111-111111111111","email":"demo@dexgold.com.br","email_verified":true}'::jsonb,
  'email', now(), now(), now()
);

insert into usuario (id, nome, papel, ativo)
values ('11111111-1111-1111-1111-111111111111', 'Operadora Demo', 'admin', true);

-- ---------------------------------------------------------------------
-- Cotação do ouro — ~R$ 600/g fina, variação pequena, um valor por dia
-- ---------------------------------------------------------------------

insert into cotacao (metal, data, valor_grama_fina, fonte)
select 'ouro', d,
       round((600 + 9 * sin(extract(doy from d) / 6.0) + 4 * cos(extract(doy from d) / 2.3))::numeric, 2),
       'demo'
from generate_series('2026-05-01'::date, greatest(current_date, '2026-09-30'::date), '1 day') d;

-- ---------------------------------------------------------------------
-- Contas da Dex Gold — a primeira criada é a que o trigger da compra usa
-- ---------------------------------------------------------------------

insert into conta (entidade_id, nome, banco, agencia, numero, saldo_inicial, data_inicial)
select id, 'Conta corrente', 'Sicredi', '0101', '12345-6', 180000.00, '2026-05-01'
from entidade where nome = 'Dex Gold';

insert into conta (entidade_id, nome, banco, agencia, numero, saldo_inicial, data_inicial)
select id, 'Conta reserva', 'Sicredi', '0101', '12346-4', 60000.00, '2026-05-01'
from entidade where nome = 'Dex Gold';

-- ---------------------------------------------------------------------
-- Pessoas — quem vende o ouro no balcão
-- ---------------------------------------------------------------------

insert into pessoa (cpf, nome, cidade, uf) values
  ('56666246446', 'Ana Paula Ribeiro',            'Porto Alegre', 'RS'),
  ('00486868087', 'Carlos Eduardo Nunes',         'Canoas',       'RS'),
  ('30086404865', 'Marta Regina Fontoura',        'Porto Alegre', 'RS'),
  ('60448802490', 'João Batista Sperb',           'Gravataí',     'RS'),
  ('12880664063', 'Luciana Kaufmann',             'Novo Hamburgo','RS'),
  ('42426446471', 'Roberto Farias Lemos',         'Porto Alegre', 'RS'),
  ('74842884460', 'Sônia Maria Petry',            'Viamão',       'RS'),
  ('22622222408', 'Fábio Antunes Cardoso',        'Porto Alegre', 'RS'),
  ('56684860010', 'Leda Amélia de Oliveira',      'Alvorada',     'RS'),
  ('86202860642', 'Ricardo Menegotto',            'Porto Alegre', 'RS'),
  ('18264640427', 'Vera Lúcia Schmitt',           'Cachoeirinha', 'RS'),
  ('62242004832', 'Paulo César Vargas',           'Porto Alegre', 'RS'),
  ('90082048436', 'Iúri Carvalho dos Santos',     'Canoas',       'RS'),
  ('20002864290', 'Eliane Bandeira',              'Porto Alegre', 'RS'),
  ('76268648404', 'Marcelo Trindade',             'Esteio',       'RS'),
  ('02008820661', 'Cristiane Boff',               'Porto Alegre', 'RS'),
  ('34882044480', 'Nelson Kunzler',               'São Leopoldo', 'RS'),
  ('64806060275', 'Adriana Pacheco Motta',        'Porto Alegre', 'RS'),
  ('10022846271', 'Jorge Luís Bittencourt',       'Guaíba',       'RS'),
  ('48286482409', 'Tânia Regina Souza',           'Porto Alegre', 'RS'),
  ('78828022639', 'Alexandre Zanchet',            'Sapucaia',     'RS'),
  ('28204668694', 'Rosane Machado',               'Porto Alegre', 'RS'),
  ('50644206098', 'Henrique Dalla Costa',         'Canoas',       'RS'),
  ('82086486049', 'Márcia Helena Prates',         'Porto Alegre', 'RS'),
  ('12622268211', 'Gilberto Wolff',               'Alvorada',     'RS'),
  ('62008864235', 'Laura dos Santos Feltrin',     'Porto Alegre', 'RS'),
  ('94448809404', 'Daniel Ferreira Lopes',        'Viamão',       'RS'),
  ('26460442401', 'Simone Castilhos',             'Porto Alegre', 'RS'),
  ('78641204075', 'Osmar Pedroso',                'Gravataí',     'RS'),
  ('06444680255', 'Beatriz Amaral',               'Porto Alegre', 'RS');

-- ---------------------------------------------------------------------
-- Helper temporário: compra rascunho → itens → dossiê → confirmada
-- ---------------------------------------------------------------------
-- p_mix: '18k' | '18k+14k' | '18k+10/12k' ... o valor é repartido em
-- 100% / 70-30 / 60-25-15 e os gramas saem de um preço por grama FINA
-- entre R$ 500 e R$ 545 (≈ R$ 375–410 a grama bruta de 18k).
-- p_itens: gramas explícitos, quando o caso precisa de peso exato.

create function pg_temp.demo_compra(
  p_seq integer, p_cpf text, p_data date, p_valor numeric, p_mix text, p_nf text,
  p_itens jsonb default null, p_override text default null
) returns uuid language plpgsql as $$
declare
  v_id     uuid;
  v_preco  numeric := 500 + (p_seq * 7) % 45;
  v_teores text[]  := string_to_array(p_mix, '+');
  v_partes numeric[];
  it       record;
begin
  v_partes := case array_length(v_teores, 1)
                when 1 then array[1.0]
                when 2 then array[0.7, 0.3]
                else        array[0.6, 0.25, 0.15] end;

  insert into compra (entidade_id, pessoa_id, data, valor_pago, forma_pagamento,
                      nf_entrada, descricao_joias, situacao, criado_por)
  select (select id from entidade where nome = 'Dex Gold'), p.id, p_data, p_valor, 'pix',
         p_nf, 'Joias usadas — ' || p_mix, 'rascunho',
         '11111111-1111-1111-1111-111111111111'
  from pessoa p where p.cpf = p_cpf
  returning id into v_id;

  if p_itens is not null then
    for it in select * from jsonb_each_text(p_itens) loop
      insert into compra_item (compra_id, teor_id, gramas_brutas, pureza_declarada)
      select v_id, t.id, it.value::numeric, t.pureza from teor t where t.rotulo = it.key;
    end loop;
  else
    for i in 1 .. array_length(v_teores, 1) loop
      insert into compra_item (compra_id, teor_id, gramas_brutas, pureza_declarada)
      select v_id, t.id, round(p_valor * v_partes[i] / (v_preco * t.pureza), 1), t.pureza
      from teor t where t.rotulo = v_teores[i];
    end loop;
  end if;

  -- dossiê completo (cinco documentos), senão a entrada em leva bloqueia
  insert into documento (compra_id, tipo, storage_path)
  select v_id, t.tipo, 'dossie/' || v_id || '/' || t.tipo
  from (values ('danfe_entrada'::tipo_documento), ('identidade'), ('comprovante_pagamento'),
               ('foto_balanca'), ('ficha_cadastral')) t(tipo);

  update compra set situacao = 'confirmada', override_motivo = p_override where id = v_id;
  return v_id;
end $$;

-- ---------------------------------------------------------------------
-- Compras — 40 operações, mai–set/2026
-- ---------------------------------------------------------------------
-- Confirmar dispara: avaliação de alertas + título a pagar já baixado na
-- conta corrente (trigger). Nada disso é inserido aqui à mão.

create temp table demo_compras (seq int primary key, cpf text, data date, valor numeric, mix text, nf text, compra_id uuid);

insert into demo_compras (seq, cpf, data, valor, mix, nf) values
  -- leva 1 (embarque 20/05)
  ( 1, '56666246446', '2026-05-04',  3200, '18k',           '63990201'),
  ( 2, '00486868087', '2026-05-05', 12500, '18k',           '63990202'),
  ( 3, '30086404865', '2026-05-07',  1850, '18k+14k',       '63990203'),
  ( 4, '60448802490', '2026-05-08', 27800, '18k',           '63990204'),
  ( 5, '12880664063', '2026-05-11',  6400, '18k',           '63990205'),
  ( 6, '42426446471', '2026-05-13',   950, '10/12k',        '63990206'),
  ( 7, '74842884460', '2026-05-15', 15300, '18k+14k',       '63990207'),
  ( 8, '22622222408', '2026-05-18',  4700, '18k',           '63990208'),
  -- leva 2 (embarque 17/06)
  ( 9, '56684860010', '2026-05-21', 21400, '18k',           '63990209'),
  (10, '86202860642', '2026-05-25',  2300, '14k',           '63990210'),
  (11, '56666246446', '2026-05-27',  8900, '18k',           '63990211'),
  (12, '18264640427', '2026-06-01', 33500, '18k',           '63990212'),
  (13, '62242004832', '2026-06-03',  1200, '18k',           '63990213'),
  (14, '90082048436', '2026-06-05',  7600, '18k+10/12k',    '63990214'),
  (15, '20002864290', '2026-06-09', 18200, '18k',           '63990215'),
  (16, '76268648404', '2026-06-11',  3900, '18k+14k',       '63990216'),
  (17, '02008820661', '2026-06-15',   800, '18k',           '63990217'),
  -- leva 3 (embarque 22/07)
  (18, '34882044480', '2026-06-17',  9800, '18k',           '63990218'),
  (19, '64806060275', '2026-06-22', 25600, '18k',           '63990219'),
  (20, '10022846271', '2026-06-24',  2750, '14k+10/12k',    '63990220'),
  (21, '48286482409', '2026-06-29', 14100, '18k',           '63990221'),
  (22, '30086404865', '2026-07-01',  5300, '18k',           '63990222'),
  (23, '78828022639', '2026-07-06', 31200, '18k',           '63990223'),
  (24, '28204668694', '2026-07-08',  1650, '18k',           '63990224'),
  (25, '50644206098', '2026-07-13', 11900, '18k+14k',       '63990225'),
  (26, '82086486049', '2026-07-15',  4400, '18k',           '63990226'),
  (27, '12622268211', '2026-07-20', 19800, '18k',           '63990227'),
  -- leva 4 (aberta)
  (28, '62008864235', '2026-07-22',  7200, '18k',           '63990228'),
  (29, '94448809404', '2026-07-24',  1000, '18k',           '63990229'),  -- AVISO: custo baixo (19,6 g)
  (30, '26460442401', '2026-07-29', 16700, '18k+14k',       '63990230'),
  (31, '56684860010', '2026-08-03', 18000, '18k',           '63990231'),
  (32, '78641204075', '2026-08-06',  2900, '18k',           '63990232'),
  (33, '06444680255', '2026-08-11', 22300, '18k',           '63990233'),
  (34, '56684860010', '2026-08-14', 13500, '18k',           '63990234'),  -- AVISO: 90% do teto no mês
  (35, '12880664063', '2026-08-19',  9100, '18k+10/12k',    '63990235'),
  (36, '00486868087', '2026-08-22', 17630, '18k',           '63990236'),  -- BLOQUEIO com justificativa (38,1 g)
  (37, '62242004832', '2026-08-26',  3300, '18k',           '63990237'),
  -- ainda sem lote
  (38, '42426446471', '2026-08-31',  6800, '18k',           '63990238'),
  (39, '02008820661', '2026-09-01',  4850, '18k',           '63990239'),
  (40, '10022846271', '2026-09-02', 12300, '18k+14k',       '63990240');

do $$
declare r record;
begin
  for r in select * from demo_compras order by seq loop
    update demo_compras d set compra_id =
      case r.seq
        when 29 then pg_temp.demo_compra(r.seq, r.cpf, r.data, r.valor, r.mix, r.nf, '{"18k":"19.6"}')
        when 36 then pg_temp.demo_compra(r.seq, r.cpf, r.data, r.valor, r.mix, r.nf, '{"18k":"38.1"}',
                       'Peso e valor conferidos contra a DANFE e a foto da balança. Cliente recorrente.')
        else pg_temp.demo_compra(r.seq, r.cpf, r.data, r.valor, r.mix, r.nf)
      end
    where d.seq = r.seq;
  end loop;
end $$;

-- ---------------------------------------------------------------------
-- Levas, lotes e o vínculo compra → lote
-- ---------------------------------------------------------------------

insert into leva (entidade_id, numero, situacao, data_envio)
select id, 1, 'liquidada', '2026-05-20' from entidade where nome = 'Dex Gold';
insert into leva (entidade_id, numero, situacao, data_envio)
select id, 2, 'liquidada', '2026-06-17' from entidade where nome = 'Dex Gold';
insert into leva (entidade_id, numero, situacao, data_envio)
select id, 3, 'apurada',   '2026-07-22' from entidade where nome = 'Dex Gold';
insert into leva (entidade_id, numero, situacao)
select id, 4, 'aberta' from entidade where nome = 'Dex Gold';

-- um lote (envelope) por compra; número de controle com buracos, como na vida real
do $$
declare r record; v_lote uuid; v_leva uuid; v_ctrl int := 40;
begin
  for r in select * from demo_compras where seq <= 37 order by seq loop
    select id into v_leva from leva
    where numero = case when r.seq <= 8 then 1 when r.seq <= 17 then 2 when r.seq <= 27 then 3 else 4 end;

    v_ctrl := v_ctrl + 1 + (r.seq % 3 = 0)::int;   -- pula um número de vez em quando
    insert into lote (entidade_id, numero_controle, leva_id)
    select id, v_ctrl, v_leva from entidade where nome = 'Dex Gold'
    returning id into v_lote;

    update compra set lote_id = v_lote where id = r.compra_id;
  end loop;
end $$;

-- ---------------------------------------------------------------------
-- Apuração (levas 1–3) e venda por leva
-- ---------------------------------------------------------------------
-- Teor apurado = declarado × fator entre 0,88 e 0,99 (é normal vir abaixo).
-- Venda = gramas finas apuradas × cotação do dia × 0,985 (taxa da refinaria).

do $$
declare
  lv record; r record; v_imp uuid; v_venda uuid; v_lanc uuid;
  v_venda_data date; v_peso numeric; v_valor numeric;
begin
  for lv in
    select numero, id,
           case numero when 1 then '2026-05-26'::date when 2 then '2026-06-24' else '2026-07-30' end as data_venda
    from leva where numero in (1, 2, 3) order by numero
  loop
    insert into importacao_apuracao (arquivo_nome, hash_sha256, linhas, importado_por, observacao)
    values ('DEX GOLD - RECICLAGEM JOIAS VAREJO.xlsx',
            encode(extensions.digest('leva-' || lv.numero, 'sha256'), 'hex'),
            (select count(*) from demo_compras where seq <= 27),
            '11111111-1111-1111-1111-111111111111',
            'Leitura da planilha da contraparte após a leva ' || lv.numero)
    returning id into v_imp;

    for r in
      select vc.id, vc.gramas_brutas, vc.teor_declarado_medio, d.seq
      from demo_compras d join vw_compra vc on vc.id = d.compra_id
      where vc.leva_id = lv.id
    loop
      insert into apuracao (compra_id, importacao_id, peso_fino, teor_apurado)
      values (
        r.id, v_imp,
        round(r.gramas_brutas * round(r.teor_declarado_medio * (0.88 + ((r.seq * 13) % 12) / 100.0), 5), 4),
        round(r.teor_declarado_medio * (0.88 + ((r.seq * 13) % 12) / 100.0), 5)
      );
    end loop;

    select sum(a.peso_fino) into v_peso
    from apuracao a join demo_compras d on d.compra_id = a.compra_id
    join vw_compra vc on vc.id = a.compra_id where vc.leva_id = lv.id;

    v_valor := round(v_peso * fn_cotacao('ouro', lv.data_venda) * 0.985, 2);

    insert into venda (entidade_id, contraparte_id, leva_id, data, valor, peso_fino_total)
    select (select id from entidade where nome = 'Dex Gold'),
           (select id from contraparte where nome = 'Alpha Minerals'),
           lv.id, lv.data_venda, v_valor, v_peso
    returning id into v_venda;

    insert into venda_nota (venda_id, numero) values (v_venda, (63990300 + lv.numero)::text);

    update apuracao a set venda_id = v_venda
    from vw_compra vc where vc.id = a.compra_id and vc.leva_id = lv.id;

    -- recebimento: levas 1 e 2 integrais no vencimento; leva 3 parcial (60%) no vencimento
    select id into v_lanc from lancamento where venda_id = v_venda and natureza = 'receber';
    insert into baixa (lancamento_id, conta_id, data, valor, observacao)
    select v_lanc, (select id from conta where nome = 'Conta corrente'),
           lv.data_venda + 30,
           case when lv.numero = 3 then round(v_valor * 0.6, 2) else v_valor end,
           'TED Alpha Minerals — leva ' || lv.numero;
  end loop;
end $$;

-- ---------------------------------------------------------------------
-- Lançamentos manuais — despesas, tributos, aporte
-- ---------------------------------------------------------------------

create function pg_temp.demo_lanc(
  p_cat text, p_desc text, p_venc date, p_valor numeric, p_natureza natureza_lancamento default 'pagar',
  p_pago_em date default null, p_conta text default 'Conta corrente'
) returns void language plpgsql as $$
declare v_id uuid;
begin
  insert into lancamento (entidade_id, natureza, categoria_id, descricao, emissao, vencimento, competencia, valor,
                          conta_prevista_id, criado_por)
  select (select id from entidade where nome = 'Dex Gold'), p_natureza,
         (select id from categoria where codigo = p_cat), p_desc,
         p_venc - 5, p_venc, date_trunc('month', p_venc::timestamp)::date, p_valor,
         (select id from conta where nome = p_conta),
         '11111111-1111-1111-1111-111111111111'
  returning id into v_id;

  if p_pago_em is not null then
    insert into baixa (lancamento_id, conta_id, data, valor, criado_por)
    select v_id, (select id from conta where nome = p_conta), p_pago_em, p_valor,
           '11111111-1111-1111-1111-111111111111';
  end if;
end $$;

-- frete das levas enviadas
select pg_temp.demo_lanc('2.2', 'Frete blindado — leva 1', '2026-05-22', 1850.00, 'pagar', '2026-05-22');
select pg_temp.demo_lanc('2.2', 'Frete blindado — leva 2', '2026-06-19', 1850.00, 'pagar', '2026-06-19');
select pg_temp.demo_lanc('2.2', 'Frete blindado — leva 3', '2026-07-24', 1920.00, 'pagar', '2026-07-24');

-- honorários e aluguel, mês a mês (setembro em aberto)
select pg_temp.demo_lanc('2.4', 'Honorários contábeis — ' || to_char(m, 'MM/YYYY'), (m + 9)::date, 2500.00, 'pagar',
                         case when m < '2026-09-01' then (m + 9)::date end)
from (select d::date as m from generate_series('2026-05-01'::date, '2026-09-01', '1 month') d) g;

select pg_temp.demo_lanc('2.4', 'Aluguel loja — ' || to_char(m, 'MM/YYYY'), (m + 4)::date, 4200.00, 'pagar',
                         case when m < '2026-09-01' then (m + 4)::date end)
from (select d::date as m from generate_series('2026-05-01'::date, '2026-09-01', '1 month') d) g;

-- tributos: julho pago, agosto VENCIDO em aberto
select pg_temp.demo_lanc('2.5', 'DAS Simples Nacional — 06/2026', '2026-07-20', 6400.00, 'pagar', '2026-07-20');
select pg_temp.demo_lanc('2.5', 'DAS Simples Nacional — 07/2026', '2026-08-20', 6800.00, 'pagar');

-- operacionais: um pago, dois vencidos em faixas diferentes de aging
select pg_temp.demo_lanc('2.3', 'Embalagens e lacres numerados', '2026-08-12', 640.00, 'pagar', '2026-08-12');
select pg_temp.demo_lanc('2.3', 'Seguro transporte de valores', '2026-08-15', 1980.00, 'pagar');
select pg_temp.demo_lanc('2.3', 'Renovação de alvará', '2026-07-10', 780.00, 'pagar');

-- receita avulsa a vencer
select pg_temp.demo_lanc('1.9', 'Venda de sucata de prata', '2026-09-15', 950.00, 'receber');

-- aporte do sócio (não operacional: fora do DRE, dentro do caixa)
select pg_temp.demo_lanc('3.1', 'Aporte do sócio', '2026-06-02', 50000.00, 'receber', '2026-06-02');

-- ---------------------------------------------------------------------
-- Extrato OFX mai–ago — conta corrente
-- ---------------------------------------------------------------------
-- Uma linha por baixa desde o saldo inicial. Maio a julho já conciliados;
-- agosto pendente (casa na conciliação automática) mais DUAS linhas sem
-- lançamento correspondente: tarifa do pacote e um PIX avulso.
-- FITID determinístico (data + centavos), o mesmo padrão do arquivo
-- supabase/seed/extrato_setembro.ofx.

do $$
declare v_conta uuid; v_imp uuid;
begin
  select id into v_conta from conta where nome = 'Conta corrente';

  insert into importacao_extrato (conta_id, arquivo_nome, hash_sha256, periodo_ini, periodo_fim, importado_por)
  values (v_conta, 'extrato_mai_ago.ofx', encode(extensions.digest('extrato_mai_ago', 'sha256'), 'hex'),
          '2026-05-01', '2026-08-31', '11111111-1111-1111-1111-111111111111')
  returning id into v_imp;

  insert into extrato_item (conta_id, importacao_id, fitid, data, valor, descricao, memo)
  select v_conta, v_imp,
         'DG' || to_char(b.data, 'YYYYMMDD') || lpad((b.valor * 100)::bigint::text, 10, '0'),
         b.data,
         case when l.natureza = 'receber' then b.valor else -b.valor end,
         case when l.natureza = 'receber' then 'TED RECEBIDA' else 'PIX ENVIADO' end,
         case when l.pessoa_id is not null then (select nome from pessoa where id = l.pessoa_id)
              else l.descricao end
  from baixa b join lancamento l on l.id = b.lancamento_id
  where b.conta_id = v_conta and b.data between '2026-05-01' and '2026-08-31';

  -- meses anteriores já conciliados
  insert into conciliacao (extrato_item_id, baixa_id, automatica, conciliado_por)
  select ei.id, b.id, true, '11111111-1111-1111-1111-111111111111'
  from extrato_item ei
  join baixa b on b.conta_id = ei.conta_id and b.data = ei.data and b.valor = abs(ei.valor)
  where ei.conta_id = v_conta and ei.data < '2026-08-01';

  insert into extrato_item (conta_id, importacao_id, fitid, data, valor, descricao, memo) values
    (v_conta, v_imp, 'DG202608150000008990', '2026-08-15',   -89.90, 'TARIFA', 'MENSALIDADE PACOTE SERVICOS'),
    (v_conta, v_imp, 'DG202608270000120000', '2026-08-27',  1200.00, 'PIX RECEBIDO', 'PIX AVULSO NAO IDENTIFICADO');

  update importacao_extrato set linhas = (select count(*) from extrato_item where importacao_id = v_imp),
                                linhas_novas = (select count(*) from extrato_item where importacao_id = v_imp)
  where id = v_imp;
end $$;

drop table demo_compras;

