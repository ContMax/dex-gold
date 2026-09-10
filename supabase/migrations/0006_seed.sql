-- =====================================================================
-- Portal Financeiro — BPO Dex Gold
-- 0006_seed.sql — dados de referência e parâmetros iniciais
-- =====================================================================

-- ---------------------------------------------------------------------
-- Teores
-- ---------------------------------------------------------------------
-- `aproximado = true` marca as faixas que a operação lança agrupadas. A
-- pureza usada é a média da faixa — é uma das razões legítimas para o teor
-- apurado divergir do declarado, e por isso a regra de desvio tem tolerância.

insert into teor (id, metal, rotulo, pureza, aproximado, ordem) values
  (10, 'ouro',    '10/12k',  0.45833, true,  1),   -- média entre 10k (0,41667) e 12k (0,50000)
  (14, 'ouro',    '14k',     0.58333, false, 2),
  (16, 'ouro',    '16k',     0.66667, false, 3),
  (18, 'ouro',    '18k',     0.75000, false, 4),
  (20, 'ouro',    '20/21k',  0.85417, true,  5),   -- média entre 20k (0,83333) e 21k (0,87500)
  (22, 'ouro',    '22k',     0.91667, false, 6),
  (24, 'ouro',    '24k',     0.99900, false, 7),
  (92, 'prata',   'Prata 925', 0.92500, false, 8),
  (95, 'platina', 'Platina 950', 0.95000, false, 9)
on conflict (id) do nothing;

-- ---------------------------------------------------------------------
-- Parâmetros
-- ---------------------------------------------------------------------

insert into parametro (chave, valor, vigencia_ini, observacao) values
  ('teto_isencao_mensal', 35000.00, '2026-01-01',
   'Isenção de ganho de capital na alienação de bens de pequeno valor. '
   'Apurada por MÊS-CALENDÁRIO sobre o conjunto de bens de mesma natureza. '
   'É benefício do vendedor pessoa física, não obrigação de quem compra — '
   'a Dex Gold aplica como política comercial. Por isso é parâmetro, não constraint.'),

  ('fator_max_custo_grama_fina', 0.95, '2026-01-01',
   'Teto de pagamento por grama de ouro fino, como fração da cotação do dia. '
   'Acima disso é bloqueio: ou o peso está errado, ou o valor está. '
   'Calibrar com o histórico antes de subir para produção.'),

  ('fator_min_custo_grama_fina', 0.35, '2026-01-01',
   'Piso. Abaixo disso gera aviso. Caso real na base: NF 63990052, 19,6 g de 18k '
   'por R$ 1.000 — R$ 51,02 por grama bruta contra mediana de R$ 361,64.'),

  ('desvio_teor_tolerado', 0.08, '2026-01-01',
   'Diferença aceitável entre teor declarado no balcão e teor apurado na refinação, '
   'em pontos de fração (0,08 = 8 pontos percentuais). Acima disso gera aviso. '
   'Na base há apurações de 41%, 46,67% e 49,19% — bem abaixo dos 75% do 18k.'),

  ('dias_prazo_apuracao', 45, '2026-01-01',
   'Prazo, em dias corridos, para a apuração de uma leva enviada voltar. '
   'Estourou o prazo sem retorno, vira alerta.'),

  ('dias_prazo_recebimento', 30, '2026-01-01',
   'A Alpha paga 30 dias após a venda. Define o vencimento do título a receber '
   'gerado automaticamente e, portanto, toda a projeção de caixa. '
   'Como a compra é paga em PIX na hora, esses 30 dias somados ao tempo até o '
   'embarque da leva (17 dias em média, 41 no pior caso da base) são o ciclo '
   'que a empresa financia do próprio bolso.')
on conflict (chave, vigencia_ini) do nothing;

-- ---------------------------------------------------------------------
-- Entidades do BPO
-- ---------------------------------------------------------------------
-- ATENÇÃO: preencher os documentos antes de usar em produção.
--   · A PF do sócio ainda não tem CPF informado.
--   · Dex Gold ainda não tem CNPJ informado.
--   · A SEGUNDA EMPRESA é um placeholder — trocar nome, CNPJ e regime
--     assim que definida. É só um UPDATE nesta linha; nada mais no schema
--     depende do nome dela.

insert into entidade (tipo, nome, documento, regime, observacao) values
  ('pf', 'Sócio — pessoa física', null, null,
   'PLACEHOLDER: informar nome e CPF.'),

  ('pj', 'Dex Gold', null, null,
   'PLACEHOLDER: informar razão social completa, CNPJ e regime tributário.'),

  ('pj', 'Segunda empresa — a definir', null, null,
   'PLACEHOLDER: entidade genérica criada para destravar o desenho. '
   'Trocar nome, CNPJ e regime quando a empresa for definida.')
on conflict do nothing;

-- ---------------------------------------------------------------------
-- Contraparte
-- ---------------------------------------------------------------------
-- Alpha Minerals e Aurora são a mesma empresa. Um cadastro, com os dois
-- nomes em `apelidos` — as pastas de entrega falam em "Aurora" e o
-- arquivo-mestre vive no tenant da "Alpha Minerals Transporte".

insert into contraparte (nome, cnpj, apelidos) values
  ('Alpha Minerals', null, array['Aurora', 'Alpha Minerals Transporte'])
on conflict do nothing;

-- ---------------------------------------------------------------------
-- Plano de contas mínimo
-- ---------------------------------------------------------------------

-- `operacional = false` nas transferências e movimentações de sócio: elas
-- movimentam caixa mas não são receita nem despesa, então ficam fora do DRE
-- e dentro do fluxo de caixa.

insert into categoria (codigo, nome, natureza, operacional) values
  ('1',     'Receitas',                        'receber', true),
  ('1.1',   'Venda de ouro',                   'receber', true),
  ('1.9',   'Outras receitas',                 'receber', true),
  ('2',     'Custos e despesas',               'pagar',   true),
  ('2.1',   'Compra de ouro de pessoa física', 'pagar',   true),
  ('2.2',   'Frete e logística de leva',       'pagar',   true),
  ('2.3',   'Despesas operacionais',           'pagar',   true),
  ('2.4',   'Despesas administrativas',        'pagar',   true),
  ('2.5',   'Tributos',                        'pagar',   true),
  ('3',     'Transferências e sócio',          'pagar',   false),
  ('3.1',   'Aporte do sócio',                 'receber', false),
  ('3.2',   'Retirada do sócio',               'pagar',   false)
on conflict (codigo) do nothing;

update categoria c set pai_id = p.id
from categoria p
where p.codigo = split_part(c.codigo, '.', 1)
  and c.codigo like '%.%'
  and c.pai_id is null;
