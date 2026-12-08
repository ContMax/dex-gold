import { useEffect, useState } from "react";
import { Button } from "@/components/ui/button";

// Paginação de lista já carregada (13/11/2026): Pagar/Receber e Conciliação
// mostravam tudo de uma vez. Volta à primeira página quando a lista muda de tamanho
// (filtro novo).
export function usePagina<T>(itens: T[], porPagina = 50) {
  const [pagina, setPagina] = useState(0);
  const total = itens.length;
  const ultima = Math.max(0, Math.ceil(total / porPagina) - 1);
  useEffect(() => setPagina(0), [total]);
  const atual = Math.min(pagina, ultima);
  return {
    visiveis: itens.slice(atual * porPagina, (atual + 1) * porPagina),
    pagina: atual,
    ultima,
    total,
    porPagina,
    setPagina,
  };
}

export function Paginacao({ pagina, ultima, total, porPagina, setPagina }: {
  pagina: number;
  ultima: number;
  total: number;
  porPagina: number;
  setPagina: (p: number) => void;
}) {
  if (total <= porPagina) return null;
  return (
    <div className="flex flex-wrap items-center justify-between gap-2 border-t px-3 py-2 text-sm sm:justify-end md:border-t-0">
      <span className="tabular-nums text-muted-foreground">
        {pagina * porPagina + 1}–{Math.min(total, (pagina + 1) * porPagina)} de {total}
      </span>
      <Button size="sm" variant="outline" disabled={pagina === 0} onClick={() => setPagina(pagina - 1)}>Anterior</Button>
      <Button size="sm" variant="outline" disabled={pagina >= ultima} onClick={() => setPagina(pagina + 1)}>Próxima</Button>
    </div>
  );
}
