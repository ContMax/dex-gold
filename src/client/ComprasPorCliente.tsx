import { useQuery } from "@tanstack/react-query";
import { supabase, type Views } from "@/integrations/supabase/client";
import { fetchAll } from "@/lib/fetchAll";
import { brl, data as fmtData, documento, num } from "@/lib/format";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { useTeoresCompra } from "@/client/TeorCompra";

// Compras agrupadas por cliente no período do filtro (05/11/2026): as datas
// juntas, o peso e as gramas somadas por quilate, e o valor total. Recebe as
// linhas já filtradas pela tela (situação, busca e sem canceladas).

type Compra = Views<"vw_compra">;
type Item = { compra_id: string; teor_id: number; gramas_brutas: number };

type Grupo = {
  chave: string;
  nome: string | null;
  cpf: string | null;
  compras: number;
  datas: string[];
  peso: number;
  valor: number;
  gramas: Map<number, number>;
  semTeor: boolean;
};

/** Gramas por teor das compras do período. A chave começa com "compra_item": o TeorDialog invalida ao salvar. */
function useItensPeriodo(entidadeId: string | null | undefined, de: string | null | undefined, ate: string | null | undefined) {
  return useQuery({
    queryKey: ["compra_item", "periodo", entidadeId, de, ate],
    enabled: !!entidadeId,
    queryFn: () => fetchAll<Item>((f, t) => {
      let q = supabase
        .from("compra_item")
        .select("compra_id, teor_id, gramas_brutas, compra!inner(entidade_id, data)")
        .eq("compra.entidade_id", entidadeId!);
      if (de && ate) q = q.gte("compra.data", de).lte("compra.data", ate);
      return q.order("compra_id").order("teor_id").range(f, t) as unknown as PromiseLike<{ data: Item[] | null; error: { message: string } | null }>;
    }),
  });
}

export function ComprasPorCliente({ compras, entidadeId, de, ate, vazio }: {
  compras: Compra[];
  entidadeId: string | null | undefined;
  de: string | null | undefined;
  ate: string | null | undefined;
  vazio: string;
}) {
  const itens = useItensPeriodo(entidadeId, de, ate);
  const teores = useTeoresCompra();
  const teorPorId = new Map((teores.data ?? []).map((t) => [t.id, t]));

  const itensPorCompra = new Map<string, Item[]>();
  for (const i of itens.data ?? []) {
    const lista = itensPorCompra.get(i.compra_id) ?? [];
    lista.push(i);
    itensPorCompra.set(i.compra_id, lista);
  }

  const grupos = new Map<string, Grupo>();
  for (const c of compras) {
    // O CPF/CNPJ é o que diz "mesmo cliente": vem em toda compra, e cliente_id/pessoa_id variam conforme a origem.
    const chave = c.cpf?.replace(/\D/g, "") || c.pessoa_id || c.cliente_id || c.pessoa_nome || c.id!;
    const g: Grupo = grupos.get(chave) ?? { chave, nome: c.pessoa_nome, cpf: c.cpf, compras: 0, datas: [], peso: 0, valor: 0, gramas: new Map(), semTeor: false };
    g.compras += 1;
    if (c.data) g.datas.push(c.data);
    g.peso += c.peso_bruto_g ?? 0;
    g.valor += c.valor_pago ?? 0;
    const doItem = itensPorCompra.get(c.id!);
    if (doItem?.length) {
      for (const i of doItem) g.gramas.set(i.teor_id, (g.gramas.get(i.teor_id) ?? 0) + Number(i.gramas_brutas));
    } else {
      g.semTeor = true;
    }
    grupos.set(chave, g);
  }
  // Maior valor primeiro: ajuda a acompanhar o teto mensal por cliente.
  const linhas = [...grupos.values()].sort((a, b) => b.valor - a.valor || (a.nome ?? "").localeCompare(b.nome ?? ""));

  const composicao = (g: Grupo) =>
    [...g.gramas.entries()]
      .sort(([a], [b]) => (teorPorId.get(a)?.ordem ?? 999) - (teorPorId.get(b)?.ordem ?? 999))
      .map(([id, gramas]) => `${teorPorId.get(id)?.rotulo ?? "?"} ${num(gramas, 1)} g`)
      .join(" · ");

  const carregando = itens.isLoading || teores.isLoading;

  return (
    <Table>
      <TableHeader>
        <TableRow>
          <TableHead>Cliente</TableHead>
          <TableHead className="text-right">Compras</TableHead>
          <TableHead>Datas</TableHead>
          <TableHead className="text-right">Peso</TableHead>
          <TableHead>Teor</TableHead>
          <TableHead className="text-right">Valor</TableHead>
        </TableRow>
      </TableHeader>
      <TableBody>
        {linhas.length === 0 && (
          <TableRow><TableCell colSpan={6} className="text-center text-muted-foreground">{vazio}</TableCell></TableRow>
        )}
        {linhas.map((g) => (
          <TableRow key={g.chave}>
            <TableCell>
              <div>{g.nome}</div>
              <div className="text-xs text-muted-foreground">{documento(g.cpf)}</div>
            </TableCell>
            <TableCell className="text-right tabular-nums">{g.compras}</TableCell>
            <TableCell className="text-xs tabular-nums">
              {[...g.datas].sort().map((d) => fmtData(d).slice(0, 5)).join(" · ")}
            </TableCell>
            <TableCell className="whitespace-nowrap text-right tabular-nums">{g.peso > 0 ? `${num(g.peso, 1)} g` : "—"}</TableCell>
            <TableCell className="text-xs">
              {carregando ? (
                <span className="text-muted-foreground">…</span>
              ) : (
                <>
                  {composicao(g)}
                  {g.semTeor && <span className="text-amber-700 dark:text-amber-400">{g.gramas.size ? " · " : ""}pendente</span>}
                </>
              )}
            </TableCell>
            <TableCell className="text-right font-medium tabular-nums">{brl(g.valor)}</TableCell>
          </TableRow>
        ))}
      </TableBody>
    </Table>
  );
}
