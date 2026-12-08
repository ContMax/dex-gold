---
name: VO Joias · Portal financeiro
description: BPO financeiro da VO Joias, operado pela ContMax — powered by Administra360.
colors:
  grafite: "#2A2E30"
  grafite-hover: "#3F4345"
  ouro: "#C2A565"
  grafite-claro: "#B8BDC0"
  rosa-lfemme: "#F3BAB9"
  vinho-lfemme: "#6B2E36"
  vinho-lfemme-suave: "#7D3F47"
  papel: "#FAFAF9"
  superficie: "#FFFFFF"
  tinta: "#020817"
  tinta-suave: "#64748B"
  fundo-app: "#F8FAFC"
  linha: "#E2E8F0"
  vazio: "#F1F5F9"
  erro: "#EF4444"
  valor-negativo: "#BE123C"
  valor-positivo: "#047857"
  estado-parcial: "#0369A1"
  estado-vencido: "#92400E"
  estado-quitado: "#065F46"
  estado-bloqueio: "#9F1239"
  grafico-entrada: "#059669"
  grafico-saida: "#E11D48"
  grafico-saldo: "#1D4ED8"
  grafico-grade: "#E5E7EB"
typography:
  display:
    fontFamily: "Cormorant, Georgia, serif"
    fontSize: "3rem"
    fontWeight: 500
    lineHeight: 1
    letterSpacing: "0.025em"
  headline:
    fontFamily: "Cormorant, Georgia, serif"
    fontSize: "2.25rem"
    fontWeight: 600
    lineHeight: 1.1
  title:
    fontFamily: "ui-sans-serif, system-ui, sans-serif"
    fontSize: "1.125rem"
    fontWeight: 600
    lineHeight: 1.3
  body:
    fontFamily: "ui-sans-serif, system-ui, sans-serif"
    fontSize: "0.875rem"
    fontWeight: 400
    lineHeight: 1.43
  numero:
    fontFamily: "ui-sans-serif, system-ui, sans-serif"
    fontSize: "1.5rem"
    fontWeight: 600
    lineHeight: 1
    fontFeature: "tnum"
  titulo-pagina:
    fontFamily: "Cormorant, Georgia, serif"
    fontSize: "2rem"
    fontWeight: 600
    lineHeight: 1.1
  label:
    fontFamily: "Montserrat, system-ui, sans-serif"
    fontSize: "11px"
    fontWeight: 400
    lineHeight: 1.2
    letterSpacing: "0.2em"
rounded:
  sm: "4px"
  md: "6px"
  lg: "8px"
  pill: "9999px"
spacing:
  xs: "4px"
  sm: "8px"
  md: "12px"
  lg: "16px"
  xl: "24px"
components:
  button-primary:
    backgroundColor: "{colors.grafite}"
    textColor: "{colors.superficie}"
    typography: "{typography.body}"
    rounded: "{rounded.md}"
    padding: "8px 16px"
    height: "40px"
  button-primary-hover:
    backgroundColor: "{colors.grafite-hover}"
    textColor: "{colors.superficie}"
  button-outline:
    backgroundColor: "{colors.superficie}"
    textColor: "{colors.tinta}"
    rounded: "{rounded.md}"
    padding: "8px 16px"
    height: "40px"
  button-outline-hover:
    backgroundColor: "{colors.vazio}"
  input:
    backgroundColor: "{colors.superficie}"
    textColor: "{colors.tinta}"
    typography: "{typography.body}"
    rounded: "{rounded.md}"
    padding: "8px 12px"
    height: "40px"
  card:
    backgroundColor: "{colors.superficie}"
    textColor: "{colors.tinta}"
    rounded: "{rounded.lg}"
    padding: "24px"
  nav-item:
    textColor: "{colors.grafite-claro}"
    typography: "{typography.body}"
    rounded: "{rounded.md}"
    padding: "6px 12px"
  nav-item-active:
    textColor: "{colors.superficie}"
  badge-situacao:
    rounded: "{rounded.pill}"
    padding: "2px 10px"
    typography: "{typography.body}"
  selo-marca:
    backgroundColor: "{colors.grafite}"
    textColor: "{colors.ouro}"
    typography: "{typography.label}"
---

# Design System: VO Joias · Portal financeiro

## Overview

**Creative North Star: "O Livro-Caixa do Ourives"**

A precisão de um escritório contábil com o acabamento de uma joalheria. O portal é, antes de
tudo, uma ferramenta de trabalho: o operador da ContMax passa o dia em listas de lançamentos,
extratos e conciliações, e a tela existe para que cada número seja lido de primeira. O luxo
não está no enfeite — está na exatidão, no alinhamento tabular e na calma com que um valor
vencido é mostrado sem alarme.

A marca VO Joias entra como fio, não como tinta. Grafite (a cor exata do fundo da logo) é a
cor que age: botão principal, item de menu ativo, painel da marca. Ouro aparece pouco, sempre
sobre grafite, como o filete de uma balança. Cormorant dá voz aos títulos, Montserrat em
caixa alta assina os rótulos da marca, e o texto corrido e os números ficam na sans do
sistema, densos e tabulares. "Powered by Administra360" fecha o rodapé, discreto.

**Estado atual (25/09/2026):** o login e a moldura já estão nesse mundo — o cabeçalho é uma
faixa grafite e o token `--primary`/`--ring` do shadcn aponta para o grafite, então todo botão
principal e todo anel de foco já saem na marca. O título de cada tela é Cormorant (classe
`titulo-pagina`). **A marca é a regra**: tela nova já nasce grafite/ouro/Cormorant.

**Key Characteristics:**
- Grafite age, ouro assina; o resto é neutro.
- Números sempre tabulares, alinhados à direita, com cor só quando o sinal importa.
- Estado é informação, não alarme: vencido é âmbar, não vermelho.
- Firme e tátil: controles sólidos, estados de hover e foco evidentes.
- Uma entidade de cada vez: o seletor de entidade é parte permanente da moldura.

## Colors

Um par de marca contido (grafite + ouro) sobre neutros frios, com uma paleta semântica de
estados que só fala quando há o que dizer.

### Primary
- **Grafite de Vitrine** (#2A2E30): a cor que age. Botão principal, item de menu ativo,
  painel da marca no login, foco dos campos no login. É o fundo exato da logo VO — a logo se
  funde a ela sem virar "caixa".
- **Grafite Aceso** (#3F4345): hover do botão principal (grafite a 90%).
- **Grafite Claro** (#B8BDC0): texto secundário sobre grafite — itens de menu inativos, ícone
  de sair. Derivado do próprio grafite, não o cinza genérico.

### Cabeçalho por empresa
O grupo tem mais de uma loja. O cabeçalho veste a marca da empresa escolhida no seletor
(`marcaDaEmpresa` em `src/client/marca.ts`, pela chave do CNPJ); empresa ou sócio sem marca
própria usa a da VO Joias. O resto do app não muda de cor.
- **VO Joias / Dex Gold:** faixa grafite, texto branco, filete e foco em ouro.
- **L'Femme** (CNPJ 54.589.103/0001-68): faixa **Rosa L'Femme** (#F3BAB9, o fundo exato da logo),
  texto **Vinho L'Femme** (#6B2E36, 6,1:1), itens inativos **Vinho Suave** (#7D3F47, 4,7:1),
  filete e foco em vinho. Véus de hover e ativo em branco (25% / 45%).

**A Regra da Faixa que Avisa.** Trocar de empresa troca a cor da faixa. É o aviso mais difícil de
ignorar de onde se está lançando; por isso cada empresa com marca própria tem faixa própria, e
a cor da faixa é sempre a do fundo da logo.

### Secondary
- **Ouro Filete** (#C2A565): assinatura da marca. Filete divisor, rótulo "BPO financeiro · VO
  Joias", detalhe. **Só sobre grafite** — sobre branco não tem contraste para texto.

### Tertiary — estados e valores
- **Rosa Débito** (#BE123C): valor negativo, saída, saldo devedor.
- **Verde Crédito** (#047857): valor positivo quando o sinal precisa ser lido.
- **Céu Parcial** (#0369A1, sobre #E0F2FE): título parcialmente baixado.
- **Âmbar Vencido** (#92400E, sobre #FEF3C7): vencido, parcial·vencido, aviso. Também o
  destaque de cartão de painel que pede atenção (#B45309).
- **Verde Quitado** (#065F46, sobre #D1FAE5): quitado, confirmada.
- **Rosa Bloqueio** (#9F1239, sobre #FFE4E6): bloqueio de compra.
- **Vermelho Erro** (#EF4444): erro de sistema e ação destrutiva — nunca estado de negócio.
- **Gráficos:** entrada #059669, saída #E11D48, linha de saldo #1D4ED8, grade #E5E7EB.

### Neutral
- **Papel** (#FAFAF9): fundo quente do lado do formulário no login.
- **Superfície** (#FFFFFF): cartões, cabeçalho, campos, diálogos.
- **Fundo do App** (#F8FAFC): o fundo das telas internas (muted a 30%), para os cartões
  brancos se destacarem sem sombra pesada.
- **Tinta** (#020817): texto principal.
- **Tinta Suave** (#64748B): rótulos, descrições, texto de apoio, itens de menu inativos.
- **Linha** (#E2E8F0): bordas de cartão, campo, tabela.
- **Vazio** (#F1F5F9): hover de linha e de botão secundário.

### Named Rules
**A Regra do Ouro sobre Grafite.** Ouro nunca é texto sobre branco nem fundo de botão. Se
não há grafite atrás, não há ouro.

**A Regra do Vencido Âmbar.** Vencido é estado, não falha. Âmbar para vencido e aviso;
rosa só para bloqueio e débito; vermelho só para erro do sistema.

**A Regra do Grafite que Age.** Em qualquer tela, grafite sólido marca a ação principal e a
posição atual no menu. Nada mais disputa esse peso.

## Typography

**Display Font:** Cormorant (com Georgia, serif) — pesos 500 e 600
**Body Font:** sans do sistema (ui-sans-serif, system-ui)
**Label Font:** Montserrat (com system-ui) — só o peso 400 é carregado

**Character:** Cormorant é a voz da joalheria — alta, serifada, elegante nos títulos. A sans
do sistema carrega o trabalho: densa, neutra, com algarismos tabulares. Montserrat em caixa
alta e bem espaçada é o carimbo da marca.

### Hierarchy
- **Display** (Cormorant 500, 3rem, entrelinha 1, tracking largo): nome do produto no painel
  da marca. Uma vez por tela, e só em tela de marca.
- **Headline** (Cormorant 600, 2.25rem): título de tela de marca — "Entrar" no login.
- **Título de página** (Cormorant 600, 2rem, entrelinha 1.1, grafite, `text-wrap: balance`):
  o `h1` de toda tela interna, pela classe `.titulo-pagina` em `src/index.css`. Nunca escrever
  o estilo à mão no `h1` — a classe é a fonte única. 2rem e não 1.5rem porque Cormorant tem olho
  pequeno: no tamanho antigo ela lia menor que o título de cartão em sans.
- **Title** (sans 600, 1.125rem): título de cartão e de seção ("Alertas abertos", "Saldo
  projetado").
- **Número** (sans 600, 1.5rem, `tabular-nums`): valor-chave dos cartões do painel.
- **Body** (sans 400, 0.875rem): texto de interface, células de tabela, campos. Texto
  auxiliar em 0.75rem.
- **Label** (Montserrat 400, 11px, tracking 0.2em–0.3em, CAIXA ALTA): "powered by", selo do
  serviço. Nunca em frase longa.

### Named Rules
**A Regra da Coluna Tabular.** Todo valor em BRL, peso ou quantidade usa `tabular-nums` e
alinha à direita em tabela. Um número que dança de largura é um número que se lê errado. Toda
`<table>` já herda algarismos tabulares da base; fora de tabela (cartões, painéis ao vivo), a
classe vai explícita.

**A Regra da Serifa com Parcimônia.** Cormorant só em títulos de 1.5rem para cima. Em
tamanho de corpo ela perde legibilidade; ali manda a sans.

## Layout

Moldura fixa: cabeçalho em faixa grafite, sem borda (logo VO 36px fundida ao fundo + nome em
Cormorant branco, menu em linha, seletor de entidade e botão sair à direita), conteúdo centrado em `max-w-7xl` (1280px)
com 16px de margem lateral e 24px de respiro vertical, rodapé "powered by" alinhado à direita.

Ritmo em passos de 4px: 8px entre controles irmãos, 12px dentro de grupos, 16px entre blocos,
24px entre seções e dentro de cartões. Densidade alta nas tabelas (linha com 8px verticais,
célula com 12px laterais).

O login é a exceção de composição: duas colunas em `lg` (1.2fr marca / 1fr papel), empilhado
em telas estreitas com a marca encolhida no topo. O painel da marca é um **díptico das lojas
atendidas** (`lojasDoGrupo` em `src/client/marca.ts`): VO Joias sobre grafite, L'Femme sobre o
rosa, lado a lado em qualquer largura, cada logo na mesma altura e sobre a cor exata do próprio
fundo. Um medalhão papel com "&" em Cormorant itálico fica na costura — é ele que diz "um
portal, duas lojas". A logo da L'Femme no login é só o traço branco, com fundo transparente.

Impressão é um alvo real: relatórios saem por impressão/PDF. Cabeçalho e rodapé somem
(`print:hidden`), o fundo vira branco e o conteúdo ocupa a largura toda.

Responsivo: o app é desenhado para desktop de escritório, mas funciona inteiro no celular. O
cabeçalho tem duas linhas: marca, sino, seletor de entidade e sair em cima; o menu embaixo, numa
faixa que rola na horizontal (sem barra visível), sangrando até a borda, com a tela atual
trazida para dentro da faixa a cada navegação. Abaixo de 640px o nome "VO Joias" some e fica só
a logo, e o seletor ocupa o espaço que sobra. Em tela de toque, os itens do menu crescem para
44px de altura. O e-mail do usuário só aparece a partir de 1024px.

**Celular (abaixo de 768px, desde 08/12/2026).** O modelo é o de um aplicativo financeiro:
quem e quando à esquerda, quanto à direita, ação no polegar.
- **Moldura:** a linha de cima fica presa no topo. O menu sai do cabeçalho e vira uma barra
  fixa embaixo, na cor da faixa da empresa, com ícone e rótulo curto, 56px de altura, item
  ativo com véu e filete de ouro em cima. Com mais de cinco destinos a barra rola de lado.
- **Listas:** tabela vira lista de linhas de movimento (`<ul className="divide-y md:hidden">`;
  a tabela fica em `hidden md:block`). Nome ou descrição em cima, data e apoio em tinta suave
  embaixo, valor à direita em 16px semibold tabular; o que era coluna vira par rótulo/valor.
  Nunca cartão dentro de cartão: é uma lista com divisórias.
- **Diálogos:** painel que sobe de baixo, na largura toda, altura limitada em `dvh` e rolagem
  interna. Fechar com 44px.
- **Campos:** 16px (abaixo disso o iPhone amplia a página ao focar). Filtros na largura toda
  ou em duas metades.
- **Toque:** 44px de área em todo controle; onde o desenho é pequeno, a classe `.alvo-toque`
  aumenta só a área. Nada depende de hover nem de `title`: o que falta e por quê fica escrito.
- **Dinheiro nunca é cortado com reticências.**

**A Regra da Mesma Navegação.** Nenhuma largura esconde um item de menu atrás de um botão: a
faixa (ou a barra do celular) rola, mas tudo continua a um toque.

## Elevation & Depth

Quase plano. A profundidade vem de camadas tonais — cartão branco sobre fundo #F8FAFC, com
borda #E2E8F0 — e não de sombra. Cartões têm só a sombra mínima do shadcn; diálogos e
popovers flutuam com sombra padrão e overlay escuro.

### Shadow Vocabulary
- **Repouso de cartão** (`box-shadow: 0 1px 2px 0 rgb(0 0 0 / 0.05)`): cartões e painéis.
- **Flutuante** (`box-shadow: 0 10px 15px -3px rgb(0 0 0 / 0.1), 0 4px 6px -4px rgb(0 0 0 / 0.1)`):
  diálogo, select aberto.

### Named Rules
**A Regra da Borda antes da Sombra.** Separar com borda fina e fundo tonal primeiro; sombra
só para o que flutua sobre a página.

## Shapes

Cantos suavemente arredondados e consistentes: 6px em botões, campos e itens de menu; 8px em
cartões e diálogos; 4px em elementos pequenos; pílula só em badges de situação. A logo VO
vive num quadrado de 6px com a borda cortada (o PNG exportado traz uma linha branca de 1px na
última linha e coluna — o contêiner com `overflow-hidden` e escala 1.02–1.04 esconde).

Filete de ouro: linha de 1px × 64px, centrada, como divisor de marca.

## Components

### Buttons
Firmes e táteis: grafite sólido, sem gradiente, com resposta clara ao ponteiro e ao teclado.
- **Shape:** cantos de 6px, altura 40px (36px no `sm`, 44px no `lg` e no login).
- **Primary:** grafite com texto branco, 8px × 16px. Hover grafite a 90%.
- **Focus:** anel grafite de 2px com 2px de afastamento. Sobre a faixa grafite, o anel é ouro
  com afastamento grafite.
- **Outline:** fundo branco, borda #E2E8F0, hover #F1F5F9. Ações secundárias ("Transferências",
  "Cancelar").
- **Ghost:** sem fundo, hover #F1F5F9. Ícones do cabeçalho (sair).
- **Destructive:** vermelho erro, só para excluir/cancelar definitivo, sempre com confirmação.
- **Loading:** ícone girando + gerúndio ("Entrando…"); o giro respeita `prefers-reduced-motion`.

### Chips — badges de situação
- **Style:** pílula com fundo claro, texto escuro e borda do mesmo tom, 12px semibold.
- **Estados:** aberto (ardósia), parcial (céu), vencido e parcial·vencido (âmbar), quitado e
  confirmada (verde), bloqueio (rosa), cancelado (cinza claro, **riscado**), rascunho
  (ardósia). O mapa mora em `SituacaoBadge`; estado novo entra lá, nunca inline.

### Cards / Containers
- **Corner Style:** 8px.
- **Background:** branco sobre o fundo do app.
- **Shadow Strategy:** repouso de cartão (ver Elevation).
- **Border:** 1px #E2E8F0.
- **Internal Padding:** 24px; cabeçalho e conteúdo com o mesmo recuo lateral.
- **Cartão de indicador:** descrição em tinta suave + número grande tabular. Destaque de
  atenção em âmbar, não em vermelho.

### Inputs / Fields
- **Style:** branco, borda #E2E8F0, 6px, 40px de altura (44px no login), placeholder em tinta
  suave.
- **Focus:** anel de 2px com afastamento de 2px.
- **Error:** mensagem em caixa `role="alert"` com borda e fundo vermelho a 5–30%, texto em
  português logo acima do botão. Erro de regra do banco vai cru para o toast.
- **Disabled:** 50% de opacidade, cursor bloqueado.

### Navigation
- **Style:** itens em linha sobre a faixa grafite, sans 0.875rem, 6px × 12px, cantos de 6px.
- **Default:** cinza-grafite claro (#B8BDC0, 7:1 sobre grafite); hover branco sobre véu branco
  a 5%.
- **Active:** texto branco sobre véu branco a 10%, com **filete de ouro de 2px** na base — o
  único ponto do app interno onde o ouro aparece.
- **Focus:** anel ouro de 2px.
- **Seletor de entidade:** select de 256px sempre visível à direita, translúcido sobre o
  grafite (borda branca a 15%, fundo a 5%), com raiz do CNPJ e razão social encurtada; o nome
  completo no `title`. A lista aberta continua branca.
- **Largura:** ver Layout — duas linhas e menu rolável abaixo de 1280px. O foco usa anel
  interno (`ring-inset`) porque a faixa rolável cortaria um anel externo.

### Selo da marca (signature)
O conjunto que assina o cliente: logo VO sobre grafite, nome em Cormorant, filete de ouro, e o
rótulo Montserrat caixa alta em ouro ("BPO FINANCEIRO · VO JOIAS"). Contraponto discreto:
"POWERED BY" em Montserrat 10–11px tinta suave + logo Administra360 de 18–22px, a 70% de
opacidade no app. Tudo lido de `src/client/marca.ts`.

### Tabelas
O componente mais usado. Texto 0.875rem, cabeçalho em tinta suave 500, linhas separadas por
borda fina com hover #F1F5F9, células 8px × 12px, valores tabulares à direita, débito em rosa.

## Do's and Don'ts

### Do:
- **Do** usar grafite (#2A2E30) para a ação principal — via `bg-primary`, que já é grafite.
- **Do** colocar ouro (#C2A565) só sobre grafite, em filete, rótulo ou anel de foco.
- **Do** cadastrar marca nova de empresa em `marcasPorCnpj`, com as sete cores do tema e o
  contraste medido (texto 4,5:1 sobre a faixa).
- **Do** tingir a seleção de texto de ouro a 35%.
- **Do** aplicar `tabular-nums` e alinhamento à direita em todo valor monetário.
- **Do** tratar vencido e aviso em âmbar; rosa só para bloqueio e débito.
- **Do** ler nome, logos e textos de marca de `src/client/marca.ts`, nunca de texto solto.
- **Do** manter "powered by Administra360" presente e discreto, menor que a marca do cliente.
- **Do** garantir que relatórios imprimam limpos: moldura oculta, fundo branco.

### Don't:
- **Don't** usar ouro como texto sobre branco ou como fundo de botão.
- **Don't** usar vermelho de erro para estado de negócio (vencido, parcial).
- **Don't** criar tela nova com o primário ardósia do shadcn (#0F172A) — é dívida, não padrão.
- **Don't** usar Cormorant abaixo de 1.5rem nem em tabela.
- **Don't** deixar a marca Administra360 competir com a VO Joias em tamanho ou posição.
- **Don't** mostrar a logo VO sem o contêiner que corta a borda branca de 1px.
- **Don't** escrever cor de cabeçalho fixa no `Layout` — ela vem das variáveis `--cab-*`.
- **Don't** usar texto branco sobre o rosa L'Femme (1,6:1).
