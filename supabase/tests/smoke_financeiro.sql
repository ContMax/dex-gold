-- =====================================================================
-- Portal Financeiro — BPO Dex Gold
-- supabase/tests/smoke_financeiro.sql — teste do controle financeiro
-- =====================================================================
-- Rodar depois de smoke.sql, no mesmo banco.
-- =====================================================================
\pset border 2

-- conta bancária da Dex Gold
insert into conta (entidade_id, nome, banco, agencia, numero, saldo_inicial, data_inicial)
select id, 'Conta corrente', 'Sicredi', '0101', '12345-6', 50000.00, '2026-07-01'
from entidade where nome='Dex Gold' returning id as conta \gset

\echo '=========================================================='
\echo 'F1 — compra confirmada gera o título a pagar sozinha'
\echo '=========================================================='
select t_compra('33150044049','2026-09-02', 8000,'{"18k":"22"}','63990200') as cf1 \gset

select natureza, descricao, fn_brl(valor) as valor, fn_brl(saldo) as saldo,
       situacao, automatico
from vw_lancamento where compra_id = :'cf1';

\echo ''
\echo '>> a compra é paga na hora: o título já nasce quitado'
select count(*) as baixas, fn_brl(sum(b.valor)) as total from baixa b
join lancamento l on l.id=b.lancamento_id where l.compra_id = :'cf1';

\echo ''
\echo '>> reconfirmar a mesma compra NÃO duplica o título:'
update compra set situacao='confirmada' where id = :'cf1';
select count(*) as titulos_da_compra from lancamento where compra_id = :'cf1' and not cancelado;

\echo ''
\echo '=========================================================='
\echo 'F2 — venda gera o título a receber'
\echo '=========================================================='
select natureza, descricao, fn_brl(valor) as valor, vencimento, situacao
from vw_lancamento where venda_id is not null;

\echo ''
\echo '=========================================================='
\echo 'F3 — baixa não pode exceder o lançamento'
\echo '=========================================================='
select id as lrec from lancamento where venda_id is not null limit 1 \gset
\echo '-- recebimento parcial de R$ 25.000 sobre R$ 41.000:'
insert into baixa (lancamento_id, conta_id, data, valor)
values (:'lrec', :'conta', '2026-09-08', 25000.00);
select fn_brl(valor) as titulo, fn_brl(valor_baixado) as baixado,
       fn_brl(saldo) as saldo, situacao from vw_lancamento where id = :'lrec';

\echo '-- tentar baixar mais R$ 20.000 (excede em R$ 4.000):'
insert into baixa (lancamento_id, conta_id, data, valor)
values (:'lrec', :'conta', '2026-09-09', 20000.00);

\echo ''
\echo '=========================================================='
\echo 'F4 — extrato OFX e conciliação automática'
\echo '=========================================================='
insert into importacao_extrato (conta_id, arquivo_nome, hash_sha256, periodo_ini, periodo_fim, linhas)
values (:'conta', 'extrato_setembro.ofx', repeat('c',64), '2026-09-01','2026-09-30', 3)
returning id as imp \gset

insert into extrato_item (conta_id, importacao_id, fitid, data, valor, descricao) values
  (:'conta', :'imp', 'FIT001', '2026-09-02',  -8000.00, 'PIX ENVIADO'),
  (:'conta', :'imp', 'FIT002', '2026-09-08',  25000.00, 'TED RECEBIDA ALPHA'),
  (:'conta', :'imp', 'FIT003', '2026-09-10',   -350.00, 'TARIFA PACOTE');

\echo '-- reimportar o mesmo período não duplica (FITID é único por conta):'
insert into extrato_item (conta_id, importacao_id, fitid, data, valor, descricao)
values (:'conta', :'imp', 'FIT001', '2026-09-02', -8000.00, 'PIX ENVIADO')
on conflict (conta_id, fitid) do nothing;
select count(*) as linhas_extrato from extrato_item where conta_id = :'conta';

\echo ''
\echo '-- conciliação automática:'
select fn_conciliar_automatico(:'conta') as conciliadas_automaticamente;

\echo ''
\echo '-- o que sobrou para a operadora resolver na mão:'
select to_char(data,'DD/MM') as data, fn_brl(valor) as valor, descricao, natureza_esperada
from vw_extrato_pendente where conta_id = :'conta' order by data;

\echo ''
\echo '=========================================================='
\echo 'F5 — saldo do sistema contra saldo do banco'
\echo '=========================================================='
select conta_nome, fn_brl(saldo_inicial) as inicial,
       fn_brl(saldo_sistema) as sistema, fn_brl(saldo_extrato) as banco,
       fn_brl(diferenca) as diferenca, linhas_nao_conciliadas as a_conciliar
from vw_saldo_conta;
\echo '>> a diferença é exatamente a tarifa de R$ 350 ainda não lançada'

\echo ''
\echo '=========================================================='
\echo 'F6 — transferência entre contas não vira receita'
\echo '=========================================================='
insert into conta (entidade_id, nome, banco, saldo_inicial, data_inicial)
select id, 'Conta reserva', 'Sicredi', 0, '2026-07-01' from entidade where nome='Dex Gold'
returning id as conta2 \gset

select fn_transferir(:'conta', :'conta2', '2026-09-12', 10000.00, 'Reserva mensal') is not null as ok;

select conta_nome, fn_brl(saldo_sistema) as saldo from vw_saldo_conta order by conta_nome;

\echo ''
\echo '>> DRE: a transferência NÃO aparece (categoria não operacional)'
select to_char(competencia,'MM/YYYY') as mes, categoria_codigo, categoria_nome,
       natureza, fn_brl(valor) as valor
from vw_dre order by competencia, categoria_codigo;

\echo ''
\echo '=========================================================='
\echo 'F7 — resultado mensal e aging'
\echo '=========================================================='
select to_char(competencia,'MM/YYYY') as mes, fn_brl(receitas) as receitas,
       fn_brl(despesas) as despesas, fn_brl(resultado) as resultado
from vw_resultado_mensal order by competencia;

\echo ''
select natureza, faixa, titulos, fn_brl(total) as total from vw_aging order by natureza, faixa;

\echo ''
\echo '=========================================================='
\echo 'F8 — painel do dia'
\echo '=========================================================='
select entidade_nome, fn_brl(saldo_hoje) as saldo,
       fn_brl(a_pagar_aberto) as a_pagar, fn_brl(a_receber_aberto) as a_receber,
       fn_brl(a_receber_vencido) as receber_vencido,
       extrato_a_conciliar, alertas_bloqueio, alertas_aviso
from vw_painel_financeiro where entidade_nome = 'Dex Gold';

\echo ''
\echo '-- projeção de caixa, próximos 5 dias:'
select to_char(data,'DD/MM') as dia, fn_brl(entradas) as entradas,
       fn_brl(saidas) as saidas, fn_brl(saldo_projetado) as saldo_projetado
from fn_projecao_caixa((select id from entidade where nome='Dex Gold'), 4);

\echo ''
\echo '=========================================================='
\echo 'F9 — ciclo de caixa e capital na rua'
\echo '=========================================================='
\echo '-- prazo de recebimento da Alpha: 30 dias após a venda'
select fn_parametro('dias_prazo_recebimento')::integer as dias;

select to_char(data_compra,'DD/MM') as compra, fn_brl(valor_pago) as valor,
       leva, to_char(data_envio,'DD/MM') as embarque,
       dias_ate_embarque, dias_ate_venda, em_aberto, dias_no_giro
from vw_ciclo_caixa
where leva is not null order by data_compra;

\echo ''
select compras_em_aberto, fn_brl(capital_na_rua) as na_rua,
       dias_medios, dias_maximo
from vw_capital_empatado;
