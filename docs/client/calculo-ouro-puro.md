# Cálculo do ouro puro

Esta é a fonte da verdade da tabela de pureza da Dex Gold, decidida com o usuário em 28/10/2026 e aplicada pela migration `9050_teores_ouro_puro.sql`.

## Fórmula

```
ouro puro (g) = gramas brutas × pureza do teor
```

Numa compra com mais de um teor, calcula-se teor por teor e depois soma-se.

Exemplo: 10 g de 18k mais 4 g de 14k = 10 × 0,71 + 4 × 0,58 = **9,42 g de ouro puro**.

## Tabela de pureza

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

São as purezas que a operação usa, e não as teóricas (pelas teóricas, 18k seria 18/24 = 0,75). Para o ouro puro, valem sempre os números desta tabela.

- **10k e 12k ficam separados no lançamento**, mas os dois usam a mesma pureza, 0,41. Até a `9050` existia um só "10/12k". As compras lançadas nele passaram a ser 10k (mesmo id, `teor.id = 10`).
- **20/21k continua junto.**

## Prata e outros metais

Prata e outros metais não têm quilate. Na compra, cada um aparece como um campo próprio, abaixo dos campos de ouro:

| Campo | `teor.id` | `teor.metal` | Desde |
|---|---|---|---|
| **Prata** | 92 | `prata` | `9050` |
| **Outros metais** | 90 | `outros` | `9051`/`9052` (28/10/2026) |

A regra é a mesma para os dois. Eles existem para controle:

- as gramas **entram na soma que fecha o peso da nota**;
- elas **não entram no ouro puro**, nem no teor médio, no custo por grama fina ou no estoque de ouro;
- no resumo por teor, cada um aparece numa linha à parte, fora das porcentagens.

A `teor.pureza` deles (0,925 na prata; 1 em outros metais, só para passar no check da tabela) não é usada por nenhum cálculo de ouro: toda agregação de fino filtra `metal = 'ouro'`.

## Histórico recalculado

A pureza de cada item fica gravada em `compra_item.pureza_declarada` (snapshot). Mesmo assim, por decisão do usuário, a `9050` recalculou todos os itens já lançados com a tabela nova. Daqui em diante, o snapshot volta a valer: mudar a tabela de novo **não** reescreve o histórico, a menos que a migration nova faça isso de propósito.

## Onde a regra mora

| Onde | O quê |
|---|---|
| `teor.pureza` | a tabela acima |
| `compra_item.gramas_finas_declaradas` | coluna gerada: `gramas_brutas × pureza_declarada` |
| `vw_compra` | ouro puro e teor médio da compra, só ouro |
| `vw_movimento_ouro` / `vw_saldo_ouro` | estoque de ouro puro, só ouro |
| `fn_teores_periodo` | resumo por teor; `gramas_finas` é nulo na prata |
| `src/client/TeorCompra.tsx` | diálogo de teor (pré-visualização) e resumo (`useTeoresPeriodo`) |
| `src/client/relatorioTeores.ts` | o mesmo resumo em PDF (Compras → Baixar relatório), sem as % |

A tela só mostra uma prévia do cálculo. Quem grava o valor é o banco.

## Para mudar uma pureza

Crie uma migration nova na faixa do cliente (`9xxx`) com o `update teor`. Decida nela se o histórico deve ser recalculado (`update compra_item set pureza_declarada = …`) e atualize esta tabela. **Nunca edite a `0006_seed.sql` nem a `9050`**, que já foram aplicadas em produção.
