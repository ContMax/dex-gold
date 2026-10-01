# Ideia: log de alterações (quem mudou o quê, e quando)

> Rascunho de 01/10/2026, saído da auditoria de segurança e perda de dados. **Não implementado.**
> Decidido deixar para outra rodada.

## O problema

Hoje um `UPDATE` em `lancamento`, `baixa`, `compra` ou `conta` **sobrescreve o valor** e só
guarda `updated_at`. Ninguém consegue responder:

- "quem mudou o vencimento deste título?"
- "qual era o valor antes?"
- "o que foi apagado ontem?"

A `apuracao_historico` já faz isso para peso e teor. A ideia é generalizar.

## Desenho

### Tabela `auditoria` (migration `904x`, faixa do cliente)

| Coluna | Tipo | Nota |
|---|---|---|
| `id` | `bigserial` | |
| `tabela` | `text` | `TG_TABLE_NAME` |
| `registro_id` | `uuid` | `id` da linha alterada |
| `operacao` | `text` | `INSERT` / `UPDATE` / `DELETE` |
| `antes` | `jsonb` | só as colunas que mudaram; no `DELETE`, a linha inteira |
| `depois` | `jsonb` | só as colunas que mudaram; no `INSERT`, a linha inteira |
| `campos_alterados` | `text[]` | para filtrar sem abrir o jsonb |
| `usuario_id` | `uuid` | `auth.uid()`, nulo quando é o próprio banco (SQL Editor, `db push`) |
| `papel` | `text` | `fn_papel_atual()` no momento |
| `em` | `timestamptz` | `default now()` |

Índice: `(tabela, registro_id, em desc)`.

### Trigger genérico `fn_auditar()`

- `security definer`, `set search_path = public, pg_temp`, `revoke execute ... from public`.
- `after insert or update or delete ... for each row`.
- No `UPDATE`, compara `to_jsonb(old)` com `to_jsonb(new)` chave a chave e grava só a
  diferença. Ignora `updated_at`. Se nada mudou, não grava.
- Fica nas tabelas `lancamento`, `baixa`, `conciliacao`, `compra`, `venda_balcao`, `conta`,
  `transferencia`, `usuario` e `entidade`.

### Imutável

- RLS `ENABLE` (**nunca `FORCE`**, mesma razão do `alerta`: o trigger SD precisa escrever).
- Policy de `SELECT` só para admin (`is_admin()`).
- **Nenhuma** policy de `INSERT`, `UPDATE` ou `DELETE`: nem admin edita o log.
- Sem FK para as tabelas auditadas. Assim o log sobrevive ao delete do registro, e é isso
  que permite reconstruir o que foi apagado.

## Tela (depois)

Uma aba "Histórico" no detalhe do lançamento e da compra, lendo
`auditoria where tabela = ... and registro_id = ... order by em desc` por `fetchAll`.
Cada linha mostra quem, quando, e `campo: antes → depois`.

## Custo

Cerca de 1 linha por edição. No volume de 01/10/2026 (centenas de registros por tabela), é
desprezível. Se crescer muito, dá para particionar por mês ou arquivar o que tem mais de N anos.

## Cuidados ao implementar

- Toda função nova em `public` nasce como RPC: revogar de `public` (ver a `CLAUDE.md`).
- Os triggers de negócio que fazem `insert`/`update` (baixa automática, alerta) também vão
  gerar log. Isso é desejado, e o `usuario_id` mostra quem disparou.
- Atenção ao `to_jsonb` de colunas grandes: não há nenhuma hoje, mas `documento` ou anexos
  em base64 entrariam inteiros no log.
