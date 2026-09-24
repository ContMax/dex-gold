# Portal Financeiro — BPO Dex Gold

MVP **local** do controle financeiro. React + TypeScript + Vite + Tailwind + shadcn/ui,
Supabase local via CLI (Docker), TanStack Query.

O schema (sete migrations em `supabase/migrations/`) é a fonte da verdade das regras
de negócio. O detalhe que manda no produto: **compra-se por grama bruta a teor
declarado no balcão e vende-se por grama fina apurada na refinação.** A diferença é a
margem inteira, e toda tela carrega esse número.

Decisões do schema estão em [`SCHEMA.md`](SCHEMA.md) (o README original do pacote).

## Subir

```bash
npm install
npx supabase start        # sobe o Docker, aplica as 7 migrations e roda o seed de demonstração
npm run dev               # http://localhost:8080
```

Se o banco já estava de pé, `npx supabase db reset` recria tudo do zero (migrations + seed).

**Usuário de demonstração:** `demo@dexgold.com.br` / `demo1234` (papel `admin`).

O seed cria o usuário em `auth.users` **e** a linha em `public.usuario` com `ativo = true`.
Sem a segunda, `pode_operar()` é falso e o app loga vendo tudo vazio, sem erro.

## Testes de fumaça

```bash
npm run db:test           # roda supabase/tests/smoke.sql e smoke_financeiro.sql pelo psql do container
```

Dois erros no meio da saída são **propositais**: o CASO 3 de `smoke.sql` (bloqueio por
custo/grama fina) e o F3 de `smoke_financeiro.sql` (baixa acima do saldo). Os testes
inserem dados; rode `npx supabase db reset` depois para voltar ao seed limpo.

## O que o seed deixa pronto

`supabase/seed/demo.sql` — operação de mai–set/2026 da Dex Gold:

- Duas contas (corrente e reserva), cotação do ouro dia a dia (~R$ 600/g fina).
- 40 compras, quase tudo 18k, algumas com 14k e 10/12k. R$ 800 a R$ 33.500.
- 4 levas: 1 e 2 liquidadas, 3 apurada com recebimento parcial **vencido**, 4 aberta.
- Frete, honorários, aluguel, DAS (um vencido), aporte do sócio.
- Extrato mai–ago da conta corrente: até julho conciliado; agosto pendente, com
  **duas linhas sem lançamento** (tarifa e um PIX avulso).
- Alertas plantados: um **bloqueio** (NF 63990236, confirmada com justificativa) e
  avisos (custo baixo na NF 63990229, 90% do teto no CPF 566.848.600-10, desvios de teor).

`supabase/seed/extrato_setembro.ofx` — arquivo para testar o importador (4 linhas, uma já
existente no seed).

## Como verificar cada critério de aceite

1. **Banco e testes** — `npx supabase start` sem erro; `npm run db:test` termina com F9 impresso.
2. **Login e painel** — `npm run dev`, entrar com o usuário demo. Painel mostra saldo
   ~R$ 74 mil, a receber ~R$ 54 mil, 1 bloqueio, capital na rua ~R$ 135 mil, gráfico de 90 dias.
3. **Baixa parcial** — Pagar / Receber → "DAS Simples Nacional — 07/2026" → Baixar com
   R$ 3.000. Situação vira "Parcial · vencido", saldo cai para R$ 3.800, aging atualiza.
4. **Baixa acima do saldo** — no mesmo título, Baixar com R$ 10.000. Toast mostra a
   mensagem do trigger: *"Baixa de R$ 10.000,00 excede o saldo do lançamento (valor
   R$ 6.800,00, já baixado R$ 3.000,00)."*
5. **OFX idempotente** — Conciliação → Importar OFX → `supabase/seed/extrato_setembro.ofx`.
   Primeira vez: "4 linha(s) no arquivo, 3 nova(s)". Segunda vez: "0 nova(s)".
6. **Conciliar automático** — casa 14 linhas de agosto; sobram a tarifa de 15/08, o PIX
   avulso de 27/08 (e a tarifa de 01/09 se o OFX foi importado). Selecionar uma linha e
   uma baixa de valores diferentes e clicar em "Conciliar selecionados" mostra a recusa do
   trigger.
7. **Compra bloqueada** — Compras → Nova compra: qualquer cliente, R$ 17.630, NF `63990300`,
   38,1 g de 18k. O painel lateral já avisa (R$ 616,97/g fina, acima de 95% da cotação).
   Salvar abre "Compra bloqueada" com o alerta; preencher a justificativa confirma, gera o
   título a pagar já baixado, e o alerta fica aberto no painel.
8. **Build** — `npm run typecheck` e `npm run build` limpos.

## Estrutura

```
src/
  integrations/supabase/   client.ts, types.ts (gerado: npx supabase gen types typescript --local)
  hooks/                   useAuth, useEntidade (seletor global), useCadastros
  lib/                     fetchAll (paginação .range), format (BRL/datas), ofx (parser + SHA-256), queryClient
  pages/                   Painel, Lancamentos, Conciliacao, Compras, CompraNova, Cadastros, Login
  components/ui/           shadcn (button, input, dialog, select, tabs, table, badge…)
supabase/
  migrations/  001–007 (não alterar)     tests/  smoke.sql, smoke_financeiro.sql
  seed/        demo.sql, extrato_setembro.ofx
```

## Regras seguidas no front

- Saldo, situação, aging, projeção, capital empatado: **sempre da view/função**. O único
  cálculo no cliente é o painel "ao vivo" da nova compra (Σ gramas × pureza e o valor
  digitado somado ao `fn_acumulado_mes`), que ainda não existe no banco enquanto se digita.
- Erro de trigger vai para o toast como veio do Postgres.
- Toda listagem usa `fetchAll` com `.range()` e `.order()` estável.
- Depois de baixa, conciliação ou compra, `invalidarFinanceiro()` invalida lançamentos,
  aging, saldo, painel, projeção, capital e alertas.
- Alerta nunca é apagado: só recebe `tratativa` + `tratado_em` (bloco no painel).

## Observações sobre o schema (não contornadas)

- A exceção de `compra_confirmada_trg` faz rollback dos alertas que `fn_avaliar_compra`
  acabou de inserir. Por isso o front chama `fn_avaliar_compra` por RPC **antes** do update
  de confirmação: os alertas ficam gravados e a contagem de bloqueios decide se pede
  justificativa.
- `fn_projecao_caixa` filtra `data between current_date and …`, então títulos já
  vencidos não entram na projeção, apesar do comentário da função dizer o contrário.
- ~~`alerta` não tem `entidade_id`~~ — corrigido na `9018` (24/09/2026): o alerta herda a
  empresa da compra, leva ou apuração, e o painel conta só os da entidade selecionada.

## Fora de escopo

Autenticação real, deploy, importação das planilhas históricas, WhatsApp, exportação, câmbio.
