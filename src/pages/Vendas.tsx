import { useState } from "react";
import { Link } from "react-router-dom";
import { useMutation, useQuery } from "@tanstack/react-query";
import { ChevronDown } from "lucide-react";
import { toast } from "sonner";
import { supabase, type Views } from "@/integrations/supabase/client";
import { fetchAll } from "@/lib/fetchAll";
import { useEntidade } from "@/hooks/useEntidade";
import { useAuth } from "@/hooks/useAuth";
import { usePeriodo } from "@/hooks/usePeriodo";
import { FiltroPeriodo } from "@/components/FiltroPeriodo";
import { invalidarFinanceiro } from "@/lib/queryClient";
import { brl, data as fmtData, documento, num } from "@/lib/format";
import { rotuloForma } from "@/lib/venda";
import { Button } from "@/components/ui/button";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { SituacaoBadge } from "@/components/SituacaoBadge";
import { PesoVendaDialog } from "@/client/PesoVendaDialog";
import { StatusTituloDialog } from "@/client/StatusTituloDialog";

type Venda = Views<"vw_venda_balcao">;

// As três situações da venda (9016), como em Compras. Nota cancelada no Bling
// cancela a venda aqui sozinha (9055): aparece em "Canceladas".
const SITUACOES = { todas: "Todas", confirmada: "Confirmadas", rascunho: "Rascunhos", cancelada: "Canceladas" } as const;
type FiltroSituacao = keyof typeof SITUACOES;
const VAZIO: Record<FiltroSituacao, string> = { todas: "", confirmada: " confirmada", rascunho: " em rascunho", cancelada: " cancelada" };

function PesoDaVenda({ v }: { v: Venda }) {
  if (v.peso_g == null) return <span className="text-muted-foreground">—</span>;
  return (
    <>
      <span>{num(v.peso_g, 1)} g</span>
      {(v.itens_sem_peso ?? 0) > 0 && <span className="block text-xs text-muted-foreground">{v.itens_sem_peso} sem peso</span>}
    </>
  );
}

export default function Vendas() {
  const { entidadeId } = useEntidade();
  const { somenteLeitura } = useAuth();
  const [cancelando, setCancelando] = useState<Venda | null>(null);
  const [pesando, setPesando] = useState<Venda | null>(null);
  const [status, setStatus] = useState<Venda | null>(null);
  const [motivo, setMotivo] = useState("");
  const [situacao, setSituacao] = useState<FiltroSituacao>("todas");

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
  const linhas = (vendas.data ?? []).filter((v) => situacao === "todas" || v.situacao === situacao);
  // Totais sem as canceladas, a não ser que o filtro peça justamente as canceladas.
  const validas = linhas.filter((v) => situacao === "cancelada" || v.situacao !== "cancelada");
  const totalVendas = validas.reduce((s, v) => s + (v.total ?? 0), 0);
  const totalPeso = validas.reduce((s, v) => s + (v.peso_g ?? 0), 0);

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
      <div className="flex flex-wrap items-center justify-between gap-3">
        <h1 className="titulo-pagina">Vendas</h1>
        {!somenteLeitura && (
          <div className="flex w-full gap-2 sm:w-auto">
            <Button variant="outline" asChild className="flex-1 sm:flex-none"><Link to="/vendas/importar">Importar NF-e</Link></Button>
            <Button asChild className="flex-1 sm:flex-none"><Link to="/vendas/nova">Nova venda</Link></Button>
          </div>
        )}
      </div>
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="flex w-full flex-wrap items-start gap-3 sm:w-auto">
          <FiltroPeriodo />
          <Select value={situacao} onValueChange={(v) => setSituacao(v as FiltroSituacao)}>
            <SelectTrigger className="w-full sm:w-40" aria-label="Situação"><SelectValue /></SelectTrigger>
            <SelectContent>
              {(Object.keys(SITUACOES) as FiltroSituacao[]).map((k) => <SelectItem key={k} value={k}>{SITUACOES[k]}</SelectItem>)}
            </SelectContent>
          </Select>
        </div>
        {vendas.isSuccess && (
          <div className="text-sm tabular-nums text-muted-foreground" aria-live="polite">
            <b className="text-foreground">{validas.length}</b> {validas.length === 1 ? "venda" : "vendas"} · <b className="text-foreground">{brl(totalVendas)}</b>
            {totalPeso > 0 && <> · {num(totalPeso, 1)} g</>}
          </div>
        )}
      </div>
      <div className="rounded-md border bg-background">
        {/* Celular: cada venda é uma linha de movimento, com os itens por extenso. */}
        <ul className="divide-y md:hidden">
          {vendas.isLoading && <li className="p-4 text-center text-sm text-muted-foreground">Carregando…</li>}
          {!vendas.isLoading && linhas.length === 0 && (
            <li className="p-4 text-center text-sm text-muted-foreground">Nenhuma venda{VAZIO[situacao]} desta empresa {frase}.</li>
          )}
          {linhas.map((v) => {
            const ativa = !somenteLeitura && v.situacao !== "cancelada";
            return (
              <li key={v.id} className="px-3 py-3 text-sm">
                <div className="flex items-start justify-between gap-3">
                  <div className="min-w-0">
                    <p className="break-words font-medium leading-snug">{v.cliente_nome ?? "Consumidor final"}</p>
                    <p className="mt-0.5 text-xs tabular-nums text-muted-foreground">
                      {fmtData(v.data)} · nº {v.numero}
                      {v.cliente_documento && <> · <span className="whitespace-nowrap">{documento(v.cliente_documento)}</span></>}
                    </p>
                  </div>
                  <div className="shrink-0 text-right">
                    <p className="text-base font-semibold tabular-nums leading-snug">{brl(v.total)}</p>
                    {(v.desconto ?? 0) > 0 && <p className="text-xs tabular-nums text-muted-foreground">desc. {brl(v.desconto)}</p>}
                  </div>
                </div>
                {v.resumo_itens && <p className="mt-1.5 break-words text-xs">{v.resumo_itens}</p>}
                <dl className="mt-2.5 grid grid-cols-[auto_1fr] items-center gap-x-3 gap-y-2 text-xs">
                  <dt className="text-muted-foreground">Peso</dt>
                  <dd className="tabular-nums">
                    {ativa ? (
                      <button type="button" className="alvo-toque inline-flex items-center gap-1 rounded-md border px-2 py-1 text-left focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                        aria-label={`Alterar peso da venda nº ${v.numero}`} onClick={() => setPesando(v)}>
                        <span><PesoDaVenda v={v} /></span>
                        <ChevronDown className="size-3.5 shrink-0 text-muted-foreground" aria-hidden />
                      </button>
                    ) : <PesoDaVenda v={v} />}
                    {v.teores && <span className="ml-2 text-muted-foreground">{v.teores}</span>}
                  </dd>
                  <dt className="text-muted-foreground">Recebimento</dt>
                  <dd>{rotuloForma(v.forma_recebimento)} · {v.a_prazo ? `a prazo, vence ${fmtData(v.vencimento)}` : "à vista"}</dd>
                  {v.titulo_situacao && <>
                    <dt className="text-muted-foreground">Status</dt>
                    <dd>
                      {ativa && v.lancamento_id && v.titulo_situacao !== "cancelado" ? (
                        <button type="button" className="alvo-toque inline-flex items-center gap-1 rounded-full focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                          aria-label={`Alterar status da venda nº ${v.numero}`} onClick={() => setStatus(v)}>
                          <SituacaoBadge situacao={v.titulo_situacao} />
                          <ChevronDown className="size-3.5 shrink-0 text-muted-foreground" aria-hidden />
                        </button>
                      ) : <SituacaoBadge situacao={v.titulo_situacao} />}
                    </dd>
                  </>}
                </dl>
                {(v.situacao !== "confirmada" || ativa) && (
                  <div className="mt-2 flex min-h-9 items-center justify-between gap-2">
                    {v.situacao !== "confirmada" ? <SituacaoBadge situacao={v.situacao} /> : <span />}
                    {ativa && <Button variant="ghost" size="sm" className="-mr-2 text-muted-foreground" onClick={() => { setCancelando(v); setMotivo(""); }}>Cancelar venda</Button>}
                  </div>
                )}
              </li>
            );
          })}
        </ul>
        <div className="hidden md:block">
        <Table>
          <TableHeader>
            <TableRow>
              <TableHead>Nº</TableHead>
              <TableHead>Data</TableHead>
              <TableHead>Cliente</TableHead>
              <TableHead>Itens</TableHead>
              <TableHead className="text-right">Peso</TableHead>
              <TableHead>Teor</TableHead>
              <TableHead className="text-right">Total</TableHead>
              <TableHead>Recebimento</TableHead>
              <TableHead>Status</TableHead>
              <TableHead>Situação</TableHead>
              <TableHead />
            </TableRow>
          </TableHeader>
          <TableBody>
            {vendas.isLoading && <TableRow><TableCell colSpan={11} className="text-center text-muted-foreground">Carregando…</TableCell></TableRow>}
            {!vendas.isLoading && linhas.length === 0 && (
              <TableRow><TableCell colSpan={11} className="text-center text-muted-foreground">Nenhuma venda{VAZIO[situacao]} desta empresa {frase}.</TableCell></TableRow>
            )}
            {linhas.map((v) => (
              <TableRow key={v.id}>
                <TableCell className="font-mono text-xs">{v.numero}</TableCell>
                <TableCell>{fmtData(v.data)}</TableCell>
                <TableCell>
                  {v.cliente_nome
                    ? <><div>{v.cliente_nome}</div><div className="text-xs text-muted-foreground">{documento(v.cliente_documento)}</div></>
                    : <span className="text-muted-foreground">Consumidor final</span>}
                </TableCell>
                <TableCell className="max-w-xs truncate text-xs" title={v.resumo_itens ?? ""}>{v.resumo_itens ?? "—"}</TableCell>
                {/* Peso da NF-e ou do cadastro do produto no Bling (9056); parcial quando algum item não tem. */}
                <TableCell className="whitespace-nowrap text-right tabular-nums">
                  {!somenteLeitura && v.situacao !== "cancelada" ? (
                    <Button variant="ghost" size="sm" className="-mr-3 h-auto flex-col items-end gap-0 py-1 font-normal tabular-nums"
                      title="Alterar peso" aria-label={`Alterar peso da venda nº ${v.numero}`} onClick={() => setPesando(v)}>
                      <PesoDaVenda v={v} />
                    </Button>
                  ) : <PesoDaVenda v={v} />}
                </TableCell>
                <TableCell className="text-xs">{v.teores ?? <span className="text-muted-foreground">—</span>}</TableCell>
                <TableCell className="text-right font-medium">
                  {brl(v.total)}
                  {(v.desconto ?? 0) > 0 && <div className="text-xs font-normal text-muted-foreground">desc. {brl(v.desconto)}</div>}
                </TableCell>
                <TableCell className="text-xs">
                  <div>{rotuloForma(v.forma_recebimento)}</div>
                  <div className="text-muted-foreground">{v.a_prazo ? `a prazo · vence ${fmtData(v.vencimento)}` : "à vista"}</div>
                </TableCell>
                {/* Status do título: sai das baixas. Admin/operador clica para marcar como recebido ou estornar. */}
                <TableCell>
                  {!v.titulo_situacao ? <span className="text-muted-foreground">—</span>
                    : !somenteLeitura && v.lancamento_id && v.titulo_situacao !== "cancelado" ? (
                      <button type="button" className="rounded-md focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                        title="Alterar status" aria-label={`Alterar status da venda nº ${v.numero}`} onClick={() => setStatus(v)}>
                        <SituacaoBadge situacao={v.titulo_situacao} />
                      </button>
                    ) : <SituacaoBadge situacao={v.titulo_situacao} />}
                </TableCell>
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
      </div>

      {status && (
        <StatusTituloDialog
          venda={{
            id: status.id!, numero: status.numero, entidade_id: status.entidade_id!, lancamento_id: status.lancamento_id!,
            titulo_situacao: status.titulo_situacao!, titulo_saldo: status.titulo_saldo, total: status.total,
          }}
          onClose={() => setStatus(null)}
        />
      )}
      {pesando && <PesoVendaDialog venda={{ id: pesando.id!, numero: pesando.numero }} onClose={() => setPesando(null)} />}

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
