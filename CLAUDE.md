# CLAUDE.md — Dex-Gold (cliente 1 do Administra360)

Portal financeiro da **Dex-Gold**, cliente de BPO de ouro da **ContMax**. Este repo é o
**cliente número 1** da plataforma white-label **Administra360**.

- Repo deste cliente: `github.com/ContMax/dex-gold`
- Repo base (o produto): `github.com/ContMax/administra360` — clone local em
  `C:\Users\rodol\Documents\administra360`
- Subdomínio previsto: `dexgold.administra360.com.br`

> **Estado em 10/09/2026.** O repo saiu de dentro de um diretório não-versionado e agora vive
> sozinho em `Documents\dex-gold`. O código continua sendo o MVP original (`7965047`, tag
> `v0-mvp`) — **nada de arquitetura white-label chegou aqui ainda**: não existe `upstream`
> configurado nem `src/client/`. Isso acontece na Fase 4, depois que a base tiver schema próprio.
>
> O que mudou desde então: as migrations foram renumeradas para `0001`–`0007`, o `client.ts`
> passou a falhar alto quando falta configuração, e **o schema foi aplicado no Supabase de
> produção**.

---

## ⚠ Banco de PRODUÇÃO

Projeto Supabase `rjkbqfchdisrxtuqojfh`, em organização própria. **Não há ambiente de
desenvolvimento** — este projeto é o único, e é o que os usuários vão usar.

Aplicado em 10/09/2026 por `supabase db push --linked`, **sem `--include-seed`**: as 9
migrations (`0001`–`0007`, `9001`, `9002`), sem uma linha de dado fictício. As tabelas de
referência vieram da `0006` (9 teores, 6 parâmetros, 12 categorias, 3 entidades, 1 contraparte);
toda tabela operacional está zerada.

Consequências que valem mais que qualquer conveniência:

- **Nunca `supabase db reset`.** Recria o banco do zero. Vale para sempre neste projeto.
- **Nunca rodar `smoke.sql` / `npm run db:test` contra ele.** Os testes inserem compras, levas e
  apurações, e dependem de `db reset` para limpar. Ficam restritos a ambiente local com Docker.
- **Nunca `--include-seed`.** `seed/demo.sql` são 434 linhas de operação fictícia mais um
  usuário `demo@dexgold.com.br` com senha `demo1234` e papel admin.
- A reestruturação da Fase 4 terá que vir por migrations **aditivas**, com dados reais dentro.

`supabase db push` conecta direto no Postgres remoto e **não precisa de Docker**. Já
`supabase db dump` precisa — ele roda `pg_dump` em container.

### Postura de segurança do projeto (10/09/2026)

- **Cadastro público desligado** (`disable_signup: true`, verificado pela API). Conta nova só
  pelo painel.
- **Funções `SECURITY DEFINER` que escrevem não são mais alcançáveis por `anon`.** Estavam:
  `fn_transferir`, `fn_conciliar_automatico`, `fn_avaliar_compra` e
  `fn_verificar_levas_sem_apuracao` executavam sem login e ignoram o RLS. Fechadas nas
  migrations `9004`–`9006`.
- ⚠ **Revogar de `anon` não basta.** Função nova recebe `EXECUTE` de `PUBLIC`, e todo papel é
  membro de `PUBLIC`. É preciso `revoke ... from public` e conceder de volta nominalmente. Foi
  exatamente esse o erro da `9005`, corrigido pela `9006`.
- ⚠ **Toda função nova em `public` nasce exposta como RPC.** Antes de criar qualquer
  `security definer`, decida quem executa — e revogue de `public`.
- **Guarda de operador dentro das funções — feito em 24/09/2026 (`9020`/`9021`).** Toda
  `security definer` que escreve chama `fn_exigir_operador()`; as de leitura filtram por
  `fn_pode_executar()`. Passa quem tem `pode_operar()`, `service_role`, ou nenhum JWT (o
  próprio banco: `db push`, SQL Editor, pg_cron). `fn_projecao_caixa`, que tinha ficado fora
  da `9006` e ainda executava para `anon`, foi fechada na `9021`. **Função nova
  `security definer` deve chamar `fn_exigir_operador()` e revogar de `public`.**
- **Auditoria de 01/10/2026** (RLS, views, RPC, limite de 1000 linhas): nada exposto, nenhuma
  tela perdendo linha. Os avisos do advisor que **ficam de propósito**: "RLS sem policy" em
  `integracao.*` (tokens; ninguém da API lê), "anon executa SD" em `is_admin`/`pode_*`/
  `fn_papel_atual`, e desde 22/10/2026 em `fn_pode_ver_entidade`/`fn_demanda_visivel`/
  `fn_pode_ver_demanda*` (devolvem false/null sem login; são chamadas dentro de policies, e
  revogar de `anon` trocaria a lista vazia por erro de permissão) e `rls_auto_enable` (event trigger, não é RPC).
- ⚠ **Produção estava na `9037` em 01/10/2026**, com o trigger da `9038` aplicado à mão (cria
  login como `consulta`). `9038`–`9040` sobem juntas pelo `db push` (a `9038` é idempotente).
  **Nunca rodar trecho da `9039` no SQL Editor:** o `update ... papel = 'operador'` sem a troca
  de `pode_operar()` da mesma migration daria escrita ao usuário de consulta. **Aconteceu em
  01/10/2026 às 17:08:** o usuário virou `operador` com o `pode_operar()` da `9037`. Visto pela
  auditoria antes de qualquer gravação, e fechado no mesmo dia aplicando `9038`–`9040` inteiras.
- ⚠ **`supabase db push --linked` dá 403** (`LegacyDbConfigLoginRoleStatusError`: a conta não
  tem privilégio no endpoint de login role). Em 01/10/2026 as `9038`–`9040` foram aplicadas
  pelo MCP do Supabase: os arquivos inteiros numa transação, mais o `insert` das versões em
  `supabase_migrations.schema_migrations`, para o histórico ficar igual ao do `db push`. A
  alternativa sem MCP é `supabase db push --db-url` com a senha do banco.
- **`9040`: histórico financeiro não sai em cascata.** Apagar lançamento com baixa, baixa ou
  extrato conciliado, compra com apuração/alerta é recusado pelo banco (`restrict`).
  Aplicada em produção em 01/10/2026.

---

## Leitura obrigatória antes de mexer

- `README.md` — como subir, os **8 critérios de aceite com números esperados**, as regras
  seguidas no front, e os **bugs conhecidos não contornados**.
- `SCHEMA.md` — as decisões de schema e o porquê de cada uma. É o documento mais denso do
  projeto e evita refazer discussões já resolvidas.
- No repo base: `docs/arquitetura-white-label.md` (o split objeto a objeto), `docs/stack.md`,
  `docs/acesso-e-permissoes.md`, `docs/pendencias.md`.

---

## Stack

Vite 8 · React 19 · TypeScript · Tailwind **3** · shadcn/ui · Supabase (Postgres + Auth + RLS)
· TanStack Query · react-router-dom 7 · recharts · sonner · date-fns.

Sem linter, sem Vitest, sem Edge Functions, sem exportação — tudo isso nasce na base e chega
aqui pelo merge. **Não adicionar nenhum deles aqui.**

**Exceção (29/10/2026): jsPDF.** `jspdf` + `jspdf-autotable` geram o relatório de compras por
quilate em Compras (`src/client/relatorioTeores.ts`, botão "Baixar relatório") — decisão do
usuário. Carregados só no clique (`import()` dinâmico, chunk à parte). O PDF repete a
`fn_teores_periodo` da tela, sem as porcentagens, e mostra o período sempre em datas.
Desde 05/11/2026 (`9057`) o resumo e o PDF contam só compras **confirmadas**; a aba não
mostra rascunho (filtro: Confirmadas · Canceladas · Todas, abrindo em Confirmadas) e o resumo
não tem mais %. Busca por cliente e modo "Por cliente" (`src/client/ComprasPorCliente.tsx`).
Resumo e PDF têm **Valor pago** no total de ouro e na prata/outros (`useValoresPeriodo`): a
nota tem um valor só, então a mista com ouro conta inteira no ouro; por quilate não há valor.

**Exceção (06/11/2026): exceljs + fflate — planilha da Aurora.** Quando a Dex vende o ouro à
AURORA MINERALS, informa a origem numa planilha deles no SharePoint ("OPERAÇÕES - REC JOIAS
VAREJO"). Em Compras (lista por data) há checkbox por linha e uma barra que age sobre as
**selecionadas ou, sem seleção, a lista inteira**: Relatório PDF (`src/client/relatorioCompras.ts`)
e DANFEs (.zip) — na Dex, **Baixar ZIP para Remessa** (ver abaixo). **Planilha .xlsx exige seleção** (o que vai para a Aurora é escolhido linha a linha);
**Copiar para a Aurora** fica na remessa à Aurora: após confirmar e no histórico, ao lado do ZIP e do
relatório (19/11/2026). A barra mostra, uma por linha: valor pago, ouro bruto, ouro puro e prata/outros. `compra.enviado` = já informado à Aurora (filtro "Enviado"
ao lado da situação). **Vendido para** (18/11/2026, `9077`, `src/client/aurora/CompradorDialog.tsx`):
clicar no "Não"/"Sim" abre a escolha do comprador — um cliente com **"Compra nosso ouro"**
(`cliente.compra_ouro`, Cadastros → Clientes; hoje só a AURORA) ou um nome livre
(`compra.comprador_nome`, fica só na compra; empresa se cadastra em Clientes). Trigger
`compra_comprador`: enviado sem comprador = AURORA (remessa, "Marcar enviadas" e Verificar
enviadas só gravam `enviado`); não enviado = sem comprador. **Cor por empresa compradora** (07/12/2026, `9082`): `cliente.cor` (#RRGGBB, Cadastros → Clientes → PJ com
"Compra nosso ouro": bolinha, hex e Copiar; lista dividida em Pessoa Jurídica · Pessoa Física) chega em
`vw_compra.comprador_cor`; a linha enviada é pintada com ela (`estiloEnviada` em `enviadoVisual.tsx`, texto claro/escuro
pela luminância; `linhaPintada` em `CompradorDialog.tsx`). Empresa sem cor = sem destaque; a Aurora vem com #2F5D6A.
Cor e logo da Alpha só para a Aurora
(`vendidaAAurora`, pelo `vw_compra.comprador_documento`); vendida a outra empresa mostra o nome,
fica fora do Verificar enviadas e da remessa. **Verificar enviadas** (`src/client/aurora/VerificarEnviadas.tsx`): a
planilha da Aurora é uma só e cumulativa, então ele lê a planilha **baixada** (CSV ou .xlsx;
o portal não acessa o SharePoint), pega as NFs da coluna NOTA FISCAL (COMPRA) e compara com
**todas** as compras da empresa: NF na planilha = Sim, fora = Não. **Compra cancelada nunca é
enviada** (a planilha lista "OPERAÇÃO CANCELADA" + NF, e isso não conta): trigger da `9062` zera
`enviado` em toda cancelada, e a tela mostra "—" no lugar do botão. **NF cancelada e reemitida**
(12/11/2026): a planilha fica com o número antigo; a compra do mesmo cliente, até 15 dias depois e
com NF maior (de preferência o mesmo valor), herda o Sim — 63990324–341 viraram 63990342–363. Desde
13/11 segue a cadeia (reemitida que também foi cancelada → a seguinte) e, sem candidata do mesmo
cliente, aceita a de **mesmo valor de outro cliente**, marcada "confira" na prévia (63990323 JORGE →
337 ELISABETH → 349). Mostra a prévia e só grava
ao aplicar. Não há "marcar todas" em lote fora disso. **Dex Gold e L'FEMME vendem para a Aurora**
(L'FEMME desde 17/11/2026): Copiar, .xlsx, Verificar enviadas, documentos e remessas aparecem com
uma delas selecionada (`vendeParaAurora`, pelo CNPJ, em `linhas.ts`). Remessa numerada por empresa,
a partir de 1 (`9076`; a Dex segue da 11).

**Remessa à Aurora (13/11/2026, `9065`, `src/client/remessa/`).** Além da planilha, a Aurora
recebe um ZIP com uma pasta por compra: documento do cliente (frente/verso, vários arquivos), foto
da balança, Nota Fiscal e comprovante de pagamento. Os arquivos ficam na tabela `documento`
(tipos `identidade`, `foto_balanca`, `danfe_entrada`, `comprovante_pagamento`) e no bucket privado
`remessa` (`{compra_id}/{uuid}-{nome}`, só PNG/JPG/PDF, 20 MB). Em Compras (Dex e L'FEMME): coluna
**Remessa** ("3/4", abre os arquivos, e "remessa nº N" quando já está numa), **Organizar remessa**
(14/11/2026, `9072`: só as selecionadas → Validar, que tira e mostra as que já estão em remessa e avisa
arquivo faltando → Confirmar a remessa → Baixar ZIP e relatório; **cada parte da compra só pode estar em
uma remessa**, índice único; a NF vem do Bling quando não há uma anexada; falta e falha vão para o
LEIA-ME.txt). **Para quem e o que vai** (19/11/2026, `9078`): o primeiro passo escolhe o comprador
(dropdown: cliente com "Compra nosso ouro", Aurora marcada, ou **Outra empresa** com nome digitado em
`remessa.comprador_nome`, `9079`) e o metal (Ouro · Prata e outros metais · Tudo);
numeração **por comprador** (empresa nova começa no nº 1); cada **parte** da compra (ouro / outros) vai
em uma remessa só (`remessa_compra.parte`, único com `compra_id`). Remessa nova nasce **montada**; `enviada`/`parada` vieram das levas 1–9, importadas
das pastas pela `9073` (leva 8 parada: ouro foi para a fábrica). Processo inteiro no skill
`.claude/skills/remessa-aurora`. Ainda:
**Só ouro vai à Aurora** (16/11/2026, `9074`): o bruto da remessa, da planilha da Aurora e a coluna
"Peso ouro" de Compras usam `vw_compra.peso_ouro_g`; prata/outros (`peso_outros_g`) aparecem à parte
("fora") e compra só de prata não entra na remessa. Ex.: NF 63990386 = 2,0 g 18k + 41,1 g prata.
**Trava e exclusão** (03/12/2026, `9080`): compra **enviada** que está numa remessa não volta para "Não" nem troca de comprador (trigger `compra_em_remessa`, "Essa compra já está na remessa nº N"; o "Vendido para" mostra o aviso e o Verificar enviadas deixa essas como Sim). Cancelar a compra continua valendo. No histórico, **Excluir remessa** (admin/operador, qualquer remessa, `fn_excluir_remessa`): as compras dela que não estão em outra voltam para "Não"; anexos ficam.
**Ouro adicional** (18/12/2026, `9085`, `src/client/remessa/adicional.tsx`): no passo Validar de
Organizar remessa, e no detalhe da remessa **montada**, admin/operador lançam ouro **sem NF**
(descrição + teor + gramas: moedas, ouro puro, sobras). Ele vai em `remessa_adicional` e soma no
bruto/puro, no histórico, no PDF e no LEIA-ME do ZIP. Compra de CPF **precisa de NF**: nunca é
adicional (decisão do usuário).
**Tipo de remessa: exportação ou avulsa** (18/12/2026, `9087`, `src/client/remessa/avulsa.ts`; substitui a calculadora
da `9086`): o primeiro passo de Organizar remessa escolhe o tipo. **Avulsa**: no Validar, as NFs em ordem com a quantidade de
cada teor editável (ex.: de 20,9 g de 18k vão 10 g; grava em `remessa_compra_item`), mais o ouro adicional. **A NF inteira
trava**: compra numa avulsa não entra em outra remessa, e a avulsa não aceita compra que já está em qualquer remessa. Marca
"Vendido para" como a exportação; numeração própria por empresa (Avulsa nº N); só relatório PDF (sem ZIP nem planilha Aurora).
No diálogo Remessas, as abas **Histórico de remessas** (exportação) · **Remessas avulsas**. Em Compras, "avulsa nº N · 10,0 g".
**Retornar avulsa** (18/12/2026, `9088`): ao lado de Excluir, no detalhe da avulsa (admin/operador). A avulsa voltou do
levantamento: fica no histórico como "Retornou em …" (situação `retornada`, `retornada_em`), e as NFs voltam a "Não enviado",
livres para outra remessa (`remessa_compra.ativa = false`; toda trava olha só as linhas ativas). Não se desfaz; a situação
da retornada não muda mais. Só avulsa.
**Remessas** (histórico com valor pago, ouro bruto e ouro puro por remessa e por compra, "Baixar o ZIP" e **relatório da remessa** em PDF, `relatorioRemessa.ts`, 14/11/2026). Confirmar a remessa chama `fn_registrar_remessa`, que grava
`remessa`/`remessa_compra` (com o que faltava na hora) e **marca as compras como enviadas**; o ZIP
vem depois (se falhar, a remessa fica e se baixa de novo pelo histórico). **Quem anexa:** ContMax e o **funcionário** da empresa da compra
(`fn_pode_anexar_compra`, por `usuario_entidade`), na tela "Documentos da remessa" (`/remessa`,
sem valores: lista de `fn_remessa_pendencias`); funcionário só remove o que ele enviou; dono só lê. Formato da Aurora em
`src/client/aurora/linhas.ts`. Linha enviada = fundo #2F5D6A (cor da Alpha Minerals) e a logo
`public/client/logo-alpha-minerals.png` no lugar do "Sim" (12/11/2026). ⚠ **A planilha da Aurora tem fórmula em I, J, L, O e P
(PESO NF, VALOR UNITÁRIO, DOCUMENTAÇÃO, ACUMULADO, QTD): nunca colar por cima** — por isso a
colagem é em três blocos (B–G, K, M). DESCRIÇÃO DA JOIA (H) e Nº CONTROLE EMBALAGEM (N) o
portal ainda não tem; ideia: vir das Informações complementares da NF no Bling. Cancelada sai
como "OPERAÇÃO CANCELADA" + NF (instrução 3 da Aurora). `exceljs` (no lugar do SheetJS) e
`fflate` são carregados só no clique. `npm audit` acusa o `uuid` antigo dentro do exceljs
(moderado, só v3/v5/v6 com `buf`; o exceljs não usa assim).

**Exceção (29/09/2026): Edge Functions do Bling.** `supabase/functions/bling-autorizacao` e
`bling-notas` vivem aqui porque só Dex Gold e L'Femme usam Bling — decisão do usuário. Um
aplicativo **privado** por conta Bling; Client ID/Secret nos secrets `BLING_<chave>_CLIENT_ID` /
`_CLIENT_SECRET` (chave = `integracao.bling_conexao.chave`: `DEXGOLD`, `LFEMME`); tokens no schema
`integracao` (`9031`), que a API não expõe. Aplicativo só com escopo de **leitura** de notas.
Deploy: `npx supabase functions deploy bling-autorizacao bling-notas bling-webhook bling-sincronizar --project-ref rjkbqfchdisrxtuqojfh`.

**Importação automática (16/10/2026, `9042`).** A NF-e emitida no Bling vira compra (entrada)
ou venda (saída) **sem clique**:
- `bling-webhook` recebe `invoice.created/updated` e valida a assinatura `X-Bling-Signature-256`
  (HMAC do corpo com o Client Secret do app; a que bate diz a empresa). Ele responde 2xx na hora
  e processa em `EdgeRuntime.waitUntil`, porque o Bling exige resposta em 5 s e **desliga o
  webhook** depois de 3 dias falhando.
- `bling-sincronizar` faz uma varredura de hora em hora (pg_cron `bling-sincronizar` →
  `fn_bling_disparar_varredura`). Ela pega o que o webhook perdeu, tenta de novo pendente/erro
  (até 5 vezes) e mantém o refresh token vivo. A autenticação é o cabeçalho `x-cron-secret` =
  secret `BLING_CRON_SECRET`.
- As regras de "a nota está pronta" e os padrões (compra = forma da nota ou PIX; venda = forma e
  prazo da nota; refinaria = TED em 30 dias) moram em `supabase/functions/_shared/nfe/` e são
  **as mesmas da tela** (`src/lib/nfe.ts` e `src/client/regrasNota.ts` reexportam). Mudou a
  regra lá, mudou nos dois lugares.
- Compra barrada pelo teto fica **em rascunho com alerta**, esperando justificativa em Compras
  (`fn_importar_compra_nfe`).
- O registro de cada nota (importada / rascunho / ignorada com motivo / erro) fica em
  `integracao.bling_nota`. A tela o mostra em Cadastros → Integrações (`fn_bling_importacoes`).
- **Nota cancelada no Bling** (`9055`): o webhook e a varredura (que lista também as
  canceladas) chamam `fn_bling_cancelar_nota`, que cancela a compra/venda da chave. O
  título é cancelado e a baixa automática sai; ela fica na lista como cancelada. Baixa à mão,
  conciliação ou leva recusam: fica `erro` em Integrações até o operador desfazer.
  Compra já cancelada à mão fica registrada como "já estava cancelada aqui" (`9058`). A varredura
  só volta 3 dias; para rever um período antigo, POST em `bling-sincronizar` com `{"de": "AAAA-MM-DD"}`.
- **Devolução de compra** (`9064`, 12/11/2026): entrada que já não dá para cancelar é desfeita
  por uma NF de **saída** de devolução (CFOP 5503/6503 ou finalidade 4) com a chave da original em
  NFref. A importação (`ehDevolucaoDeCompra`) chama `fn_bling_devolver_compra`, que cancela a
  compra daquela chave ("Devolvida pela NF …"). Valor diferente (devolução parcial) ou baixa à
  mão/conciliação/leva: fica `erro` em Integrações para o operador. A reemissão segue confirmada
  e herda o "Sim" da Aurora (Verificar enviadas).
- **Nota excluída no Bling** (`9063`, 12/11/2026): GET `/nfe/{id}` com 404 vira estado
  `excluida` ("Excluída no Bling") em vez de `erro`, e sai da fila de refazer. As 4 da L'FEMME
  (000143, 000151, 000152, 000158) foram confirmadas pelo levantamento e marcadas assim.
- **Carga histórica (06/11/2026):** `bling-sincronizar` aceita `{entidade_id, de, ate, modo}`.
  `modo: "simular"` é o levantamento (Bling × portal por mês, faltantes e divergências) e **não
  grava nada**. `modo: "historico"` importa/cancela só as notas do período, 60 por chamada
  (`restantes` diz quanto falta), sem a fila de refazer, sem completar vendas e sem avançar
  `ultima_varredura_em`. Chamada pelo banco: `net.http_post` com a URL e o `x-cron-secret` do
  Vault (como `fn_bling_disparar_varredura`), resposta em `net._http_response`. Alertas de compras
  antigas (< 01/08/2026, a `data_inicial` das contas) são marcados como tratados com
  "Importação histórica do Bling". Vendas a prazo antigas ficam em aberto até os OFX históricos.
  **Compra cancelada não baixa DANFE** (06/11/2026): sem botão em Compras, e `bling-notas` recusa.
- **Peso e teor da venda** (`9056`, 30/10/2026): o teor sai da descrição do item ("18k",
  "PRATA"); o peso da unidade do item (GR/KG), do "(7 GR)" da descrição ou, no item "1 UN",
  do `pesoLiquido` que o Bling copia do cadastro do produto para o `GET /nfe/{id}` (o escopo
  de notas basta). As vendas antigas são completadas pela varredura, 20 por hora por empresa
  (`fn_bling_vendas_a_completar` / `fn_bling_completar_venda`).
- **Forma da compra:** "01 – Dinheiro" sozinho na nota entra como PIX (o Bling da L'FEMME
  grava 01 em toda entrada). A `9056` passou as compras importadas em dinheiro para PIX.
- **Configuração manual:** em cada app do Bling, aba *Webhooks*: servidor
  `https://rjkbqfchdisrxtuqojfh.supabase.co/functions/v1/bling-webhook`, recurso Nota fiscal,
  ações criado + atualizado. No Supabase: o secret `BLING_CRON_SECRET` e, no Vault,
  `bling_sincronizar_url` e `bling_cron_secret` (ver o cabeçalho da `9042`). Sem os do Vault, a
  varredura não dispara, e nada quebra.

**Pessoa física (11/11/2026, `9059`–`9061`; reorganizada em 17/11/2026).** Com Gabriel/Laura
selecionados, o menu não tem Conciliação, Compras nem Vendas (o `Layout` esconde e redireciona para
o Painel). **Painel** (`PainelPessoaFisica`): entrou/saiu, **Gastos** por categoria (clicável,
`pf/CategoriaDialog.tsx`), de onde veio e contas do mês. **Pagar / Receber**: a mesma tela de
títulos da PJ + **A classificar** (botão *Importar extrato ou fatura (.ofx)*, hook
`src/lib/useImportarExtrato.ts`, o mesmo da Conciliação; linha → lançamento + baixa + conciliação,
categoria sugerida por `categoria_regra`) + **Contas fixas** (`lancamento_modelo`, pg_cron
`lancamentos-fixos`). **Cartão de crédito** = uma conta da PF (Cadastros → Contas bancárias); a
fatura .ofx entra nela e cada compra vira gasto. O pagamento da fatura no banco (e o "pagamento
recebido" na fatura) vem como **Ignorar** (`extrato_item.ignorado`, "Pagamento de fatura do
cartão"), para não contar duas vezes. Sem aging e sem saldo de banco na PF. Ver `SCHEMA.md`.
**Corrigir movimento pelo Painel** (09/12/2026, `9084`): no diálogo da categoria (Gastos / De onde veio),
admin/operador trocam a categoria, **Editam** (descrição; data e valor só se não veio do extrato, uma baixa
só, sem juros/desconto — `fn_editar_movimento`) e **Excluem** (`fn_excluir_movimento`: tira a conciliação —
a linha volta para A classificar —, apaga as baixas e cancela o lançamento com motivo). Automático
(compra/venda/transferência) não tem ação. Nasceu de um "CARTÃO DE CRÉDITO BANRISUL" lançado duas vezes.
⚠ Função *security invoker* guarda com `pode_consultar()`, não com `fn_pode_ler()` (essa só
roda dentro de *security definer*; dá "permission denied" para o usuário logado).

**Peso, aviso de R$ 25 mil e situação da remessa (04/12/2026).**
- **Vendas:** admin/operador alteram o peso (clique na coluna Peso; grava em
  `venda_balcao_item.peso_g`, por item; `src/client/PesoVendaDialog.tsx`). Só em Vendas.
- **Compras:** CPF que soma **R$ 25 mil ou mais no ano** (por empresa, compras confirmadas, não
  segue o filtro de período) ganha faixa no topo, lista com busca, DANFE e o que foi enviado, e
  selo na linha que abre a lista na pessoa (`src/client/AvisoCpf25k.tsx`). **Só aviso**, como o
  teto mensal de R$ 35 mil (`9049`): decisão do usuário, nada disso barra a operação.
- **Remessas:** no histórico, admin/operador troca Montada · Enviada · Parada e a data de envio
  (`fn_situacao_remessa`, `9081`). Não mexe no "Enviado" das compras.

## Comandos

```bash
npm install
npx supabase start        # sobe o Docker, aplica migrations e o seed
npm run dev               # http://localhost:8080
npm run typecheck         # tsc --noEmit
npm run build
npm run db:reset          # npx supabase db reset — recria tudo do zero
npm run db:test           # smoke.sql + smoke_financeiro.sql via psql do container
npm run check:ofx         # asserts do parser OFX
```

⚠ **Docker não está instalado nesta máquina** (verificado em 10/09/2026). Sem ele, `supabase
start`, `db:reset` e `db:test` não rodam — só `typecheck`, `build`, `dev` e `check:ofx`.

Usuário de demonstração: `demo@dexgold.com.br` / `demo1234` (papel `admin`).

Regenerar tipos (**nunca editar `types.ts` à mão**):

```bash
npx supabase gen types typescript --local > src/integrations/supabase/types.ts
```

---

## A relação com o repo base

Um repo por cliente. Melhorias da base chegam por merge, **nunca por cópia manual**:

```bash
git remote add upstream https://github.com/ContMax/administra360.git   # uma vez só
git fetch upstream
git merge upstream/main
```

⚠ **Nunca `git rebase` sobre o upstream, e nunca `git push --force`.** Rebase reescreve SHA e
exigiria force-push. O merge cria um commit de dois pais e as duas histórias continuam
alcançáveis. A base foi clonada deste repo, então existe base de merge comum — merge normal
resolve.

`package-lock.json` em conflito: sempre `git checkout --theirs package-lock.json && npm
install`. **Nunca resolver lockfile à mão.**

### Território deste repo

Depois da Fase 4, só estes caminhos são do cliente:

`src/client/**` · `public/client/**` · `supabase/migrations/9*` · `supabase/seed/client_*.sql`
· `supabase/tests/client_*.sql` · `.env`

Tudo o mais pertence à base. **Editar arquivo da base aqui exige registrar em
`docs/client/patches-locais.md`** (arquivo · motivo · data). É essa tabela que se lê no merge
seguinte. Divergência é inevitável; o que não pode é ela ser invisível.

Faixas de migration: base `0001`–`4999`, reservado `5000`–`7999`, base tardia `8000`–`8999`,
**cliente `9000`–`9999`**. Nunca usar os nomes com timestamp padrão do Supabase.

O domínio de ouro (`compra`, `venda`, `leva`, `apuracao`, `pessoa`, `cotacao`…) vai viver no
schema Postgres **`gold`**, não em `public` — decidido em 10/09/2026. Isso separa o `types.ts`
gerado (2.651 linhas, o pior arquivo de conflito do projeto) em `types.ts` da base e
`types.gold.ts` do cliente.

---

## Regras invioláveis

1. **Nunca `supabase db reset` em produção.** Ele recria o banco do zero.
2. **Nunca editar `src/integrations/supabase/types.ts` à mão** — é gerado; regenerar.
3. **Nunca adicionar `force row level security`.** `alerta` não tem policy de INSERT/DELETE
   para ninguém e depende de o RLS ser `ENABLE`, não `FORCE`, para os triggers SECURITY
   DEFINER conseguirem escrever. Com `FORCE`, os alertas param **em silêncio**.
4. **Nunca commitar `.env`** nem chave de serviço. (`.env.local` já está no `.gitignore`.)
5. **Nunca `git push --force`.**
6. **Nunca subir `node_modules` para a Hostinger — só o conteúdo de `dist/`.** A conta tem
   600.000 inodes; um `node_modules` React tem 30–70 mil arquivos. Anexo e documento vão para
   o Supabase Storage.
   ⚠ **A `main` está vinculada à Hostinger: merge na `main` = já está no ar.** Não há deploy
   manual nem GitHub Actions (o repo não tem `.github/workflows`, e isso não quer dizer que
   falta publicar). Por isso merge na `main` é uma ação de produção: só com pedido explícito.
   A `develop` é onde se testa antes.
7. **Nunca usar `xlsx` / SheetJS** — CVE de prototype pollution não corrigida no npm.
   Alternativa: `exceljs`.

---

## Gotchas técnicos

- **Saldo nunca é campo gravado.** Saldo, situação, aging, projeção e capital empatado vêm
  **sempre da view ou da função** do Postgres. O único cálculo legítimo no cliente é o painel
  "ao vivo" enquanto o usuário digita.
- **Erro de trigger vai cru para o toast**, como veio do Postgres. As mensagens já estão em
  português e formatadas em BRL (`fn_brl`).
- **PostgREST devolve no máximo 1000 linhas.** Toda listagem usa `fetchAll` com `.range()` e
  `.order()` estável.
- **Depois de baixa, conciliação ou compra**, chamar `invalidarFinanceiro()` — invalida
  lançamentos, aging, saldo, painel, projeção, capital e alertas de uma vez.
- **Alerta nunca é apagado**: só recebe `tratativa` + `tratado_em` (é constraint na tabela).
- **`fn_projecao_caixa` ignora títulos já vencidos**, apesar do comentário da função dizer o
  contrário. Bug conhecido, documentado, ainda não corrigido.
- **Entidades não se conversam.** Cada empresa/sócio tem os próprios lançamentos, contas,
  compras, vendas e alertas; toda tela filtra pelo seletor. `alerta.entidade_id` é preenchido
  por trigger a partir da compra/leva/apuração (`9018`); baixa em conta de outra empresa é
  recusada (`9019`); o teto de isenção mensal é **por empresa compradora** (`9020`,
  `fn_acumulado_mes(entidade, pessoa, data)`). Dinheiro entre empresas só por
  `fn_transferir`. Cadastros (`pessoa`, `cliente`, `fornecedor`, `categoria`) são
  compartilhados de propósito.
- **O front chama `fn_avaliar_compra` por RPC antes** do update de confirmação: a exceção do
  trigger faria rollback dos alertas que a função acabou de inserir.
- **`tsc --noEmit` não enxerga SQL.** Mudança em nome de coluna quebra os smoke tests em
  silêncio — só rodar `npm run db:test` pega.
- Dois erros nos smoke tests são **propositais**: CASO 3 de `smoke.sql` e F3 de
  `smoke_financeiro.sql`. Os testes inserem dados — precisa `db reset` depois.

---

## Convenções de código

- **Tudo em português** — tabelas, colunas, funções, componentes, comentários, commits.
- DB `snake_case` → TS `camelCase`.
- Páginas e componentes `PascalCase.tsx`; hooks `use` + camelCase; migrations
  `NNNN_nome_em_snake_case.sql`.
- Handlers internos `handle*`; callbacks de prop `on*`.
- Commits com prefixo convencional (`feat:`, `fix:`, `refactor:`, `chore:`, `docs:`),
  mensagem em português.

---

## Logins e papéis (22/10/2026)

**Quatro papéis**, com o banco garantindo a diferença (não só a tela) — `9044`/`9045`:

| papel | quem | financeiro | Cadastros | demandas |
|---|---|---|---|---|
| `admin` | ContMax (gabriel@contmax, fernandov, desenvolvimentocontmax) | grava | sim | todas |
| `operador` | ContMax (bpo@) | grava | não | todas |
| `dono` | sócios do cliente (Gabriel da Dex — **não** o Gabriel da ContMax — e Laura) | só lê | não | das empresas dele |
| `funcionario` | funcionários Dex/L'Femme | nada | não | as dele |

- ⚠ **`operador` voltou a escrever** na `9045` (de `9039` a `9044` era só leitura):
  `pode_operar()`/`pode_supervisionar()` = admin ou operador. Cadastros continuam em
  `is_admin()`; Cotação do ouro passou a `is_admin()` também.
- `pode_consultar()` = admin, operador, dono. Funcionário não lê nada do financeiro.
- RPC `security definer` **de leitura** filtra por `fn_pode_ler()`; **de escrita** chama
  `fn_exigir_operador()` (admin/operador). Não troque um pelo outro: o dono receberia vazio
  em silêncio.
- **Alcance:** `usuario_entidade` liga dono/funcionário às empresas; `fn_pode_ver_entidade()`.
  Hoje só `entidade` e as demandas usam. Os donos veem as 4 entidades.
- Login novo nasce **`funcionario`** (não vê nada). O trigger `usuario_ultimo_admin` recusa
  tirar o último admin ativo.
- No front: `useAuth()` → `papel`, `ehAdmin`, `somenteLeitura` (= nem admin nem operador).
  Quem abre cada tela: `src/client/acesso.ts` (menu e `<Exige papeis>` do `App.tsx`).
- Edge Functions do Bling: `bling-notas` só para admin/operador (`ehContmax`). A exceção é a
  ação `danfe` (link do PDF da DANFE de uma compra, achada no Bling pela chave de acesso), que
  vale também para o dono (28/10/2026).
- **Demandas** (`9046`, `src/client/demandas/`): visibilidade em `fn_demanda_visivel`, regras
  no trigger `demanda_regras` (funcionário só muda situação; ninguém apaga — cancela), linha
  do tempo imutável em `demanda_evento`, anexos no bucket privado `demandas`. Ver `SCHEMA.md`.
- **Demandas fixas** (`9048`, aba Fixas, só admin/operador): `demanda_modelo` gera uma demanda
  por mês via `fn_gerar_demandas_mes` — pg_cron `demandas-fixas` às 06:00 de Brasília, e ao
  criar/reativar o modelo. Idempotente por `unique (modelo_id, competencia)`. Desde a `9054`
  gera o mês corrente mesmo com o dia passado.
- **Avisos** (`9054`): tabela `notificacao` (sino no cabeçalho, `Notificacoes.tsx`), alimentada
  por trigger em `demanda_evento` e pelo pg_cron `demandas-prazos` (06:05). Responsável e
  criador recebem, menos quem agiu. Pela API só se marca `lida_em`.

**Criar um login (13/11/2026, `9066`):** no portal, **Cadastros → Usuários → Novo usuário**
(nome, e-mail, senha gerada, papel, empresas). A Edge Function `usuarios` cria o login no Auth já
confirmado (o trigger `trg_usuario_de_login` põe a linha em `usuario`) e grava papel e empresas;
se falhar no meio, apaga o login. **Admin** cadastra qualquer papel; **dono** só funcionário ou dono,
das empresas dele (`fn_empresas_do_usuario`: as de `usuario_entidade`; dono sem nenhuma = todas),
e só altera quem é funcionário/dono dessas empresas — vínculos com outras empresas ficam.
`fn_usuarios()` lista para o dono só esses. **Desativar** (sem apagar histórico): desmarcar *Ativo*.
Deploy: `npx supabase functions deploy usuarios --project-ref rjkbqfchdisrxtuqojfh` (`verify_jwt = false`;
a função valida o JWT, como as do Bling).

**Cadastros por papel (13/11/2026):** Categorias, Fornecedores, Cotação do ouro e Parâmetros saíram
do front (as tabelas ficam). Admin: Empresas e sócios, Contas, Clientes, Integrações, Usuários.
Dono: Clientes (só leitura) e Usuários. Clientes é paginado no banco (50 por página, com busca).

**Pagar / Receber e Conciliação simplificados (13/11/2026, `9067`/`9068`):** abas A pagar · A receber ·
Transferências (`/transferencias` redireciona para `/lancamentos?aba=transferencias`). Sem cartões de aging: a data de vencimento muda de cor (vencido vermelho, até 7 dias âmbar). Situação
**Em aberto** (tudo que não foi pago, **sem corte de período**, vencido e a vencer) e **Pagos/Recebidos**
(período pela data do pagamento) e **Todos**. O filtro de período (o mesmo das outras telas) vale nas três: Em aberto e Todos pela **emissão** (em Em aberto, o vencido aparece sempre), Pagos pela data do pagamento. **Compra de ouro paga não aparece** (`compra_id` quitado): não é conta
a pagar, está em Compras. Colunas: vencimento, descrição (com "lançado por … em …" ou "gerado pelo
sistema"), categoria, valor, situação. Filtro de categoria só com as que estão na lista. Venda à Aurora
em **1.3 Venda Aurora**. Conciliação: uma lista das linhas do extrato com o que cada uma é no sistema
(Confirmar / Lançar / Escolher / Ignorar, `SugestoesExtrato.tsx`), aviso de até quando o extrato foi
importado e que meses faltam, saldo do banco e do sistema **na mesma data** (último extrato, `9069`), sem filtro de período, e recolhido o que foi pago no sistema e ainda não apareceu no banco. Novo lançamento a pagar da PJ: só "Custos e despesas" e "Outros" (2.9); conta preenchida quando a empresa tem uma só; vencimento começa vazio.

**Ordenação (14/11/2026):** em Compras, clicar no título ordena (↑/↓): por data = Data (chegada: data da nota e, no mesmo dia, `created_at`), Cliente, Peso; por cliente = Cliente, Peso, Valor (padrão Valor ↓). Antes, no mesmo dia a ordem era pelo uuid (aleatória). Por cliente mostra o Enviado à Aurora como o Por data.

**Compras: filtros no cabeçalho e conta que paga (13/11/2026, `9070`):** na lista por data, Situação e
Enviado são filtros no próprio cabeçalho das colunas. A baixa automática da compra vai para a conta marcada
**"Paga as compras de ouro"** (Cadastros → Contas bancárias, uma por empresa, `conta.paga_compras`); sem
marcada, a primeira conta ativa. Compras já feitas não mudam. A Nubank cadastrada até 13/11 é **PF** (Gabriel);
a Nubank PJ da Dex o usuário cadastra.

**Relatórios em pausa (13/11/2026):** a página mostra "Página em desenvolvimento / atualização" para
todos. O código fica em `RelatoriosCompletos` (`src/pages/Relatorios.tsx`), sem DRE e com Fluxo de
caixa só para PJ; para reabrir, trocar o default export.

**Conciliação em pausa (17/11/2026):** mesmo aviso de Relatórios, para todos; a tela fica em
`ConciliacaoCompleta` (`src/pages/Conciliacao.tsx`). **Painel PJ (17/11/2026):** Operação = Compras ·
Vendas · Resultado (vendas − compras, de `fn_painel_periodo`); A receber / A pagar destacam o que
falta (a vencer + vencido), com recebido/pago e o total do período embaixo; a seção de alertas saiu
do Painel (os alertas continuam no banco).

**Celular (08/12/2026).** O portal é responsivo abaixo de `md` (768px): linha de cima presa no
topo e menu em **barra fixa embaixo** (ícone e rótulo curto em `src/client/acesso.ts`); diálogo
vira painel que sobe de baixo (`ui/dialog.tsx`, altura em `dvh`); campos a 16px (o iPhone dava
zoom ao focar e a página passava a rolar de lado). Compras, Pagar / Receber, Vendas, Demandas e
Documentos da remessa têm **duas renderizações** do mesmo dado: `<ul className="divide-y md:hidden">`
(linhas de movimento) e a tabela em `hidden md:block`. ⚠ Coluna ou ação nova nessas telas entra
**nas duas**. Em Compras, as células de teor, DANFE e "Vendido para" são uma função só
(`celulaTeor`, `botaoDanfe`, `celulaEnviado`). Controle pequeno leva `.alvo-toque` (44px de área
no toque). Anexos da remessa: "Tirar foto" abre a câmera; remover pede segundo toque;
`abrirAnexo` abre a aba antes do `await` (o Safari bloqueia depois). Padrão em `DESIGN.md`, Layout.
⚠ **Grade sempre com coluna declarada** (`grid grid-cols-1 lg:grid-cols-…`): sem ela a trilha é `auto`
e um `truncate` lá dentro alarga a página (foi o que estourava o Painel da PF, a tela mais usada no
celular). No Painel da PF, Entrou/Saiu/Diferença são uma linha cada, com o valor exato (`Numero exato`).

## Pendências deste repo

- **Backup** — a organização está no plano **Pro** (confirmado em 29/10/2026): backup diário,
  7 dias de retenção, e a restauração volta o banco **inteiro** para aquele ponto. Conferir em
  Database → Backups se o último backup é recente e avaliar PITR (add-on pago; restaura num
  minuto escolhido). Também no painel: ligar *Leaked password protection*; confirmar
  *Anonymous sign-ins* off e *Max rows* = 1000.
- **Log de alterações** (quem mudou o quê) — desenhado em `docs/client/ideia-auditoria.md`,
  ainda não implementado. Hoje um UPDATE em lançamento/baixa sobrescreve sem rastro.

- **Base legal do teto de R$ 35.000** — confirmar com o contador da ContMax a Lei
  11.196/2005, art. 38 (isenção de ganho de capital em bens de pequeno valor) e se ela se
  aplica à venda de ouro/joia por pessoa física. Citação do assistente, sem documento de
  origem no projeto. Ver `SCHEMA.md`, "Teto de R$ 35.000 é mensal".

- ~~Terceiro administrador~~ — **resolvido em 10/09/2026.** `usuario` tem 3 linhas, todas
  `admin` e `ativo`. Para promover uma conta nova daqui em diante: crie no painel
  (Add user > Create new user, com senha e auto-confirm) e rode
  `select fn_promover_admins_iniciais();` no SQL Editor. **Não** use Invite enquanto o Site URL
  não estiver correto, e não espere `db push` reexecutar migration já aplicada.
- **CPF do sócio e CNPJ da Alpha Minerals** — continuam nulos. O CPF é usado pela regra do teto
  de isenção mensal (`fn_acumulado_mes`). Entram numa migration `9003`.
- **Configurar o `upstream`** para `ContMax/administra360` (só faz sentido depois da Fase 3).
- **Instalar Docker Desktop** e gravar o `baseline-smoke.txt` — é o oráculo de regressão da
  Fase 4. ⚠ Rodar num stack **local**, nunca contra produção.
- **`README.md` promete dois erros propositais** nos smoke tests; a base terá um só. Alinhar
  quando a Fase 4 acontecer.
- **Placeholders de produção** — todos marcados `PLACEHOLDER` em `006_seed.sql`: segunda
  empresa, razão social/CNPJ/regime da Dex Gold, PF do sócio, CNPJ da contraparte Alpha
  Minerals.
