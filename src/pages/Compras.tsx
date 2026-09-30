import { Link } from "react-router-dom";
import { useQuery } from "@tanstack/react-query";
import { supabase, type Views } from "@/integrations/supabase/client";
import { fetchAll } from "@/lib/fetchAll";
import { useEntidade } from "@/hooks/useEntidade";
import { usePeriodo } from "@/hooks/usePeriodo";
import { FiltroPeriodo } from "@/components/FiltroPeriodo";
import { brl, data as fmtData, documento, num } from "@/lib/format";
import { Button } from "@/components/ui/button";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { SituacaoBadge } from "@/components/SituacaoBadge";

type Compra = Views<"vw_compra">;

export default function Compras() {
  const { entidadeId } = useEntidade();
  const { de, ate, frase } = usePeriodo();
  const compras = useQuery({
    queryKey: ["compras", entidadeId, de, ate],
    enabled: !!entidadeId,
    queryFn: () => fetchAll<Compra>((f, t) => {
      let q = supabase.from("vw_compra").select("*").eq("entidade_id", entidadeId);
      if (de && ate) q = q.gte("data", de).lte("data", ate);
      return q.order("data", { ascending: false }).order("id").range(f, t);
    }),
  });
  // Totais do período sem as canceladas: é o que de fato foi comprado.
  const validas = (compras.data ?? []).filter((c) => c.situacao !== "cancelada");
  const totalValor = validas.reduce((s, c) => s + (c.valor_pago ?? 0), 0);
  const totalPeso = validas.reduce((s, c) => s + (c.peso_bruto_g ?? 0), 0);

  return (
    <div className="space-y-4">
      <div className="flex items-center justify-between">
        <h1 className="titulo-pagina">Compras</h1>
        <div className="flex gap-2">
          <Button variant="outline" asChild><Link to="/compras/importar">Importar NF-e</Link></Button>
          <Button asChild><Link to="/compras/nova">Nova compra</Link></Button>
        </div>
      </div>
      <div className="flex flex-wrap items-start justify-between gap-3">
        <FiltroPeriodo />
        {compras.isSuccess && (
          <div className="text-sm tabular-nums text-muted-foreground" aria-live="polite">
            <b className="text-foreground">{validas.length}</b> {validas.length === 1 ? "compra" : "compras"} · <b className="text-foreground">{brl(totalValor)}</b>
            {totalPeso > 0 && <> · {num(totalPeso, 1)} g</>}
          </div>
        )}
      </div>
      <div className="rounded-md border bg-background">
        <Table>
          <TableHeader>
            <TableRow>
              <TableHead>Data</TableHead>
              <TableHead>Cliente</TableHead>
              <TableHead>Forma</TableHead>
              <TableHead className="text-right">Peso</TableHead>
              <TableHead className="text-right">Valor</TableHead>
              <TableHead>NF</TableHead>
              <TableHead>Leva</TableHead>
              <TableHead>Situação</TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {compras.isLoading && <TableRow><TableCell colSpan={8} className="text-center text-muted-foreground">Carregando…</TableCell></TableRow>}
            {!compras.isLoading && (compras.data ?? []).length === 0 && (
              <TableRow><TableCell colSpan={8} className="text-center text-muted-foreground">Nenhuma compra desta empresa {frase}.</TableCell></TableRow>
            )}
            {(compras.data ?? []).map((c) => (
              <TableRow key={c.id}>
                <TableCell>{fmtData(c.data)}</TableCell>
                <TableCell>
                  <div>{c.pessoa_nome}</div>
                  <div className="text-xs text-muted-foreground">{documento(c.cpf)}</div>
                </TableCell>
                <TableCell className="text-xs">{c.forma_pagamento?.replace("_", " + ").toUpperCase()}</TableCell>
                <TableCell className="whitespace-nowrap text-right tabular-nums">{c.peso_bruto_g != null ? `${num(c.peso_bruto_g, 1)} g` : "—"}</TableCell>
                <TableCell className="text-right font-medium">{brl(c.valor_pago)}</TableCell>
                <TableCell className="font-mono text-xs">{c.nf_entrada ?? "—"}</TableCell>
                <TableCell className="text-xs text-muted-foreground">{c.numero_controle ? `#${c.numero_controle}` : "—"}</TableCell>
                <TableCell><SituacaoBadge situacao={c.situacao} /></TableCell>
              </TableRow>
            ))}
          </TableBody>
        </Table>
      </div>
    </div>
  );
}
