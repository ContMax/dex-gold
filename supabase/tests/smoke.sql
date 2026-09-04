-- =====================================================================
-- Portal Financeiro — BPO Dex Gold
-- supabase/tests/smoke.sql — teste de fumaça das regras de negócio
-- =====================================================================
-- Reproduz casos REAIS lidos da base do cliente e verifica que cada regra
-- dispara como deveria. Rodar num banco limpo, depois das 6 migrations.
--
--   psql -f 001..006, depois:
--   psql -v ON_ERROR_STOP=1 -f supabase/tests/smoke.sql
--
-- O CASO 3 termina em ERRO de propósito: é o bloqueio funcionando. Rode-o
-- por último ou dentro de um bloco separado se quiser ON_ERROR_STOP ligado
-- do começo ao fim.
-- =====================================================================

\pset border 2

-- cotação de referência para as bandas
insert into cotacao (metal, data, valor_grama_fina, fonte)
values ('ouro','2026-07-01',600.00,'teste'), ('ouro','2026-08-01',600.00,'teste');

-- entidade Dex Gold (do seed)
create temp view e as select id from entidade where nome = 'Dex Gold';

insert into pessoa (cpf, nome) values
 ('33150044049','Leda Amélia de Oliveira Santos'),
 ('82478449072','Laura dos Santos Feltrin'),
 ('68818491091','Comprador C'),
 ('51199467049','Comprador D');

-- helper: cria compra rascunho + itens + confirma
create or replace function t_compra(p_cpf text, p_data date, p_valor numeric,
                                    p_itens jsonb, p_nf text, p_override text default null)
returns uuid language plpgsql as $$
declare v_id uuid; it record;
begin
  insert into compra (entidade_id, pessoa_id, data, valor_pago, forma_pagamento, nf_entrada, situacao)
  select (select id from entidade where nome='Dex Gold'), p.id, p_data, p_valor, 'pix', p_nf, 'rascunho'
  from pessoa p where p.cpf = p_cpf returning id into v_id;

  for it in select * from jsonb_each_text(p_itens) loop
    insert into compra_item (compra_id, teor_id, gramas_brutas, pureza_declarada)
    select v_id, t.id, it.value::numeric, t.pureza from teor t where t.rotulo = it.key;
  end loop;

  update compra set situacao='confirmada', override_motivo=p_override where id=v_id;
  return v_id;
end $$;

\echo '=========================================================='
\echo 'CASO 1 — mesmo CPF, R$ 30.000 em julho + R$ 5.000 em agosto'
\echo '=========================================================='
select t_compra('33150044049','2026-07-09',30000,'{"14k":"15.4","16k":"20","18k":"65"}','63990009') as c1 \gset
select t_compra('33150044049','2026-08-31', 5000,'{"18k":"14.8"}','63990169') as c2 \gset

select to_char(competencia,'MM/YYYY') as mes, qtd_operacoes, total_mes, teto,
       round(uso_do_teto*100,1) || '%' as uso
from vw_acumulado_mensal where cpf='33150044049' order by competencia;

\echo '>> esperado: dois meses separados, nenhum bloqueio'
select count(*) as bloqueios_leda from alerta a
join compra c on c.id=a.compra_id where c.pessoa_id=(select id from pessoa where cpf='33150044049')
and a.severidade='bloqueio';

\echo ''
\echo '=========================================================='
\echo 'CASO 2 — NF 63990052: 19,6 g de 18k por R$ 1.000'
\echo '=========================================================='
select t_compra('82478449072','2026-07-24',1000,'{"18k":"19.6"}','63990052') as c3 \gset
select gramas_brutas, gramas_finas_declaradas, custo_grama_bruta, custo_grama_fina_declarada
from vw_compra where id = :'c3';
select regra, severidade, mensagem from alerta where compra_id = :'c3';

\echo ''
\echo '=========================================================='
\echo 'CASO 3 — duas compras de R$ 17.630,00 no mesmo dia'
\echo '=========================================================='
select t_compra('51199467049','2026-08-22',17630,'{"18k":"70.8"}','63990132') as c4 \gset
\echo '-- a segunda (38,1 g) deve BLOQUEAR por custo/grama fina:'
select t_compra('68818491091','2026-08-22',17630,'{"18k":"38.1"}','63990134');
\echo ''
\echo '=========================================================='
\echo 'CASO 3b — mesma compra COM justificativa'
\echo '=========================================================='
select t_compra('68818491091','2026-08-22',17630,'{"18k":"38.1"}','63990134',
                'Peso e valor conferidos contra a DANFE por A.C. em 02/09.') as c5 \gset

select regra, severidade, mensagem from alerta where compra_id = :'c5' order by severidade;

\echo ''
\echo '=========================================================='
\echo 'CASO 4 — leva, apuração e margem'
\echo '=========================================================='
insert into leva (entidade_id, numero, situacao, data_envio)
select id, 6, 'enviada', '2026-08-31' from entidade where nome='Dex Gold' returning id as levaid \gset

-- dossiê completo nas duas compras de agosto, senão a entrada na leva alerta
insert into documento (compra_id, tipo, storage_path)
select c.id, t.tipo, 'x/'||c.id||'/'||t.tipo
from compra c
cross join (values ('danfe_entrada'::tipo_documento),('identidade'),('comprovante_pagamento'),
                   ('foto_balanca'),('ficha_cadastral')) t(tipo)
where c.data = '2026-08-22';

insert into lote (entidade_id, numero_controle, leva_id)
select (select id from entidade where nome='Dex Gold'), 74, :'levaid' returning id as l1 \gset
insert into lote (entidade_id, numero_controle, leva_id)
select (select id from entidade where nome='Dex Gold'), 51, :'levaid' returning id as l2 \gset

update compra set lote_id = :'l1' where nf_entrada='63990132';
update compra set lote_id = :'l2' where nf_entrada='63990134';

insert into contraparte (nome) select 'x' where false;
insert into venda (entidade_id, contraparte_id, leva_id, data, valor)
select (select id from entidade where nome='Dex Gold'),
       (select id from contraparte where nome='Alpha Minerals'),
       :'levaid', '2026-09-05', 41000.00 returning id as vid \gset
insert into venda_nota (venda_id, numero) values (:'vid','63990173');

insert into importacao_apuracao (arquivo_nome, hash_sha256, linhas)
values ('DEX GOLD - RECICLAGEM JOIAS VAREJO.xlsx',
        repeat('a',64), 119) returning id as imp \gset

-- números reais lidos do arquivo-mestre da contraparte
insert into apuracao (compra_id, venda_id, importacao_id, peso_fino, teor_apurado)
select c.id, :'vid', :'imp', 52.95, 0.74790 from compra c where c.nf_entrada='63990132';
insert into apuracao (compra_id, venda_id, importacao_id, peso_fino, teor_apurado)
select c.id, :'vid', :'imp', 24.38, 0.64000 from compra c where c.nf_entrada='63990134';

\echo '-- custo por grama fina: o número que a planilha não dá'
select nf_entrada, gramas_brutas, gramas_finas_apuradas, fn_pct(teor_apurado) as teor,
       fn_brl(custo_grama_fina_apurada) as custo_g_fina
from vw_compra where nf_entrada in ('63990132','63990134') order by nf_entrada;

\echo ''
\echo '-- alerta de desvio de teor:'
select regra, mensagem from alerta where regra='desvio_teor';

\echo ''
\echo '-- margem da leva:'
select numero, qtd_compras, fn_brl(custo_total) as custo, gramas_finas_apuradas,
       fn_brl(receita_venda) as receita, fn_brl(margem_bruta) as margem,
       margem_percentual || '%' as pct
from vw_margem_leva;

\echo ''
\echo '-- saldo de ouro em grama fina:'
select fn_pct(0) as _, round(saldo_gramas_finas,3) as saldo_g_fina,
       round(parcela_estimada,3) as ainda_estimado
from vw_saldo_ouro;

\echo ''
\echo '=========================================================='
\echo 'CASO 5 — reimportação altera número já apurado'
\echo '=========================================================='
insert into importacao_apuracao (arquivo_nome, hash_sha256, linhas)
values ('DEX GOLD - RECICLAGEM JOIAS VAREJO.xlsx', repeat('b',64), 121) returning id as imp2 \gset
update apuracao set peso_fino = 51.10, importacao_id = :'imp2'
where compra_id = (select id from compra where nf_entrada='63990132');

select peso_fino_anterior, peso_fino_novo, teor_anterior, teor_novo
from apuracao_historico;

\echo ''
\echo '=========================================================='
\echo 'CASO 6 — dossiê incompleto ao entrar na leva'
\echo '=========================================================='
insert into lote (entidade_id, numero_controle) 
select (select id from entidade where nome='Dex Gold'), 99 returning id as l3 \gset
update compra set lote_id = :'l3' where nf_entrada = '63990052';
update lote set leva_id = :'levaid' where id = :'l3';
select regra, severidade, mensagem from alerta where regra='dossie_incompleto';

\echo ''
\echo '=========================================================='
\echo 'CASO 7 — lacunas na sequência de NF'
\echo '=========================================================='
select nf_de, nf_ate, faltando
from fn_lacunas_nf((select id from entidade where nome='Dex Gold'), '2026-08-01');
