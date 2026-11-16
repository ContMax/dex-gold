---
name: calculo-ouro-puro
description: Tabela de pureza e cálculo do ouro puro da Dex Gold (10k, 12k, 14k, 16k, 18k, 20/21k, 22k, 24k, prata e outros metais). Use sempre que o assunto for teor, quilate, kilate, pureza, ouro puro, ouro fino, grama fina, prata, outros metais ou o diálogo de teor da compra — para calcular, explicar, revisar ou mudar a regra.
---

# Cálculo do ouro puro

A fonte da verdade é `docs/client/calculo-ouro-puro.md`. Leia esse documento antes de mudar qualquer coisa.

## Regra

**ouro puro (g) = gramas brutas × pureza**, calculado teor por teor e depois somado.

| Teor | Pureza |
|---|---|
| 10k | 0,41 |
| 12k | 0,41 |
| 14k | 0,58 |
| 16k | 0,66 |
| 18k | 0,71 |
| 20/21k | 0,80 |
| 22k | 0,91 |
| 24k | 0,99 |

- Use **sempre** esta tabela, nunca a pureza teórica (quilate/24).
- **10k e 12k são campos separados**, os dois com 0,41. O antigo "10/12k" virou 10k (id 10).
- **Prata** (`teor.id = 92`) e **Outros metais** (`teor.id = 90`, `metal = 'outros'`) são só gramas, para controle. Eles somam no peso que fecha a nota, mas **nunca** entram no ouro puro, no teor médio, no custo por grama fina ou no estoque de ouro. Toda agregação de fino filtra `teor.metal = 'ouro'`. Na tela, todo teor que não é ouro vai para o bloco de baixo do diálogo e para uma linha à parte no resumo.
- **Peso bruto de ouro ≠ peso da nota** (`9074`): `vw_compra.peso_ouro_g` (só itens de ouro) é o que vai à Aurora e à coluna "Peso ouro" de Compras; `peso_outros_g` é prata/outros. `peso_bruto_g` é a nota inteira.

## Onde está no código

- O banco calcula: `teor.pureza` → `compra_item.gramas_finas_declaradas` (coluna gerada) → `vw_compra`, `vw_movimento_ouro`, `fn_teores_periodo` (migration `9050`).
- A tela, `src/client/TeorCompra.tsx`, só mostra uma prévia. Quem grava é o banco.

## Para mudar uma pureza

1. Crie uma migration nova `supabase/migrations/9xxx_*.sql` (faixa do cliente). Nunca edite a `0006` nem a `9050`, que já estão em produção.
2. Decida com o usuário se o histórico deve ser recalculado (`compra_item.pureza_declarada`).
3. Atualize a tabela aqui e em `docs/client/calculo-ouro-puro.md`.
4. Aplique conforme o `CLAUDE.md`: produção, sem `db reset`, pelo MCP numa transação.
