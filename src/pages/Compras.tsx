import { Link } from "react-router-dom";
import { useQuery } from "@tanstack/react-query";
import { supabase, type Views } from "@/integrations/supabase/client";
import { fetchAll } from "@/lib/fetchAll";
import { useEntidade } from "@/hooks/useEntidade";
import { brl, cpf, data as fmtData, num } from "@/lib/format";
import { Button } from "@/components/ui/button";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { SituacaoBadge } from "@/components/SituacaoBadge";

// peso_bruto_g e nf_entrada_chave vêm da 9030; sai daqui quando o types.ts for regenerado.
type Compra = Views<"vw_compra"> & { peso_bruto_g?: number | null; nf_entrada_chave?: string | null };

export default function Compras() {
  const { entidadeId } = useEntidade();
  const compras = useQuery({
    queryKey: ["compras", entidadeId],
    enabled: !!entidadeId,
    queryFn: () => fetchAll<Compra>((f, t) => supabase.from("vw_compra").select("*").eq("entidade_id", entidadeId).order("data", { ascending: false }).order("id").range(f, t)),
  });

  return (
    <div className="space-y-4">
      <div className="flex items-center justify-between">
        <h1 className="titulo-pagina">Compras</h1>
        <div className="flex gap-2">
          <Button variant="outline" asChild><Link to="/compras/importar">Importar NF-e</Link></Button>
          <Button asChild><Link to="/compras/nova">Nova compra</Link></Button>
        </div>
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
              <TableRow><TableCell colSpan={8} className="text-center text-muted-foreground">Nenhuma compra nesta empresa.</TableCell></TableRow>
            )}
            {(compras.data ?? []).map((c) => (
              <TableRow key={c.id}>
                <TableCell>{fmtData(c.data)}</TableCell>
                <TableCell>
                  <div>{c.pessoa_nome}</div>
                  <div className="text-xs text-muted-foreground">{cpf(c.cpf)}</div>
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
