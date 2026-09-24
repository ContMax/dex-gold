# Patches locais — arquivos da base editados neste repo

Editar arquivo da base dentro de um repo de cliente **é permitido**, e às vezes inevitável. O
que não pode é ser invisível: no merge seguinte do `upstream`, é esta tabela que se lê para
saber o que reaplicar e o que já pode ser descartado.

Território do cliente (onde escrever é livre, e nada precisa ser registrado):
`src/client/**` · `public/client/**` · `supabase/migrations/9*` ·
`supabase/seed/client_*.sql` · `supabase/tests/client_*.sql` · `.env`

Tudo o mais é da base e entra aqui.

> ⚠ Enquanto a Fase 4 não acontecer, este repo **inteiro** ainda é uma cópia pré-white-label:
> não existe `upstream` configurado, não existe `src/client/`, e as migrations não estão
> divididas. A tabela abaixo registra o que já diverge da base publicada em
> `ContMax/administra360`, para que o merge da Fase 4 saiba o que encontrar.

| Arquivo | Motivo | Data | Ainda necessário? |
|---|---|---|---|
| `src/integrations/supabase/client.ts` | Trazer da base a correção que faz a configuração ausente **falhar alto** em build de produção, em vez de cair em silêncio no stack local. O conteúdo é **idêntico** ao da base — foi copiado, não adaptado. | 2026-09-10 | Não. No merge da Fase 4, aceitar a versão da base (`git checkout --theirs`) resolve sozinho. |
| `supabase/config.toml` | Acrescentar o schema do domínio do cliente a `[api] schemas` quando a Fase 4 criar o schema `gold`. **Ainda não feito** — registrado por antecipação, porque é uma linha da base que o cliente precisa editar. Também recebeu a correção do `site_url` (porta 8080, não 3000) e o aviso contra `config push` em produção. | 2026-09-10 | Sim |
| `src/pages/Cadastros.tsx` | Abas **Fornecedores** (`9011`) e **Clientes** (`9013`) novas; "Entidades" virou "Empresas e sócios"; exclusão com confirmação nas três; endereço unificado em `CamposEndereco`. E, antes disso, o formulário de entidade: `regime` virou dropdown (era `<Input>` de texto livre), some quando o tipo é PF, e o cadastro ganhou razão social, inscrições estaduais, CNAE, endereço e contato — as colunas criadas pela migration `9008`. | 2026-09-10 | Sim, até a Fase 3 levar essas colunas para o schema da base |
| `src/components/Layout.tsx` | O seletor de entidade passou a exibir `rotuloEntidade(e)` em vez de `{e.nome}` — raiz do CNPJ mais razão social encurtada, com o nome inteiro no `title`. O `SelectTrigger` foi de `w-64` para `w-80`. | 2026-09-10 | Sim |
| `src/lib/format.ts` | Somadas `cnpj()`, `documento()`, `cnpjRaiz()`, `cep()` e `telefone()`. As duas primeiras **já existem idênticas na base** — foram copiadas de lá de propósito, para reduzir divergência. As três últimas são novas. | 2026-09-10 | Parcial |
| `src/pages/CompraNova.tsx` | O endereço do cadastro rápido virou `CamposEndereco`, ganhando complemento (que faltava) e CEP automático. Antes disso, o bloco de seleção do vendedor virou `BuscaCadastro`, e o cadastro rápido de pessoa passou a gravar na hora, em diálogo — antes o `insert` só acontecia junto com o da compra, então cancelar a compra perdia o cadastro. O formulário rápido ganhou os campos que a tabela `pessoa` já tinha e nasciam nulos. | 2026-09-10 | Sim |
| `src/pages/CompraNova.tsx` (2) | `fn_acumulado_mes` passou a receber `p_entidade_id` (`9020` — teto mensal por empresa compradora); a query do acumulado entra no cache por entidade. | 2026-09-24 | Sim, até a base adotar o teto por entidade |
| `src/pages/Painel.tsx` | Alertas filtrados por `entidade_id` (`9018`), com `queryKey: ["alertas", entidadeId]`. Antes, `feat/vendas`: card de ciclo de caixa sem descrição e sem mensagem de vazio. | 2026-09-24 | Sim, até a Fase 3 da base levar `entidade_id` ao `alerta` |
| `src/pages/Lancamentos.tsx` | Botão **Novo lançamento** (a pagar/receber, com parcelado e recorrente), **Editar** e **Cancelar com motivo** para lançamento manual, e a parcela `i/N` na lista. As regras moram no trigger da `9023`. | 2026-09-24 | Sim, até a base ter lançamento manual |
| `src/pages/Compras.tsx` | Lista enxuta: sem composição, peso, custo/g fina, teor e NF (a tela de compra deixou de pedir NF e itens por teor — `9025`). Coluna "Cliente" virou "Vendedor", entrou "Forma". | 2026-09-24 | Sim |
| `src/components/Layout.tsx` (2) | Menu sem quebra de linha: `gap-2`, `whitespace-nowrap`, seletor `w-64`, e-mail só em `2xl`. | 2026-09-24 | Sim |
| `src/App.tsx` e `src/components/Layout.tsx` (3) | Rota e item de menu **Relatórios** (DRE, resultado mensal, fluxo de caixa); cabeçalho some na impressão (`print:hidden`). | 2026-09-24 | Sim, até a base ter relatórios |
| `src/App.tsx` (2) e `src/pages/Lancamentos.tsx` (2) | Rota `/transferencias` e botão **Transferências** no cabeçalho de Pagar / Receber (`9027`). | 2026-09-24 | Sim |
| `src/pages/Login.tsx`, `src/components/Layout.tsx` (4), `index.html` (2) e `tailwind.config.ts` | Identidade do cliente: login em duas colunas com a marca VO Joias e "powered by Administra360"; cabeçalho com a logo VO e rodapé "powered by"; favicon e título; cores `grafite`/`ouro` e fontes `marca` (Cormorant) e `apoio` (Montserrat). O login deixou de vir preenchido com o usuário demo. Tudo lê `src/client/marca.ts`. | 2026-09-24 | Sim, até a base ler a marca de `src/client/` |
| `index.html` | Título da aba de "Portal Financeiro — Dex Gold" para "Administra360 — Dex Gold", acompanhando a decisão de marca. | 2026-09-10 | Não. A base já tem o equivalente. |

**Território neutro, sem patch:** `src/lib/entidade.ts`, `src/lib/fornecedor.ts`, `src/lib/cep.ts`, `src/lib/erros.ts`, `src/components/BuscaCadastro.tsx`, `src/components/CamposEndereco.tsx` e `src/components/ConfirmarExclusao.tsx` `src/components/LancamentoDialog.tsx` `src/pages/Relatorios.tsx` e `src/pages/Transferencias.tsx` são arquivos novos, criados por este repo. Não
existe na base, então não conflita. Quando a Fase 3 levar as colunas cadastrais para o schema da
base, ele deve subir junto.

## Por que este arquivo existe

Divergência entre a base e um cliente é inevitável. O problema nunca foi a divergência: foi ela
ser descoberta no meio de um merge conflitado, sem ninguém lembrar por que aquele arquivo tinha
sido mexido.

Regra prática: **se um patch sobreviveu a três merges, ele provavelmente devia ser uma costura
na base.** Nesse caso, abra a discussão no repo base em vez de reaplicá-lo pela quarta vez.
