import { useState } from "react";
import { Link } from "react-router-dom";
import { useMutation, useQuery } from "@tanstack/react-query";
import { toast } from "sonner";
import { supabase, type Views } from "@/integrations/supabase/client";
import { fetchAll } from "@/lib/fetchAll";
import { useEntidade } from "@/hooks/useEntidade";
import { useAuth } from "@/hooks/useAuth";
import { usePeriodo } from "@/hooks/usePeriodo";
import { FiltroPeriodo } from "@/components/FiltroPeriodo";
import { invalidarFinanceiro } from "@/lib/queryClient";
import { brl, data as fmtData, documento } from "@/lib/format";
import { rotuloForma } from "@/lib/venda";
import { Button } from "@/components/ui/button";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { SituacaoBadge } from "@/components/SituacaoBadge";

type Venda = Views<"vw_venda_balcao">;

export default function Vendas() {
  const { entidadeId } = useEntidade();
  const { somenteLeitura } = useAuth();
  const [cancelando, setCancelando] = useState<Venda | null>(null);
  const [motivo, setMotivo] = useState("");

  const { de, ate, frase } = usePeriodo();
  const vendas = useQuery({
    queryKey: ["vendas", entidadeId, de, ate],
    enabled: !!entidadeId,
    queryFn: () => fetchAll<Venda>((f, t) => {
      let q = supabase.from("vw_venda_balcao").select("*").eq("entidade_id", entidadeId);
      if (de && ate) q = q.gte("data", de).lte("data", ate);
      return q.order("data", { ascending: false }).order("id").range(f, t);
    }),
  });
  const validas = (vendas.data ?? []).filter((v) => v.situacao !== "cancelada");
  const totalVendas = validas.reduce((s, v) => s + (v.total ?? 0), 0);

  // Cancelar é mudança de situação com motivo; o trigger cancela o título e tira
  // a baixa automática. Se houver conciliação ou baixa manual, a recusa dele vai
  // crua para o toast.
  const cancelar = useMutation({
    mutationFn: async () => {
      const { error } = await supabase.from("venda_balcao")
        .update({ situacao: "cancelada", cancelada_motivo: motivo.trim() })
        .eq("id", cancelando!.id!);
      if (error) throw error;
    },
    onSuccess: () => {
      toast.success(`Venda nº ${cancelando?.numero} cancelada.`);
      setCancelando(null);
      setMotivo("");
      invalidarFinanceiro();
    },
    onError: (e: Error) => toast.error(e.message),
  });

  return (
    <div className="space-y-4">
      <div className="flex items-center justify-between">
        <h1 className="titulo-pagina">Vendas</h1>
        {!somenteLeitura && (
          <div className="flex gap-2">
            <Button variant="outline" asChild><Link to="/vendas/importar">Importar NF-e</Link></Button>
            <Button asChild><Link to="/vendas/nova">Nova venda</Link></Button>
          </div>
        )}
      </div>
      <p className="text-sm text-muted-foreground">
        Venda da loja ao cliente — peça, item ou serviço. Cada venda confirmada vira um título a receber: à vista já nasce quitado, a prazo fica em aberto até o vencimento.
      </p>
      <div className="flex flex-wrap items-start justify-between gap-3">
        <FiltroPeriodo />
        {vendas.isSuccess && (
          <div className="text-sm tabular-nums text-muted-foreground" aria-live="polite">
            <b className="text-foreground">{validas.length}</b> {validas.length === 1 ? "venda" : "vendas"} · <b className="text-foreground">{brl(totalVendas)}</b>
          </div>
        )}
      </div>
      <div className="rounded-md border bg-background">
        <Table>
          <TableHeader>
            <TableRow>
              <TableHead>Nº</TableHead>
              <TableHead>Data</TableHead>
              <TableHead>Cliente</TableHead>
              <TableHead>Itens</TableHead>
              <TableHead className="text-right">Total</TableHead>
              <TableHead>Recebimento</TableHead>
              <TableHead>Título</TableHead>
              <TableHead>Situação</TableHead>
              <TableHead />
            </TableRow>
          </TableHeader>
          <TableBody>
            {vendas.isLoading && <TableRow><TableCell colSpan={9} className="text-center text-muted-foreground">Carregando…</TableCell></TableRow>}
            {!vendas.isLoading && (vendas.data ?? []).length === 0 && (
              <TableRow><TableCell colSpan={9} className="text-center text-muted-foreground">Nenhuma venda desta empresa {frase}.</TableCell></TableRow>
            )}
            {(vendas.data ?? []).map((v) => (
              <TableRow key={v.id}>
                <TableCell className="font-mono text-xs">{v.numero}</TableCell>
                <TableCell>{fmtData(v.data)}</TableCell>
                <TableCell>
                  {v.cliente_nome
                    ? <><div>{v.cliente_nome}</div><div className="text-xs text-muted-foreground">{documento(v.cliente_documento)}</div></>
                    : <span className="text-muted-foreground">Consumidor final</span>}
                </TableCell>
                <TableCell className="max-w-xs truncate text-xs" title={v.resumo_itens ?? ""}>{v.resumo_itens ?? "—"}</TableCell>
                <TableCell className="text-right font-medium">
                  {brl(v.total)}
                  {(v.desconto ?? 0) > 0 && <div className="text-xs font-normal text-muted-foreground">desc. {brl(v.desconto)}</div>}
                </TableCell>
                <TableCell className="text-xs">
                  <div>{rotuloForma(v.forma_recebimento)}</div>
                  <div className="text-muted-foreground">{v.a_prazo ? `a prazo · vence ${fmtData(v.vencimento)}` : "à vista"}</div>
                </TableCell>
                <TableCell>{v.titulo_situacao ? <SituacaoBadge situacao={v.titulo_situacao} /> : <span className="text-muted-foreground">—</span>}</TableCell>
                <TableCell><SituacaoBadge situacao={v.situacao} /></TableCell>
                <TableCell className="text-right">
                  {!somenteLeitura && v.situacao !== "cancelada" && (
                    <Button variant="ghost" size="sm" onClick={() => { setCancelando(v); setMotivo(""); }}>Cancelar</Button>
                  )}
                </TableCell>
              </TableRow>
            ))}
          </TableBody>
        </Table>
      </div>

      <Dialog open={!!cancelando} onOpenChange={(o) => !o && setCancelando(null)}>
        <DialogContent className="max-w-lg">
          <DialogHeader>
            <DialogTitle>Cancelar venda nº {cancelando?.numero}</DialogTitle>
            <DialogDescription>
              O título a receber é cancelado junto e, se a venda foi à vista, o recebimento sai da conta. A venda fica no histórico como cancelada.
            </DialogDescription>
          </DialogHeader>
          <div className="space-y-1">
            <Label>Motivo</Label>
            <Textarea value={motivo} onChange={(e) => setMotivo(e.target.value)} placeholder="Por que a venda está sendo cancelada" />
          </div>
          <DialogFooter>
            <Button variant="outline" onClick={() => setCancelando(null)}>Voltar</Button>
            <Button variant="destructive" disabled={!motivo.trim() || cancelar.isPending} onClick={() => cancelar.mutate()}>Cancelar venda</Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
}
