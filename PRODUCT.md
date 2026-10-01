# Product

<!-- impeccable:product-schema 1 -->

## Platform

web

## Users

- **Operador da ContMax (usuário principal).** A equipe de BPO financeiro da ContMax opera o
  portal pelo cliente: lança contas a pagar e a receber, registra compras de ouro no balcão,
  dá baixa, importa extrato OFX e concilia. Trabalho repetitivo e de volume, feito todo dia.
- **Dono da VO Joias (consulta).** Entra para ver a situação da empresa — saldo, painel,
  DRE, resultado mensal e fluxo de caixa. Não é quem digita os lançamentos. Desde 30/09/2026
  tem login próprio, só leitura no banco — desde 01/10/2026 é o papel **operador**: vê uma página só, o
  **Dashboard**, feito para o desktop — compra, venda e a diferença; a receber (vendido e
  ainda sem baixa); fluxo de caixa realizado e previsto de 30 dias — e navega entre as
  empresas e PFs pelo seletor. Vendas, Pagar / Receber e Relatórios não aparecem para ele.

## Product Purpose

Portal de BPO financeiro da VO Joias, operado pela ContMax. Concentra contas a pagar e a
receber, compras de ouro, conciliação bancária e relatórios num lugar só, por empresa.
Sucesso é o operador fechar o financeiro do cliente sem planilha paralela, e o dono ler a
saúde do negócio sem pedir relatório por mensagem.

É o cliente número 1 da plataforma white-label **Administra360**, produto da ContMax.

## Positioning

Não é um ERP de prateleira: é o núcleo Administra360 personalizado em código para um
negócio de compra de ouro, com as regras do negócio (teto de isenção mensal por empresa
compradora, alertas de compra, entidades isoladas) garantidas pelo banco, não pela tela.
Quem o opera é o escritório contábil que já cuida do cliente.

## Operating Context

- **Dex Gold** é a razão social (CNPJ); **VO Joias** é a marca desse CNPJ — o nome da
  "loja", o que aparece no Instagram para os clientes dela. São a mesma empresa. A tela usa
  **VO Joias**; o nome jurídico aparece onde é dado cadastral.
- O grupo tem uma segunda loja: **L'Femme** (L'femme Joias LTDA, CNPJ 54.589.103/0001-68), com
  marca e logo próprias. Quando ela está selecionada, o portal mostra a marca L'Femme no
  cabeçalho; as demais empresas usam a da VO Joias.
- Cada pessoa física cadastrada é a **sócia majoritária** ("dona") de um CNPJ do grupo:
  Gabriel Valter Oliveira Ocampo da Dex Gold, Laura dos Santos Feltrin da L'Femme
  (`entidade.socio_majoritario_id`, migration 9028). Com uma PF selecionada, o cabeçalho veste
  a marca da empresa dela. O vínculo é cadastral: as entidades continuam sem se conversar.
- O negócio: compra ouro de pessoas físicas no balcão e vende a uma refinaria (Alpha
  Minerals, também chamada Aurora).
- Várias entidades — empresas e o sócio pessoa física — que **não se conversam**: cada uma
  tem os próprios lançamentos, contas, compras e alertas, e toda tela filtra pelo seletor de
  entidade. Dinheiro entre empresas só por transferência.
- Rotina do operador: extrato bancário em OFX importado e conciliado; baixas parciais;
  lançamentos parcelados e recorrentes.

## Capabilities and Constraints

- Telas: Painel, Pagar / Receber (lançamentos), Conciliação, Compras, Vendas,
  Transferências, Relatórios (DRE por competência, resultado mensal, fluxo de caixa) e
  Cadastros (empresas e sócios, pessoas, fornecedores, clientes, categorias).
- **Fora do escopo, por decisão:** ciclo do ouro (leva, refino, apuração); NF de entrada e
  itens por teor na compra; exportação Excel. Relatórios saem por impressão/PDF.
- Saldo, situação, aging e projeção vêm sempre do banco (view ou função); a tela nunca
  calcula saldo gravado. Erros de regra chegam do Postgres já em português e em BRL e vão
  crus para o toast.
- Stack existente: Vite + React 19 + TypeScript, Tailwind 3, shadcn/ui, Supabase, recharts,
  sonner. Sem linter nem testes de front neste repo — chegam pela base.
- Cadastro público desligado; conta nova só pelo painel do Supabase.
- Tudo em português do Brasil, valores em BRL.
- **Território:** este PRODUCT.md descreve o portal da VO Joias. O produto genérico
  Administra360 terá o próprio PRODUCT.md no repo base.
- Em aberto: o que o dono da VO Joias pode ou não ver (alcance por entidade ainda não existe
  no schema); plano pago do Supabase antes de usuário real entrar.

## Brand Commitments

- **Co-branding:** marca **VO Joias** na frente, "powered by **Administra360**" como
  assinatura da plataforma. Já aplicado no login e no cabeçalho.
- A identidade do cliente é lida de `src/client/marca.ts` e `public/client/` — não de texto
  solto nas telas —, para outro cliente da Administra360 trocar só esses arquivos.
- Assets: `public/client/logo-VOJoias.png`, `public/client/logo-administra.webp`,
  `public/client/simbolo-administra.webp`, `public/client/logo-LFemme-original.png` (logo
  completo da L'Femme) e `public/client/simbolo-LFemme.png` (só o monograma, para o cabeçalho).
- Nunca inverter os papéis: a ContMax constrói e opera o sistema; a VO Joias é a cliente.

## Evidence on Hand

- Dados reais em produção são poucos (banco aplicado sem seed em 10/09/2026). O seed de
  demonstração é fictício e **nunca** deve ser apresentado como operação real.
- Não há depoimentos, números de clientes ou métricas de uso — não inventar.

## Product Principles

1. **O banco é a verdade.** A tela mostra o que o Postgres calcula e explica o que ele
   recusa; nunca recalcula por conta própria.
2. **Uma entidade de cada vez.** Toda tela deixa claro de qual empresa ou sócio se está
   falando; misturar entidades é erro, não conveniência.
3. **O operador primeiro.** Densidade, velocidade de lançamento e leitura rápida de
   situação valem mais que vitrine; o dono consulta o mesmo dado, sem tela paralela.
4. **Marca do cliente, costura da plataforma.** O que é VO Joias mora em `src/client/`;
   o resto é Administra360 e deve continuar mesclável com a base.
