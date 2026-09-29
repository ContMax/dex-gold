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
| `src/pages/Login.tsx`, `src/components/Layout.tsx` (4), `index.html` (2) e `tailwind.config.ts` | Identidade do cliente: login em duas colunas com a marca VO Joias e "powered by Administra360"; cabeçalho com a logo VO e rodapé "powered by"; favicon e título; cores `grafite`/`ouro` e fontes `marca` (Cormorant) e `apoio` (Montserrat). O login deixou de vir preenchido com o usuário demo. Em 25/09/2026, a logo do "powered by" no login virou link para `administra360.com.br` (nova aba). Em 29/09/2026, o painel da marca virou um díptico com as duas lojas atendidas (VO Joias sobre grafite, L'Femme sobre rosa, "&" na costura) e o subtítulo passou a "BPO financeiro da VO Joias e da L'Femme" (`lojasDoGrupo`). Tudo lê `src/client/marca.ts`. | 2026-09-24 | Sim, até a base ler a marca de `src/client/` |
| `PRODUCT.md` | Contexto de produto do portal VO Joias para a skill de design `impeccable` (usuários, escopo, co-branding). Fica na raiz porque é onde a skill lê. A base terá o próprio `PRODUCT.md`, genérico do Administra360 — no merge, **manter a versão do cliente** (`git checkout --ours`). | 2026-09-25 | Sim |
| `src/index.css` e `src/components/Layout.tsx` (5) | Marca na moldura: `--primary` e `--ring` passam a ser o grafite `#2A2E30` (todo botão principal e anel de foco do app herdam); seleção de texto em ouro a 35%; cabeçalho vira faixa grafite, com item ativo em véu branco + filete de ouro, seletor de entidade translúcido e foco em ouro; "powered by" de 10px para 11px. | 2026-09-25 | Sim, até a base ler as cores de `src/client/` |
| `src/components/Layout.tsx` (8) | Numa PF, o cabeçalho usa a marca da PJ de que ela é sócia majoritária (`empresaDaMarca` em `src/lib/entidade.ts`, coluna `socio_majoritario_id` da `9028`). | 2026-09-25 | Sim |
| `src/components/Layout.tsx` (7) | Cabeçalho veste a marca da empresa escolhida: cores por variáveis `--cab-*` vindas de `marcaDaEmpresa()` (`src/client/marca.ts`, pelo CNPJ), logo e nome trocam com fade curto. L'Femme em rosa `#F3BAB9` com texto vinho; o resto usa a VO. A tabela de marcas é território do cliente — o patch na base é só ler as variáveis. | 2026-09-25 | Sim, até a base ler o tema do cabeçalho de `src/client/` |
| `src/components/Layout.tsx` (6) | Cabeçalho responsivo: uma linha a partir de 1280px; abaixo, duas (marca + entidade + sair / menu em faixa rolável que traz a tela atual para dentro a cada navegação). Nome da marca some abaixo de 640px, seletor ocupa o espaço livre, itens com 44px em tela de toque, `aria-label` no seletor, no botão sair e no `nav`. | 2026-09-25 | Sim |
| `src/index.css` (2), `index.html` (3) e o `h1` de 10 páginas | Tipografia da marca no miolo: classe `.titulo-pagina` (Cormorant 600, 2rem) no título de toda tela interna; `table` com algarismos tabulares na base; `tabular-nums` nos números do Painel e do total de Nova venda; Montserrat carregada só no peso 400 (500 e 600 não eram usados). | 2026-09-25 | Sim, até a base ter papel tipográfico de título |
| `DESIGN.md` e `.impeccable/design.json` | Sistema visual do portal VO Joias (grafite/ouro, Cormorant/Montserrat) para a skill `impeccable`. Declara o miolo shadcn-ardósia como dívida a migrar. Mesmo tratamento do `PRODUCT.md` no merge: **manter a versão do cliente**. | 2026-09-25 | Sim |
| `index.html` | Título da aba de "Portal Financeiro — Dex Gold" para "Administra360 — Dex Gold", acompanhando a decisão de marca. | 2026-09-10 | Não. A base já tem o equivalente. |

**Território neutro, sem patch:** `src/lib/entidade.ts`, `src/lib/fornecedor.ts`, `src/lib/cep.ts`, `src/lib/erros.ts`, `src/components/BuscaCadastro.tsx`, `src/components/CamposEndereco.tsx` e `src/components/ConfirmarExclusao.tsx` `src/components/LancamentoDialog.tsx` `src/pages/Relatorios.tsx` (adaptado ao celular em 25/09/2026: filtros em grade, campos de mês a 16px, abas na largura toda, primeira coluna presa nas tabelas, eixo do gráfico compacto) e `src/pages/Transferencias.tsx` são arquivos novos, criados por este repo. Não
existe na base, então não conflita. Quando a Fase 3 levar as colunas cadastrais para o schema da
base, ele deve subir junto.

## Por que este arquivo existe

Divergência entre a base e um cliente é inevitável. O problema nunca foi a divergência: foi ela
ser descoberta no meio de um merge conflitado, sem ninguém lembrar por que aquele arquivo tinha
sido mexido.

Regra prática: **se um patch sobreviveu a três merges, ele provavelmente devia ser uma costura
na base.** Nesse caso, abra a discussão no repo base em vez de reaplicá-lo pela quarta vez.
| `src/pages/VendaNova.tsx` e `src/pages/Vendas.tsx` | Sem **NF de saída** e **chave da NF**: saíram do formulário de venda e a coluna NF saiu da lista. As colunas `nf_saida`/`nf_saida_chave` (`9016`) continuam no banco, nulas. | 2026-09-29 | Sim |
| `src/pages/Compras.tsx` (2) e `src/pages/CompraNova.tsx` (3) | "Vendedor" volta a ser **"Cliente"** — coluna da lista, card, busca e cadastro rápido. Desfaz a troca de 24/09/2026. | 2026-09-29 | Sim |
| `src/pages/Lancamentos.tsx` (3) | Diálogo de baixa avisa quando a empresa não tem conta bancária ativa (antes o botão só ficava desabilitado, sem motivo), com link para Cadastros. | 2026-09-29 | Sim |
| `src/lib/nfe.ts`, `src/pages/CompraImportar.tsx`, `scripts/check-nfe.ts` (novos) | **Importar NF-e de compra**: lê o XML da NF-e ou o PDF da DANFE do Bling (a chave de acesso é a âncora; DV conferido) e cria a compra pelo mesmo fluxo de Nova compra — cliente pelo CPF, `fn_avaliar_compra`, confirmação, justificativa quando bloqueia. Peso bruto da quantidade do item em KG (`9030`); a nota não traz teor nem forma de pagamento. | 2026-09-29 | Sim, até a base ter importação de NF-e |
| `src/App.tsx` (3) e `src/pages/Compras.tsx` (3) | Rota `/compras/importar` e botão **Importar NF-e**; colunas **Peso** e **NF** na lista. | 2026-09-29 | Sim |
| `package.json` (2) | `pdfjs-dist` (leitura do PDF da DANFE, carregado sob demanda; worker via `?worker` para sair `.js` no build) e o script `check:nfe`. | 2026-09-29 | Sim |
| `src/lib/ofx.ts` e `scripts/check-ofx.ts` | FITID repetido no mesmo arquivo ganha sufixo `#2`, `#3` pela ordem. O Itaú monta o FITID com data + valor, e o índice `(conta_id, fitid)` descartava em silêncio o segundo pagamento igual no mesmo dia — no extrato de agosto/2026 da Dex Gold, 5 de 144 movimentos (R$ 97.580 a menos). **Corrigir também na base.** | 2026-09-29 | Sim, até a base receber a correção |
| `supabase/functions/**` (novo) | **Integração Bling** — `bling-autorizacao` (OAuth) e `bling-notas` (leitura de NF-e), com `_shared/bling.ts`. **Exceção decidida em 29/09/2026:** Edge Functions nasceriam na base, mas só Dex Gold e L'Femme usam Bling hoje, então ficam aqui. Um aplicativo privado por conta Bling; Client ID/Secret nos secrets `BLING_<chave>_*`; tokens em `integracao.bling_conexao` (`9031`), fora da API. | 2026-09-29 | Sim, até a base ter integração Bling — aí migrar para lá |
| `supabase/config.toml` (2) | `[functions.bling-autorizacao]` e `[functions.bling-notas]` com `verify_jwt = false`: o retorno do OAuth chega sem JWT; as duas validam o usuário no código. | 2026-09-29 | Sim |
| `src/pages/Cadastros.tsx` (2) | Aba **Integrações** (conexão com o Bling, componente em `src/client/Integracoes.tsx`) e aba controlada pela URL (`?aba=`), para o retorno do OAuth cair direto nela. | 2026-09-29 | Sim |
| `src/lib/nfe.ts` (2) e `scripts/check-nfe.ts` (2) | O leitor passa a trazer itens, desconto, acréscimos, finalidade, parcelas e os códigos de pagamento (para a venda), e `lerXmlNfe` (leitura + DV) para arquivo e Bling. O aviso de unidade que não é peso só vale para nota de entrada. | 2026-09-29 | Sim, até a base ter importação de NF-e |
| `src/pages/CompraImportar.tsx` (2) | Painel **Buscar no Bling** (`src/client/BuscarNoBling.tsx`) com período; as notas do Bling entram na mesma fila dos arquivos. A fila passou a mesclar por atualização funcional, sem duplicar nota buscada duas vezes. | 2026-09-29 | Sim |
| `src/pages/VendaImportar.tsx` (novo), `src/pages/Vendas.tsx` (2) e `src/App.tsx` (5) | **Importar NF-e de venda**: Bling ou XML → venda de balcão confirmada por `fn_importar_venda_nfe` (`9032`). Rota `/vendas/importar` e botão **Importar NF-e** na lista de vendas. | 2026-09-29 | Sim, até a base ter importação de NF-e |
| `src/pages/VendaImportar.tsx` (2), `src/lib/nfe.ts` (3) | Nota **complementar de valor** (finNFe 2 com produto de valor) entra como venda, com aviso; a complementar só de imposto continua fora. Condição (à vista / a prazo + vencimento) editável por linha. Abaixo da forma, o meio de pagamento que a nota declara (`rotuloTPag`). Refinaria (`src/client/refinaria.ts`, novo) sem parcelas vem como TED a prazo em 30 dias. | 2026-09-29 | Sim |
