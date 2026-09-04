import { Link } from "react-router-dom";
import { useQuery } from "@tanstack/react-query";
import { supabase, type Views } from "@/integrations/supabase/client";
import { fetchAll } from "@/lib/fetchAll";
import { useEntidade } from "@/hooks/useEntidade";
import { brl, cpf, data as fmtData, gramas, pct } from "@/lib/format";
import { Button } from "@/components/ui/button";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { SituacaoBadge } from "@/components/SituacaoBadge";

type Compra = Views<"vw_compra">;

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
        <h1 className="text-2xl font-semibold">Compras</h1>
        <Button asChild><Link to="/compras/nova">Nova compra</Link></Button>
      </div>
      <p className="text-sm text-muted-foreground">
        Compra-se por grama bruta a teor declarado; vende-se por grama fina apurada. A coluna "custo / g fina" é a que mede a margem.
      </p>
      <div className="rounded-md border bg-background">
        <Table>
          <TableHeader>
            <TableRow>
              <TableHead>Data</TableHead>
              <TableHead>Cliente</TableHead>
              <TableHead>Composição</TableHead>
              <TableHead className="text-right">Peso bruto</TableHead>
              <TableHead className="text-right">Valor</TableHead>
              <TableHead className="text-right">Custo / g fina<br /><span className="font-normal">declarada · apurada</span></TableHead>
              <TableHead className="text-right">Teor<br /><span className="font-normal">declarado · apurado</span></TableHead>
              <TableHead>NF</TableHead>
              <TableHead>Leva</TableHead>
              <TableHead>Situação</TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {compras.isLoading && <TableRow><TableCell colSpan={10} className="text-center text-muted-foreground">Carregando…</TableCell></TableRow>}
            {(compras.data ?? []).map((c) => (
              <TableRow key={c.id}>
                <TableCell>{fmtData(c.data)}</TableCell>
                <TableCell>
                  <div>{c.pessoa_nome}</div>
                  <div className="text-xs text-muted-foreground">{cpf(c.cpf)}</div>
                </TableCell>
                <TableCell className="text-xs">{c.composicao}</TableCell>
                <TableCell className="text-right">{gramas(c.gramas_brutas)}</TableCell>
                <TableCell className="text-right font-medium">{brl(c.valor_pago)}</TableCell>
                <TableCell className="text-right">
                  {brl(c.custo_grama_fina_declarada)}
                  {c.custo_grama_fina_apurada != null && <span className="text-muted-foreground"> · {brl(c.custo_grama_fina_apurada)}</span>}
                </TableCell>
                <TableCell className="text-right">
                  {pct(c.teor_declarado_medio)}
                  {c.teor_apurado != null && (
                    <span className={(c.desvio_teor ?? 0) > 0.08 ? "text-amber-700" : "text-muted-foreground"}> · {pct(c.teor_apurado)}</span>
                  )}
                </TableCell>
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
