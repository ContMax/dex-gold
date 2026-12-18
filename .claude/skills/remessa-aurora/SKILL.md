---
name: remessa-aurora
description: Processo de remessa (leva) da Dex Gold / VO Joias à Aurora (Alpha Minerals) — da compra de ouro de pessoa física ao ZIP com documento, balança, NF e comprovante, ao histórico de remessas e à planilha da Aurora. Use sempre que o assunto for remessa, leva, ZIP para a Aurora, "enviado", "Organizar remessa", histórico de remessas, compra repetida em remessa, importar leva antiga ou as pastas "NN - xxx leva".
---

# Remessa à Aurora (Dex Gold / VO Joias)

## O negócio em uma página

1. A Dex Gold (marca **VO Joias**) **compra joia/ouro de pessoa física**. Cada compra tem NF-e de
   entrada emitida no Bling, que vira compra no portal sozinha (`bling-webhook` / `bling-sincronizar`).
2. De cada compra a Aurora exige **quatro arquivos**: documento do cliente (RG/CNH, frente e verso),
   **foto da balança** (peso da joia), **Nota Fiscal** (DANFE) e **comprovante de pagamento**.
   Ficam em `documento` + bucket privado `remessa` (`src/client/remessa/`, tela `/remessa` para o
   funcionário anexar).
3. Para **vender o ouro à Aurora (Alpha Minerals)**, a Dex junta um lote de compras numa **remessa**
   (no dia a dia, "leva"): um ZIP com **uma pasta por compra**. O ZIP é a remessa completa.
4. A Dex também informa cada compra na **planilha da Aurora** (SharePoint, "OPERAÇÕES - REC JOIAS
   VAREJO") — **Copiar para a planilha Aurora** na remessa à Aurora (após confirmar e no histórico,
   19/11/2026); Planilha .xlsx / Verificar enviadas na barra de Compras.
5. Depois vem a **venda à Aurora** (NF de saída, recebimento em 1.3 Venda Aurora).

Dex Gold e L'FEMME vendem para a Aurora (`vendeParaAurora`, pelos CNPJs 44.439.352 e 54.589.103; L'FEMME desde 17/11/2026). Numeração por empresa: a L'FEMME começa na 1 (`9076`), a Dex segue da 11.

## Regras

- **Para quem e o que vai (19/11/2026, `9078`).** "Organizar remessa" começa no passo **Para quem**:
  dropdown com os clientes **"Compra nosso ouro"** (Cadastros → Clientes, PJ e ativo; Aurora vem marcada)
  ou **Outra empresa** com o nome digitado (`remessa.comprador_nome` e `compra.comprador_nome`, `9079`;
  numera pelo nome, sem diferença de maiúscula/espaço) e
  **O que vai**: Ouro (padrão) · Prata e outros metais · Tudo. Gravado em `remessa.comprador_id` e
  `remessa.metal`; as remessas anteriores são todas Aurora/ouro. **Numeração por comprador**
  (`unique (entidade, comprador, numero)`): a Aurora segue a sequência, empresa nova começa no nº 1.
  Confirmar marca a compra como vendida àquele comprador. ZIP `remessa-<comprador>-N-<data>`,
  PDF "Remessa à Aurora nº N" / "Remessa para <empresa> nº N".
- **Ouro.** O "bruto" da remessa de ouro é o ouro bruto (`vw_compra.peso_ouro_g`, `9074`),
  não o peso da nota: numa nota mista (NF 63990386: 2,0 g 18k + 41,1 g prata) vão 2,0 g. Prata e
  outros metais aparecem como "fora" e compra sem nenhum ouro é recusada. Sem teor informado, o peso
  da nota inteiro conta como ouro (não há como separar; `fn_compra_tem_parte`).

- **Cada parte da compra vai em uma remessa só.** `remessa_compra.parte` (`ouro` | `outros`) com índice
  único `(compra_id, parte)` (`9078`, no lugar do `remessa_compra(compra_id)` da `9072`). A mista pode
  mandar o ouro à Aurora e a prata a outra empresa; "Tudo" grava as partes que ainda faltam e recusa a
  compra que não tem mais nenhuma ("NF … já está na remessa nº N de <comprador> (ouro)").
  Remessa errada **não se refaz criando outra**: corrige-se a existente (com migration/SQL revisado).
- Só compra **confirmada** entra. Cancelada nunca é enviada (trigger `9062` zera `enviado`).
- Compra **vendida a outra empresa** ("Vendido para", `9077`: `comprador_nome` ou um cliente com
  `compra_ouro`) sem remessa só entra numa remessa para esse mesmo comprador; fica fora do Verificar
  enviadas. `enviado` sem comprador vira AURORA pelo trigger `compra_comprador`.
- Numeração por empresa, sequencial: as levas 1–9 vieram das pastas (`9073`); a primeira montada no
  portal é a nº 10 (`9071`).
- **Situação** (`remessa.situacao`): `montada` (criada no portal — toda remessa nova), `enviada`
  (entregue, com `enviada_em`) e `parada` (não seguiu; motivo em `observacao`, ex.: leva 8, ouro foi
  para a fábrica). Em 14/11/2026 o usuário ainda vai definir como e quando a situação muda pela tela;
  até lá, não há botão para trocar.
- Confirmar a remessa marca as compras como **Enviado = Sim** (`compra.enviado`), que também é o
  "Sim" da planilha da Aurora. A leva 8 (parada) ficou com Enviado = Não.
- **Trava (`9080`, 03/12/2026):** compra enviada que está numa remessa não volta para "Não" nem
  troca de comprador ("Essa compra já está na remessa nº N"). Para desfazer, **Excluir remessa** no
  histórico (admin/operador, `fn_excluir_remessa`): as compras que não estão em outra remessa voltam
  para "Não"; os anexos ficam nas compras. Só a mudança é barrada: as que já estavam "Não" dentro de
  remessa (leva 8, a nº 13 em 03/12) podem ser marcadas Sim.

## Montar uma remessa no portal (Compras, Dex Gold)

1. Na lista **Por data**, marcar as compras (checkbox). A coluna Documentos mostra 4/4 e, se for o
   caso, "remessa nº N".
2. **Organizar remessa** → passo **Validar**: o que já está em remessa aparece em vermelho e fica de
   fora; arquivo faltando é aviso âmbar (dá para seguir). Mostra compras · g bruto · g ouro puro.
   **Ouro adicional (sem NF)** (`9085`, 18/12/2026): descrição + teor + gramas para o que não é
   compra (moedas, ouro puro, "ouro 10"). Soma no bruto/puro da remessa, sai no PDF (linhas em
   itálico) e no LEIA-ME do ZIP (não tem pasta). **Compra de CPF nunca vai como adicional: precisa de
   NF.** Com a remessa montada, o detalhe no histórico adiciona e tira adicional.
3. **Continuar** → passo **Confirmar** → **Confirmar a remessa** (`fn_registrar_remessa`).
4. Passo **Baixar**: **Baixar ZIP da remessa** e **Baixar relatório da remessa** (PDF). O ZIP vem
   depois de registrar; se falhar, baixa-se de novo em **Remessas** (histórico), com os arquivos de hoje.

**Remessa avulsa** (`9087`, 18/12/2026): em Organizar remessa, o primeiro passo escolhe **Exportação** (a de sempre)
ou **Avulsa**. Na avulsa, o Validar lista as NFs em ordem com a quantidade de cada teor (começa cheia; dá para mandar só
parte). A NF inteira trava: não entra em outra remessa. Marca "Vendido para"; só relatório PDF. O histórico fica na aba
**Remessas avulsas** do diálogo Remessas.
**Retornar avulsa** (`9088`): quando a avulsa volta do levantamento, o botão ao lado de Excluir marca "Retornou em …" e solta
as NFs (voltam a "Não enviado" e podem entrar em outra remessa). O histórico da avulsa fica.

## Registrar uma leva antiga (feita fora do portal)

As pastas ficam em `Downloads\remessas\NN - <n> leva (ENVIADA dd-mm)`. Cada ZIP tem uma pasta por
cliente, e a DANFE dentro tem a **chave de acesso de 44 dígitos no nome do arquivo**. A chave casa
com `compra.nf_entrada_chave` — é o cruzamento confiável (nome do cliente não é: há clientes com
várias compras). Modelo: `supabase/migrations/9073_remessas_historicas.sql` (temp table `(leva, chave)`,
confere que toda chave achou compra, cria a remessa e as linhas, confere as contagens; se algo não
bate, `raise` e nada é gravado). Ler o ZIP sem extrair: `System.IO.Compression.ZipFile.OpenRead`
no PowerShell e `[regex]::Matches($nome, '\d{44}')`.

Em 14/11/2026: levas 1–9 = 227 pastas, 227 compras, nenhuma repetida. Divergências deixadas para o
usuário: 6 compras das levas 4 e 5 com Enviado = Não (63990138, 63990089, 63990100, 63990113,
63990116, 63990127) e 20 compras confirmadas de outubro fora de qualquer remessa.

Em 16/11/2026 (`9075`, informado pelo usuário): a AMANDA (NF 63990401) foi na **remessa 11**, não na 10,
e a CAROLINE (NF 63990386, 2 g 18k + 41,1 g prata) **não foi enviada** (saiu da 10, Enviado = Não).
Remessa 10 = 15 compras, remessa 11 = 16. O ZIP antigo da pasta "10 - décima leva" tinha as 17.

## Nunca

- Rodar trecho de migration no SQL Editor; aplicar em produção é o arquivo inteiro numa transação +
  `insert` em `supabase_migrations.schema_migrations` (o `db push` dá 403).
- Apagar remessa **enviada**, nem tirar compra dela, sem pedido explícito do usuário.
- Criar uma remessa nova para "completar" outra (foi o erro da antiga nº 12, corrigido na `9072`).
