# Portal Financeiro — BPO Dex Gold

Schema Supabase do sistema de BPO financeiro. Projeto dedicado, separado do
Portal Contmax.

## Aplicar

No SQL Editor do Supabase, em ordem:

```
supabase/migrations/0001_base.sql            extensões, enums, entidades, usuários, parâmetros, teores, cotação
supabase/migrations/0002_operacao.sql        atendimento → compra → dossiê → lote → leva → apuração → venda
supabase/migrations/0003_financeiro.sql      contas, plano de contas, lançamentos, baixas, transferências, extrato OFX, conciliação
supabase/migrations/0004_regras_e_views.sql  views de cálculo e as validações no lançamento
supabase/migrations/0005_rls.sql             row level security e buckets de storage
supabase/migrations/0006_seed.sql            teores, parâmetros, entidades, contraparte, plano de contas
supabase/migrations/0007_financeiro_regras.sql  posição, saldo, fluxo de caixa, DRE, aging, conciliação automática
```

Testado ponta a ponta em PostgreSQL 16. As sete aplicam limpo num banco vazio.

Para rodar fora do Supabase, criar antes os stubs de `auth.users`, `auth.uid()`,
`storage.buckets`, `storage.objects` e o role `authenticated`.

## Verificar

```bash
psql -f supabase/tests/smoke.sql             # operação
psql -f supabase/tests/smoke_financeiro.sql  # controle financeiro
```

`smoke.sql` reproduz casos reais lidos da base do cliente:

| Caso | O que testa | Resultado esperado |
|---|---|---|
| 1 | CPF com R$ 30.000 em julho e R$ 5.000 em agosto | Dois meses separados, nenhum bloqueio |
| 2 | NF 63990052 — 19,6 g de 18k por R$ 1.000 | Aviso de custo por grama fina baixo |
| 3 | R$ 17.630,00 com 38,1 g | **Bloqueio** por custo/grama fina |
| 3b | Mesma compra com justificativa | Passa, com o alerta registrado |
| 4 | Leva, apuração e margem | R$ 723,13/g fina contra R$ 332,96/g fina |
| 5 | Reimportação altera número já apurado | Valor anterior vai para o histórico |
| 6 | Compra sem documentos entrando em leva | Bloqueio de dossiê incompleto |
| 7 | Lacunas na sequência de NF | Lista os intervalos faltantes |

`smoke_financeiro.sql` exercita o controle financeiro:

| Caso | O que testa | Resultado esperado |
|---|---|---|
| F1 | Compra confirmada | Título a pagar criado e quitado sozinho; reconfirmar não duplica |
| F2 | Venda registrada | Título a receber criado com vencimento pelo prazo acordado |
| F3 | Baixa acima do saldo | Recusada, com o valor já baixado na mensagem |
| F4 | OFX importado duas vezes | FITID impede duplicata; conciliação automática casa 2 de 3 |
| F5 | Saldo do sistema × saldo do banco | Diferença = a tarifa ainda não lançada |
| F6 | Transferência entre contas | Move caixa nas duas contas, não aparece no DRE |
| F7 | Resultado mensal e aging | Receita, despesa e faixas de atraso por entidade |
| F8 | Painel e projeção de caixa | Saldo, a pagar, a receber, saldo projetado dia a dia |
| F9 | Ciclo de caixa | Dias entre compra, embarque, venda e recebimento; capital na rua |

## O controle financeiro

Este é o foco inicial, e é o que `003` e `007` entregam.

**Um único conceito de dinheiro.** `lancamento` é a obrigação (a pagar ou a
receber); `baixa` é o dinheiro que efetivamente andou. Não existe tabela de
"recebimento" à parte — duas formas de registrar entrada de caixa no mesmo banco
viram, mais cedo ou mais tarde, dois saldos diferentes para a mesma conta.

**Saldo nunca é campo gravado.** `vw_saldo_conta` calcula saldo do sistema
(inicial + baixas) e saldo do banco (inicial + extrato) lado a lado, e mostra a
diferença. É esse número que a operadora olha no fim do dia.

**Nada é redigitado.** A compra confirmada gera o título a pagar e, havendo conta
ativa, já o quita — a compra é paga em PIX na hora. A venda gera o título a
receber. Ambos os triggers são idempotentes: reconfirmar não duplica.

**Venda de balcão × venda da leva (`9016`).** São duas tabelas de propósito.
`venda` é a leva vendida à refinaria: contraparte obrigatória, título 1.1, entra
na margem da leva. `venda_balcao` é a loja vendendo qualquer coisa — peça, item,
serviço — com itens livres (`venda_balcao_item`, sem estoque) e cliente opcional
(nulo = consumidor final). Na confirmação nasce um título a receber na categoria
**1.2**, no valor Σ itens − desconto calculado no banco: à vista já baixado na
conta escolhida (ou na primeira ativa), a prazo em aberto até o vencimento.
Confirmada, só NF e observação mudam. Cancelar exige motivo e cancela o título;
é recusado se o recebimento já foi conciliado ou se houver baixa lançada à mão —
essas se desfazem antes. A `9017` exercita tudo isso dentro de um bloco que se
desfaz sozinho.

**Venda importada da NF-e de saída (`9032`).** A nota emitida no Bling (buscada pela
integração ou enviada em XML) vira `venda_balcao` confirmada — inclusive a nota para a
refinaria, decidido em 29/09/2026, já que o ciclo do ouro está fora do escopo. A chave de
acesso é única enquanto a venda não é cancelada (`venda_balcao_nf_chave_uk`, espelho da
`compra_nf_chave_uk` da `9030`). `fn_importar_venda_nfe` faz tudo numa transação — acha ou
cadastra o cliente pelo CPF/CNPJ, cria a venda, os itens e confirma — para não sobrar
rascunho que o operador não pode apagar; é `security definer` porque cadastro de cliente é
de admin pela policy da `9013`, com a guarda `fn_exigir_operador()`.

**Nota cancelada no Bling (`9055`, 29/10/2026).** Cancelar uma compra confirmada desfaz o
financeiro, como na venda de balcão: o trigger `compra_cancelada_trg` apaga a baixa
automática (a que tem o mesmo `created_at` do título) e cancela o título. É recusado se a
baixa já foi conciliada, se há baixa lançada à mão ou se a compra está numa leva. A NF-e
cancelada no Bling chega pelo webhook ou pela varredura (que lista também a situação 2) e
passa por `fn_bling_cancelar_nota`. A função cancela a compra ou a venda da chave, com o
motivo "NF n cancelada no Bling", e grava `cancelada` em `integracao.bling_nota`. Se o banco
recusar, grava `erro` com o motivo, e a varredura tenta de novo. A compra ou venda continua na
lista, marcada como cancelada, e sai dos totais, do saldo e do DRE.
Desde a `9058` (06/11/2026), se a compra ou venda da chave já estava cancelada (à mão, antes da
`9055`), o registro fica `cancelada` com "já estava cancelada aqui", ligado a ela, sem tocar no
motivo gravado. Compra cancelada não oferece o PDF da DANFE: a tela esconde o botão e a ação
`danfe` de `bling-notas` recusa com 409.

**Painel por período (`9033`).** `fn_painel_periodo(entidade, de, ate)` devolve numa chamada o
Painel inteiro do período escolhido (nulos = tudo): compras e vendas com data no período;
títulos operacionais com **vencimento** no período — previsto, quitado, a vencer e vencido
(saldo com vencimento antes de hoje); o caixa como ponte — saldo no início + entradas −
saídas + contas abertas = saldo no fim, com o fim nunca depois de hoje, pela mesma conta da
`vw_saldo_conta` numa data; extrato do período sem conciliação; alertas abertos do período,
datados pela compra que os gerou. A própria migration confere que a ponte fecha e que "tudo"
bate com a `vw_saldo_conta`.

**Baixar pelo extrato — conciliação N:1 (`9034`).** Revisita o "1-para-1": a validação de
29/09/2026 no banco (agosto, Dex Gold) mostrou que a refinaria paga várias notas numa TED só
(nenhuma das 37 entradas fechava com um título; 4 fecham com uma combinação única, 71% do
valor) e que as saídas das compras já têm baixa, mas empatam no valor. Uma linha do extrato
agora concilia com várias baixas — a baixa segue conciliando uma vez só — e a soma tem de
fechar com a linha, conferida no commit por um constraint trigger adiado.
`fn_sugestoes_extrato(conta)` propõe o que cada linha é (baixa já lançada, ranqueada por nome
no extrato e data; ou 1 a 3 títulos em aberto que somam o valor), com "certa" ou "provável";
`fn_baixar_pelo_extrato` e `fn_conciliar_extrato` gravam o que a operadora aceitou, numa
transação. Nada é baixado sem clique.

**Compra de empresa (`9035`).** A compra nasceu para o ouro comprado de pessoa física, mas a
L'Femme também compra de empresas (NF-e de entrada com destinatário CNPJ). Quem vende continua
sendo o "cliente" da compra: PF em `pessoa` (como sempre), PJ em `cliente` (que já aceita CNPJ).
`compra.cliente_id` entrou e `pessoa_id` deixou de ser obrigatório — exatamente um dos dois.
As regras de `fn_avaliar_compra` são de PF (teto de isenção por CPF, CPFs no mesmo dia e endereço)
e não se aplicam à compra de CNPJ. O título a pagar vai para a categoria **2.6 Compra PJ**, ao lado
da 2.1 Compra PF. `fn_garantir_cliente` acha ou cadastra o cliente pelo documento na importação.

**Login de consulta (`9036`/`9037`).** O papel `consulta` lê tudo e não escreve nada. Toda
policy de SELECT passou de `pode_operar()` para `pode_consultar()` (usuário ativo com qualquer
papel); a escrita ficou onde estava — `pode_operar()`, `pode_supervisionar()`, `is_admin()` e
`fn_exigir_operador()` —, então o consulta é recusado pelo banco em qualquer insert, update,
delete ou RPC que escreve. `fn_painel_diario` dá vendas, entradas e saídas por dia (por mês
acima de 62 dias) para o gráfico do Dashboard do operador; `fn_cadastrar_usuario(email, nome, papel)` liga um
login de Authentication a um papel, pelo SQL Editor ou por admin.

**Login automático e dois papéis (`9038`/`9039`, 01/10/2026).** O trigger
`trg_usuario_de_login` em `auth.users` cria a linha em `usuario` para todo login novo, como
`operador` ativo — antes o app abria vazio até alguém rodar `fn_cadastrar_usuario`. O portal
passou a ter só `admin` (escreve) e `operador` (só lê, o antigo consulta): `pode_operar()` e
`pode_supervisionar()` viraram só admin. Na `9041` o enum `papel_usuario` foi recriado só com
`admin` e `operador`: `supervisor` e `consulta` deixaram de existir. Liberar uma escrita ao operador é trocar a policy
ou a guarda daquela escrita para `fn_papel_atual() in ('admin', 'operador')`, uma a uma.

**Guardas que evitam saldo errado:**

- Baixa não pode exceder o saldo do lançamento (duplo clique na tela de quitação).
- Conciliação confere conta e sinal por baixa, e a soma das baixas com a linha do extrato (N:1 desde a `9034`).
- FITID único por conta: o OFX pode ser reimportado todo dia sem medo.
- Conciliação automática só casa o inequívoco — mesma conta, mesmo valor, data
  dentro da tolerância e **um único** candidato dos dois lados. Com dois
  candidatos, não decide: errar aqui é pior do que dar trabalho.

**Views prontas para tela:** `vw_lancamento` (saldo, situação, dias de atraso),
`vw_aging` (faixas de vencido), `vw_saldo_conta`, `vw_fluxo_caixa`
(realizado × previsto), `vw_dre` e `vw_resultado_mensal`, `vw_extrato_pendente`,
`vw_baixa_pendente`, `vw_painel_financeiro`. Mais `fn_projecao_caixa(entidade, dias)`
e `fn_conciliar_automatico(conta, tolerancia)`.

**Transferência e sócio ficam fora do DRE.** `categoria.operacional = false` nas
categorias de transferência e de aporte/retirada: movimentam caixa, não são
resultado. `fn_transferir()` cria os dois lançamentos ligados com suas baixas.

**O ciclo de caixa é o número que faltava.** A compra é paga em PIX na hora; a
Alpha paga 30 dias depois da venda; e entre os dois há o tempo até o embarque da
leva — 17 dias em média na base histórica, 41 no pior caso. O ciclo completo fica
em torno de **47 dias**, chegando a **71**. Com volume de ~R$ 271 mil/mês, isso é
uma necessidade de giro entre R$ 425 mil e R$ 642 mil, financiada pela própria
empresa. `vw_ciclo_caixa` mede operação a operação e `vw_capital_empatado` mostra
quanto está na rua agora.

## Placeholders a trocar antes de produção

Estão todos em `0006_seed.sql`, marcados com `PLACEHOLDER`:

- **Segunda empresa** — nome, CNPJ e regime. É um `update` numa linha; nada no
  schema depende do nome dela.
- **Dex Gold** — razão social completa, CNPJ e regime.
- **PF do sócio** — nome e CPF.
- **Contraparte** — CNPJ da Alpha Minerals. (Alpha Minerals e Aurora são a mesma
  empresa; os dois nomes já estão em `apelidos`.)

Calibrar também, com o histórico real, antes de ligar os bloqueios:

- `fator_max_custo_grama_fina` (0,95) e `fator_min_custo_grama_fina` (0,35)
- `desvio_teor_tolerado` (0,08)
- `dias_prazo_apuracao` (45)
- `dias_prazo_recebimento` — já definido em **30 dias** (prazo da Alpha)

E alimentar `cotacao` — sem cotação do ouro, as regras de preço não avaliam nada
(elas silenciam em vez de bloquear, de propósito).

## Decisões que valem saber

**Teto de R$ 35.000 é mensal, e é parâmetro.** A isenção de ganho de capital na
alienação de bens de pequeno valor é apurada por mês-calendário. O arquivo da
contraparte soma a vida inteira do CPF — na base real, o CPF 331.500.440-49
aparece com o teto "esgotado" somando R$ 30.000 de julho com R$ 5.000 de agosto,
quando pela regra os dois meses estavam livres. Aqui o corte é mensal. E como a
isenção é benefício do vendedor pessoa física, não obrigação de quem compra, o
valor vive em `parametro` com vigência, não numa constraint.

**Acima do teto a compra segue, sem justificativa** (decisão de 23/10/2026, `9049`).
O alerta `limite_mensal` passou de bloqueio a aviso: informa, mas não segura a compra
nem a importação do Bling. O único bloqueio que sobrou na compra é o custo por grama
fina acima da cotação (`custo_grama_fina_alto`).

> ⚠ **Base legal a confirmar (23/10/2026).** A referência usada é a isenção de ganho
> de capital na venda de bens de pequeno valor, até R$ 35.000 por mês (Lei
> 11.196/2005, art. 38). A citação veio do conhecimento do assistente, não de
> documento do projeto. Falta o contador da ContMax confirmar a lei e se ela se
> aplica à venda de ouro/joia por pessoa física. O limite do aviso (85% do teto)
> não é parâmetro: está fixo em `fn_avaliar_compra` (`9035`).

**O teto é contado por empresa compradora** (decisão de 24/09/2026, migration `9020`).
O mesmo CPF vendendo R$ 20.000 à Dex Gold e R$ 20.000 à L'FEMME no mesmo mês aparece
com R$ 20.000 em cada uma. `fn_acumulado_mes` recebe a entidade como primeiro
parâmetro, e as regras R3 (valor idêntico no dia) e R4 (agrupamento por endereço)
também só comparam compras da mesma empresa.

**Entidades não se conversam.** Tudo que movimenta dinheiro ou ouro tem `entidade_id`,
inclusive `alerta` (`9018`, derivado por trigger). Uma baixa só entra em conta da
mesma empresa do lançamento (`9019`). Dinheiro entre empresas é transferência
(`fn_transferir`): dois lançamentos, cada um com a baixa na conta da própria empresa.
Cadastros de pessoas, clientes, fornecedores e o plano de contas são compartilhados.

**Lançamento manual tem regra no banco** (`9023`). Categoria obrigatória e da mesma
natureza, competência sempre no dia 1, conta prevista da mesma empresa. Depois de
criado, empresa e natureza não mudam; automático só muda na origem; cancelado não
volta; com baixa, não cancela e o valor não desce abaixo do baixado. As regras só
valem para escrita vinda do app (`current_user = 'authenticated'`), porque são as
funções `security definer` da operação que mantêm os lançamentos automáticos.

**Transferência escolhe a categoria pelo tipo de movimento** (`9027`). Entre contas da
mesma empresa ou entre empresas: 3.4 na saída e 3.3 na entrada. PF do sócio → PJ: a
entrada é 3.1 Aporte do sócio. PJ → PF do sócio: a saída é 3.2 Retirada do sócio. Tudo
fora do DRE. Cancelar (`fn_cancelar_transferencia`, só supervisão) cancela os dois
lançamentos e mantém as baixas — as views de saldo e fluxo já ignoram lançamento
cancelado — e é recusado se alguma baixa já foi conciliada com o extrato.

**Bloqueio não é parede.** Um alerta de bloqueio impede confirmar a compra até
que alguém escreva uma justificativa em `compra.override_motivo`. A justificativa
fica gravada, e o alerta continua no histórico. Travar de vez uma operação
legítima seria pior do que o problema.

**Alertas não se apagam.** Não há policy de `delete` em `alerta` para papel
nenhum. Tratar um alerta exige escrever a tratativa — é constraint na tabela.

**A apuração vem de arquivo de terceiro.** Cada importação é registrada com hash
em `importacao_apuracao`, e qualquer alteração posterior de peso fino ou teor cai
em `apuracao_historico`. É a defesa possível contra uma planilha que a contraparte
pode editar sem aviso — mas é remendo. O certo é pedir a eles um documento de
apuração por leva.

**Histórico financeiro não sai em cascata** (`9040`, 01/10/2026). Apagar um
`lancamento` com baixa, uma `baixa` ou `extrato_item` conciliado, uma `compra` com
apuração ou alerta, uma `apuracao` com histórico, ou uma `leva` com alerta é
**recusado pelo banco** (`on delete restrict`). Antes era `cascade`: um delete no
Table Editor levava pagamentos, conciliações e alertas junto, em silêncio. Para
apagar de verdade, apaga-se o filho primeiro, de propósito. Itens sem valor
próprio (`compra_item`, `venda_balcao_item`, contatos, `documento`, `venda_nota`,
`atendimento_midia`) continuam em cascata. Na mesma migration, `fn_apuracao_historico`
virou `security definer`: sem isso o trigger batia no RLS de `apuracao_historico`
(que não tem policy de INSERT) e corrigir uma apuração dava erro.

**Pureza é snapshot.** `compra_item.pureza_declarada` guarda a pureza no momento
do lançamento. Se a tabela `teor` mudar amanhã, o histórico não se reescreve.

**Pureza da operação, não teórica (`9050`, 28/10/2026).** 10k 0,41 · 12k 0,41 ·
14k 0,58 · 16k 0,66 · 18k 0,71 · 20/21k 0,80 · 22k 0,91 · 24k 0,99. O antigo
"10/12k" virou 10k (mesmo id), e o 12k nasceu separado. Por decisão do usuário,
a `9050` recalculou a `pureza_declarada` de todo o histórico, abrindo uma
exceção única ao snapshot. "20/21k" continua sendo uma faixa. A **prata** é um
teor da compra que soma no peso da nota, mas fica fora de todo cálculo de ouro
fino (`vw_compra`, `vw_movimento_ouro`, `fn_teores_periodo` filtram
`metal = 'ouro'`). **Outros metais** (`9051`/`9052`, `metal = 'outros'`, id 90)
segue a mesma regra da prata, só para controle. O valor novo do enum ficou numa
migration separada porque o Postgres não deixa usá-lo na mesma transação que o
criou. Detalhes em `docs/client/calculo-ouro-puro.md`.

**`compra.enviado` (`9053`, 28/10/2026).** Sim/não marcado à mão em Compras,
só para controle: sem data e sem ligação com leva/lote. Admin e operador marcam
(policy `compra_upd`), o dono só vê. Nenhum trigger de `compra` olha a coluna. A
DANFE da compra vem do Bling pela ação `danfe` da `bling-notas`, que acha a nota
pela `nf_entrada_chave` numa janela de ±7 dias.

## Papéis

Desde `9044`/`9045` (22/10/2026), quatro — dois da ContMax, dois do cliente:

| Papel | Pode |
|---|---|
| `admin` | Tudo, inclusive Cadastros (empresas, contas, categorias, fornecedores, clientes, cotação, parâmetros, integrações) e usuários. |
| `operador` | Grava todo o financeiro (lançamentos, compras, vendas, baixas, conciliação, importações, apuração, exclusões). Não grava Cadastros. ⚠ Até a `9045` operador era só leitura. |
| `dono` | Lê todo o financeiro; não grava nada. Abre demandas (`9046`). |
| `funcionario` | Não lê o financeiro. Só as demandas atribuídas a ele ou criadas por ele. |

Funções: `pode_operar()` = `pode_supervisionar()` = admin ou operador; `pode_consultar()` =
admin, operador ou dono; `is_admin()` guarda os Cadastros. `fn_pode_ler()` é a leitura dentro
de RPC `security definer` (os de leitura usavam `fn_pode_executar()`, que é de quem escreve).

**Alcance:** `usuario_entidade (usuario_id, entidade_id)` liga dono e funcionário às empresas/PFs;
`fn_pode_ver_entidade(id)` é verdadeira para admin/operador ou para quem tem a linha. Hoje só
`entidade_sel` e as demandas usam o alcance — o dono lê o financeiro inteiro por
`pode_consultar()`, porque os donos veem as 4 entidades. Se um dono tiver de ver só parte, as
policies `_sel` das tabelas com `entidade_id` passam a `fn_pode_ver_entidade(entidade_id)`.

Login novo nasce `funcionario` (o papel que não vê nada); o trigger `usuario_ultimo_admin`
recusa tirar ou desativar o último admin ativo. Papel e empresas se trocam em Cadastros ›
Usuários (`fn_usuarios()`, só admin).

RLS ligado em todas as tabelas, sem nenhuma policy `using (true)`: toda leitura do financeiro
passa por `pode_consultar()`.

## Demandas (`9046`, 22/10/2026)

Trabalho atribuído a um login, nos moldes de Demandas Fiscais do portal ContMax — mas com o
responsável por id, a visibilidade garantida pelo banco e uma linha do tempo.

- **`demanda`**: título, descrição, `entidade_id` (nulo = interna da ContMax), `responsavel_id`,
  `criado_por` (o trigger força `auth.uid()`), situação (`pendente`, `em_andamento`,
  `concluida`, `cancelada`), prioridade (`normal`, `alta`, `urgente`), prazo, `concluida_em`
  (preenchida pelo trigger; constraint amarra à situação). **Não se apaga** — cancela.
- **Quem vê** (`fn_demanda_visivel`): admin/operador todas; dono as das empresas do alcance dele
  (`usuario_entidade`) e as que criou ou recebeu — interna não; funcionário só as que recebeu
  ou criou.
- **Quem faz:** cria admin, operador e dono (só em empresa do alcance). Altera quem vê; o
  funcionário só muda a situação e não cancela (trigger `demanda_regras`). O dono não move a
  demanda para empresa fora do alcance dele, nem para interna (`9047`, achado da revisão de
  segurança). Responsável dono ou funcionário precisa estar ligado à empresa da demanda.
- **`demanda_evento`**: linha do tempo imutável. Criação, situação, responsável, prazo e anexo
  entram por trigger `security definer`; pela API só entra `comentario`, com `autor_id = auth.uid()`.
- **`demanda_anexo`** + bucket privado `demandas` (20 MB por arquivo), caminho
  `{demanda_id}/{uuid}-{nome}`; storage e tabela usam a mesma regra de quem vê
  (`fn_pode_ver_demanda_caminho`). Remove quem enviou ou a ContMax.
- **`fn_pessoas_demanda()`**: nomes para a tela (`usuario_sel` só mostra a própria linha) —
  admin/operador veem todos; dono/funcionário veem a ContMax e quem divide empresa com eles.

### Demandas fixas (`9048`)

- **`demanda_modelo`**: tarefa que se repete todo mês. Prazo por `dia` do mês (mês mais curto
  cai no último dia) ou, com `dia_util`, o N-ésimo dia útil (segunda a sexta; feriado não
  entra; `fn_prazo_modelo`). Só admin/operador lê e escreve. Não se apaga: desativa.
- **`fn_gerar_demandas_mes(competência, modelo)`**: uma demanda por modelo ativo por mês
  (`unique (modelo_id, competencia)`, então rodar de novo não duplica). O título leva o mês
  ("… — 11/2026"). pg_cron `demandas-fixas` todo dia às 09:00 UTC (06:00 de Brasília); criar ou
  reativar um modelo gera o mês corrente na hora — **desde a `9054`, mesmo que o dia do mês já
  tenha passado** (nasce atrasada, como lembrete; antes só começava no mês seguinte, e a fixa
  parecia não funcionar). Responsável desativado ou desligado da empresa: a demanda nasce sem
  responsável, em vez de travar as outras.
- A demanda gerada é comum (`modelo_id` e `competencia` preenchidos): editar ou cancelar não
  mexe no modelo, e mudar o modelo não mexe nas já geradas.

### Avisos (`9054`)

- **`notificacao`**: o sino do cabeçalho. Nasce de dois lugares, nunca da API:
  trigger `demanda_evento_notificar` (cada evento da linha do tempo) e o pg_cron
  `demandas-prazos` às 09:05 UTC (`fn_avisar_prazos_demandas`: prazo hoje e venceu ontem, um
  aviso por pessoa por dia — índice único com `referencia`).
- **Quem recebe:** o responsável e quem criou a demanda, menos quem fez a ação. Atribuição
  (criar ou trocar o responsável) vai só para o novo responsável; o criador recebe "passou
  para Fulano". Sem autor (cron, fixa gerada) ninguém é tirado da lista.
- Cada um só lê as suas; pela API só se grava `lida_em` (grant de coluna). Sem insert nem
  delete. RLS `enable`, não `force`, pelo mesmo motivo do `alerta`.
- No front: `Notificacoes.tsx` (sino, consulta a cada 60 s) abre `/demandas?abrir=<id>`.
  A caixinha `CheckConcluir` (lista e Fixas; o quadro saiu em 29/10/2026) conclui com um clique e oferece Desfazer.

## Pessoa física: gastos por categoria (`9059`–`9061`, 11/11/2026)

A PF (Gabriel, Laura) não usa aging nem saldo de banco: o extrato é importado à mão,
então o saldo nunca estaria certo. A pergunta é **quanto entrou, quanto saiu e com o quê**.

- **Modelo:** toda linha do extrato da PF vira lançamento + baixa + conciliação
  (`fn_lancar_pelo_extrato`). A categoria mora no lançamento, como em todo o resto: não há
  categoria paralela no `extrato_item`. `lancamento.pelo_extrato` (`9060`) separa o gasto
  realizado (veio do extrato) da conta a pagar (fixa ou lançada à mão).
- **Categorias:** `categoria.escopo` (`pj` | `pf` | `ambos`). PF: `6.x` entradas por origem
  (Retirada Dex Gold, Retirada L'FEMME, Outras) e `7.x` gastos (Igreja e doações, Moradia,
  Alimentação, Carro, Saúde, Funcionários da casa, Laura, Cartão de crédito, Outros,
  **Não identificado** `7.99`). Transferência entre contas próprias (`3.3`/`3.4`, `ambos`) fica
  fora do entrou/saiu.
- **Regras:** `categoria_regra` (trecho do extrato, sem acento e maiúsculo → categoria). Só
  sugerem; o operador confere em Gastos → A classificar e pode criar regra ("Sempre assim").
  O próprio nome da PF vira transferência entre contas; o nome da Laura, a categoria Laura.
- **Contas fixas:** `lancamento_modelo` no desenho da `demanda_modelo`. Gera o título do mês
  corrente e do seguinte (pg_cron `lancamentos-fixos`, 06:10 de Brasília, e ao criar/reativar),
  idempotente por `unique (modelo_id, competencia)`. Com `valor_variavel`, a baixa pelo extrato
  ajusta o valor do título ao que foi pago. Desativar cancela os títulos futuros sem baixa.
- **Leitura:** `fn_pf_resumo` e `fn_categorizar_extrato` são *security invoker* (o RLS filtra) e
  guardam com `pode_consultar()`. ⚠ `fn_pode_ler()` **não** serve em função invoker: ela só é
  executável dentro de *security definer* — foi o erro corrigido pela `9061`.
- **Tela:** com entidade PF, `/lancamentos` vira **Gastos** (`src/client/pf/`) e o painel PF
  mostra entrou/saiu, "para onde foi o dinheiro" e as contas do mês, com o aviso "extrato até"
  por conta (independe do filtro de período).
- **Corrigir pelo Painel (`9084`, 09/12/2026):** o diálogo da categoria lista baixas. Duas
  *security definer* de escrita (`fn_exigir_operador()`, revogadas de `public` e `anon`), para
  não ficar nada pela metade: `fn_excluir_movimento(baixa, motivo)` apaga a conciliação, as
  baixas do lançamento e o cancela (não apaga a linha; recusa automático e linha do extrato
  dividida com outro lançamento); `fn_editar_movimento(baixa, descrição, data, valor)` muda a
  descrição sempre e data/valor só sem conciliação, com uma baixa e sem juros/desconto — sobe o
  valor do título antes da baixa por causa do `baixa_nao_excede`.

## Usuários cadastrados pelo dono (`9066`, 13/11/2026)

- `fn_empresas_do_usuario(uid)` (só service_role): admin/operador → todas as empresas ativas;
  dono/funcionário → as de `usuario_entidade`; dono sem nenhuma linha → todas.
- `fn_usuarios()`: admin vê todos; dono vê a si mesmo e os funcionários/donos ligados a alguma
  empresa dele. As policies de `usuario`/`usuario_entidade` continuam só admin: o dono grava pela
  Edge Function `usuarios`, que confere as regras e usa a service role.

## Remessa à Aurora (`9065`, 13/11/2026)

- **Arquivos da compra em `documento`** (tabela do MVP que o front nunca usou): `identidade`,
  `foto_balanca`, `danfe_entrada` (NF anexada à mão), `comprovante_pagamento`; coluna `nome` (nome
  original). Constraint: `storage_path` começa por `compra_id/`. Bucket privado `remessa` com
  `allowed_mime_types` PNG/JPG/PDF e 20 MB.
- **Quem anexa:** `fn_pode_anexar_compra` = `pode_operar()` ou funcionário com
  `fn_pode_ver_entidade` da empresa da compra. As policies `documento_*_func` e `remessa_*` do storage
  somam isso às policies gerais (dono lê por `pode_consultar`). Funcionário remove só o que enviou.
- **O que falta:** `fn_compra_faltando` (interna) — Documento, Balança, Nota Fiscal (sem anexo **e**
  sem chave para buscar a DANFE no Bling), Comprovante. Não é `vw_dossie.completo`, que exige ficha.
- **Lista sem valor:** `fn_remessa_pendencias(entidade, de, ate, compras[])`, só compras
  confirmadas; o funcionário não lê `compra`, então é por aqui que a tela dele lista.
- **Histórico:** `remessa` (nº sequencial por empresa) + `remessa_compra` (com o `faltando` da hora).
  Só leitura pela API; grava-se por `fn_registrar_remessa` (operador), que recusa cancelada/rascunho/
  outra empresa e marca `enviado = true`. `fn_remessas` lista para a tela.
- **Uma compra, uma remessa** (`9072`, 14/11/2026): índice único `remessa_compra(compra_id)` e
  `fn_registrar_remessa` recusa, com nome e nº, a compra que já está em remessa. A antiga nº 12 era a
  11 refeita com mais uma NF: a NF 63990412 foi para a 11 e a 12 saiu. `remessa.situacao`
  (`montada` | `enviada` | `parada`) + `enviada_em`; remessa nova nasce `montada`. As levas 1–9
  entraram pela `9073`, cruzadas pela chave de acesso da DANFE no nome do arquivo
  (`.claude/skills/remessa-aurora`).
- **Peso do ouro à parte** (`9074`, 16/11/2026): `vw_compra.peso_ouro_g` (gramas brutas dos itens de
  ouro; sem teor informado, o peso da nota) e `peso_outros_g` (prata, platina, outros). `peso_bruto_g`
  continua sendo o peso da nota inteira. Remessa, planilha da Aurora e o Peso de Compras usam
  `peso_ouro_g`; `fn_registrar_remessa` recusa compra com teor informado e nenhum grama de ouro.
- ⚠ Função nova em `public` recebe EXECUTE de `anon` pelos default privileges do Supabase, não só
  de `public`: as três RPCs da remessa revogam `from public, anon`.
- **Ouro adicional** (`9085`, 18/12/2026): `remessa_adicional` (remessa, descrição, teor, gramas
  brutas, `pureza` copiada de `teor.pureza` por trigger **só para teor de ouro**, `gramas_finas`
  gerada). É o ouro que vai na leva **sem NF**: moedas, ouro puro, sobras. O que foi comprado de CPF
  continua precisando de NF e vai como compra. Isso veio do "LEVANTAMENTO FÁBRICA": MOEDAS 22k 58,8 g,
  OURO 10 10k 5 g e OURO PURO 24k 1 g. `fn_registrar_remessa` ganhou `p_adicionais jsonb`
  `[{descricao, teor_id, gramas}]`, gravado na mesma transação, e continua exigindo ≥ 1 compra.
  `fn_remessa_adicionar` / `fn_remessa_remover_adicional` só com a remessa **montada**. Teor fora do
  metal da remessa é recusado. A inserção mora em `fn_remessa_inserir_adicional`, que não é RPC
  (revogada de `authenticated`). Leitura pela tabela (`pode_consultar()`), sem policy de escrita;
  excluir a remessa leva os adicionais (`on delete cascade`).
- **Tipo de remessa** (`9087`, 18/12/2026; a `remessa_avulsa` da `9086` saiu): `remessa.tipo` = `exportacao` (a venda,
  numerada por comprador) ou `avulsa` (numerada por empresa, índices únicos parciais por tipo). Na avulsa, `remessa_compra_item`
  (remessa, compra, teor, gramas brutas, `pureza` só de ouro, `gramas_finas` gerada) guarda quanto de cada teor da NF foi;
  `fn_registrar_remessa(+ p_tipo, p_quantidades)` confere cada quantidade contra `compra_item` (≤ o que a NF tem, teor da NF e
  do metal). `remessa_compra` continua sendo gravado, então a trava do "Vendido para" (`9080`) e Excluir remessa valem igual.
  **A NF inteira trava** (decisão do usuário): a avulsa recusa compra em qualquer remessa, e a exportação recusa compra em
  avulsa. `fn_remessa_pendencias` separa: `ultima_remessa`/`remessa_ouro`/`remessa_outros` só de exportação, mais
  `avulsa_numero` e `avulsa_gramas`; `fn_remessas` devolve `tipo`.
- **Retornar a avulsa** (`9088`): `fn_retornar_remessa(remessa, data)` põe `situacao = retornada` + `retornada_em` (check: só
  avulsa) e `remessa_compra.ativa = false` nas linhas dela. O índice único `(compra_id, parte)` passou a ser só `where ativa`, e
  `fn_registrar_remessa`, `fn_remessa_pendencias`, a trava da `9080` e `fn_excluir_remessa` olham só as linhas ativas. As
  compras voltam a `enviado = false`. O histórico (`fn_remessas`, que devolve `retornada_em`) mantém as NFs e as quantidades.

## Venda Aurora e autor do lançamento (`9067`, `9068`, 13/11/2026)

- **`9067`:** categoria **1.3 Venda Aurora** (receber, filha de 1). `fn_categoria_da_venda(cliente)`
  devolve 1.3 quando o cliente é a AURORA MINERALS (CNPJ 52285473000186) e 1.2 nos demais;
  `fn_trg_venda_balcao_lancamento` passou a usá-la (o resto igual à 9016). As 18 vendas à Aurora
  que já existiam foram para 1.3. A função não é RPC (revogada de `public`, `anon`, `authenticated`).
- **`9068`:** `fn_autores_lancamentos(ids[])` → nome de quem lançou e quando. O RLS de `usuario`
  só mostra a própria linha, e Pagar / Receber precisa dizer "lançado por Contmax Financeiro em
  28/10". Só para `pode_consultar()` e empresa visível (`fn_pode_ver_entidade`).

## Outros e saldo na data do extrato (`9069`, 13/11/2026)

- Categoria **2.9 Outros** (pagar, PJ): com "2 Custos e despesas", as duas únicas do Novo lançamento a pagar da PJ.
- `vw_saldo_conta.saldo_sistema_no_extrato`: saldo inicial + baixas até `ultimo_extrato`. A Conciliação compara
  banco e sistema nessa data (na Dex, 31/08: −5.822,84), não o sistema de hoje contra o banco de agosto (−233 mil).

## Conta que paga as compras (`9070`, 13/11/2026)

- `conta.paga_compras` (índice único parcial: uma ativa por empresa). `fn_trg_compra_lancamento` baixa a
  compra em `order by paga_compras desc, created_at` — a marcada, ou a primeira como antes. Venda à vista
  continua na primeira conta (9016/9067).

## Próximos passos

1. Trocar os placeholders e calibrar os parâmetros com o histórico.
2. Reconciliar a cópia local da planilha de reciclagem contra o arquivo-mestre da
   contraparte, linha a linha, **antes** da carga inicial. São 119 operações. Se a
   carga sair da cópia local do jeito que está, o banco nasce sem receita nenhuma.
3. Importador da planilha de apuração (com hash) e parser de OFX alimentando
   `extrato_item` — o schema e a conciliação já esperam por eles.
4. Front: caixa de entrada do WhatsApp e a tela de lançamento com grama fina,
   custo por grama fina e acumulado do mês calculados enquanto a operadora digita.
