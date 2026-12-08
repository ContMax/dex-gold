import { ArrowDown, ArrowUp, ArrowUpDown } from "lucide-react";
import { TableHead } from "@/components/ui/table";
import { cn } from "@/lib/utils";

// Ordenação pelo título da coluna (14/11/2026): clicar na coluna ativa inverte o
// sentido; clicar em outra começa no sentido natural dela (texto A→Z, número e
// data do maior para o menor).

export type Ordem<C extends string> = { coluna: C; asc: boolean };

export function proximaOrdem<C extends string>(atual: Ordem<C>, coluna: C, ascNatural: boolean): Ordem<C> {
  return atual.coluna === coluna ? { coluna, asc: !atual.asc } : { coluna, asc: ascNatural };
}

/** Compara com nulos sempre no fim, qualquer que seja o sentido. */
export function comparar(a: number | string | null | undefined, b: number | string | null | undefined, asc: boolean) {
  const vazioA = a == null || a === "";
  const vazioB = b == null || b === "";
  if (vazioA || vazioB) return vazioA === vazioB ? 0 : vazioA ? 1 : -1;
  const r = typeof a === "number" && typeof b === "number"
    ? a - b
    : String(a).localeCompare(String(b), "pt-BR", { sensitivity: "base", numeric: true });
  return asc ? r : -r;
}

export function CabecalhoOrdenavel<C extends string>({ rotulo, coluna, ordem, ascNatural = false, onOrdenar, className, direita }: {
  rotulo: string;
  coluna: C;
  ordem: Ordem<C>;
  /** Sentido do primeiro clique: true para texto (A→Z). */
  ascNatural?: boolean;
  onOrdenar: (o: Ordem<C>) => void;
  className?: string;
  direita?: boolean;
}) {
  const ativa = ordem.coluna === coluna;
  const Icone = !ativa ? ArrowUpDown : ordem.asc ? ArrowUp : ArrowDown;
  return (
    <TableHead className={className} aria-sort={ativa ? (ordem.asc ? "ascending" : "descending") : "none"}>
      <button
        type="button"
        onClick={() => onOrdenar(proximaOrdem(ordem, coluna, ascNatural))}
        className={cn(
          "alvo-toque -mx-1 inline-flex items-center gap-1 rounded px-1 py-0.5 font-medium hover:text-foreground focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-ring",
          direita && "flex-row-reverse",
          ativa ? "text-foreground" : "text-muted-foreground",
        )}
        title={`Ordenar por ${rotulo.toLowerCase()}`}
      >
        {rotulo}
        <Icone className={cn("h-3.5 w-3.5", !ativa && "opacity-40")} aria-hidden />
      </button>
    </TableHead>
  );
}
