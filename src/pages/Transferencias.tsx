import { useMemo, useState } from "react";
import { Link } from "react-router-dom";
import { useMutation, useQuery } from "@tanstack/react-query";
import { toast } from "sonner";
import { ArrowRight } from "lucide-react";
import { supabase, type Tables, type Views } from "@/integrations/supabase/client";
import { fetchAll } from "@/lib/fetchAll";
import { useEntidade } from "@/hooks/useEntidade";
import { invalidarFinanceiro, queryClient } from "@/lib/queryClient";
import { brl, data as fmtData, hoje } from "@/lib/format";
import { cn } from "@/lib/utils";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { Select, SelectContent, SelectGroup, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";

type Transf = Views<"vw_transferencia">;
type Entidade = Tables<"entidade">;

function atualizar() {
  invalidarFinanceiro();
  queryClient.invalidateQueries({ queryKey: ["transferencias"] });
}

export default function Transferencias() {
  const { entidadeId, entidades } = useEntidade();
  const [nova, setNova] = useState(false);
  const [cancelar, setCancelar] = useState<Transf | null>(null);

  const lista = useQuery({
    queryKey: ["transferencias", entidadeId],
    enabled: !!entidadeId,
    queryFn: () =>
      fetchAll<Transf>((f, t) =>
        supabase.from("vw_transferencia").select("*")
          .or(`origem_entidade_id.eq.${entidadeId},destino_entidade_id.eq.${entidadeId}`)
          .order("data", { ascending: false }).order("id").range(f, t)),
  });
  const linhas = lista.data ?? [];

  const ponta = (entNome: string | null, entId: string | null, conta: string | null, banco: string | null) => (
    <div>
      <div className={cn(entId === entidadeId ? "" : "font-medium")}>{conta}{banco ? ` · ${banco}` : ""}</div>
      {entId !== entidadeId && <div className="text-xs text-muted-foreground">{entNome}</div>}
    </div>
  );

  return (
    <div className="space-y-4">
      <div className="flex items-center justify-between">
        <div>
          <h1 className="titulo-pagina">Transferências</h1>
          <p className="text-sm text-muted-foreground">
            Entre contas da mesma empresa, entre empresas, e aporte ou retirada do sócio. Não entram no DRE.{" "}
            <Link to="/lancamentos" className="underline">Voltar para Pagar / Receber</Link>
          </p>
        </div>
        <Button onClick={() => setNova(true)} disabled={!entidadeId}>Nova transferência</Button>
      </div>

      <div className="rounded-md border bg-background">
        <Table>
          <TableHeader>
            <TableRow>
              <TableHead>Data</TableHead>
              <TableHead>De</TableHead>
              <TableHead />
              <TableHead>Para</TableHead>
              <TableHead>Descrição</TableHead>
              <TableHead className="text-right">Valor</TableHead>
              <TableHead>Situação</TableHead>
              <TableHead />
            </TableRow>
          </TableHeader>
          <TableBody>
            {lista.isLoading && <TableRow><TableCell colSpan={8} className="text-center text-muted-foreground">Carregando…</TableCell></TableRow>}
            {!lista.isLoading && linhas.length === 0 && (
              <TableRow><TableCell colSpan={8} className="text-center text-muted-foreground">Nenhuma transferência envolvendo esta empresa.</TableCell></TableRow>
            )}
            {linhas.map((t) => {
              const sai = t.origem_entidade_id === entidadeId;
              const entra = t.destino_entidade_id === entidadeId;
              return (
                <TableRow key={t.id} className={cn(t.cancelada && "text-muted-foreground line-through decoration-muted-foreground/50")}>
                  <TableCell>{fmtData(t.data)}</TableCell>
                  <TableCell>{ponta(t.origem_entidade_nome, t.origem_entidade_id, t.origem_conta_nome, t.origem_banco)}</TableCell>
                  <TableCell><ArrowRight className="size-4 text-muted-foreground" /></TableCell>
                  <TableCell>{ponta(t.destino_entidade_nome, t.destino_entidade_id, t.destino_conta_nome, t.destino_banco)}</TableCell>
                  <TableCell>
                    <div>{t.descricao}</div>
                    {t.cancelada && <div className="text-xs no-underline">cancelada: {t.cancelada_motivo}</div>}
                  </TableCell>
                  {/* Sinal pela ótica da empresa selecionada; entre contas dela mesma, é neutro. */}
                  <TableCell className={cn("text-right font-medium tabular-nums", !t.cancelada && sai && !entra && "text-rose-700", !t.cancelada && entra && !sai && "text-emerald-700")}>
                    {sai && !entra ? "− " : entra && !sai ? "+ " : ""}{brl(t.valor)}
                  </TableCell>
                  <TableCell>
                    {t.cancelada ? <Badge variant="outline">cancelada</Badge>
                      : t.conciliada ? <Badge variant="secondary">conciliada</Badge>
                      : <Badge variant="outline">lançada</Badge>}
                  </TableCell>
                  <TableCell className="text-right">
                    {!t.cancelada && !t.conciliada && (
                      <Button size="sm" variant="ghost" className="text-destructive" onClick={() => setCancelar(t)}>Cancelar</Button>
                    )}
                  </TableCell>
                </TableRow>
              );
            })}
          </TableBody>
        </Table>
      </div>

      {nova && <NovaTransferencia entidadeId={entidadeId} entidades={entidades} onClose={() => setNova(false)} />}
      {cancelar && <CancelarTransferencia t={cancelar} onClose={() => setCancelar(null)} />}
    </div>
  );
}

// ------------------------------------------------------------------ nova

/** O mesmo critério da 9027, só para mostrar antes de gravar. Quem decide é o banco. */
function classificar(origem?: Entidade, destino?: Entidade) {
  if (!origem || !destino) return null;
  if (origem.id === destino.id) return { titulo: "Entre contas da mesma empresa", saida: "3.4 Transferência — saída", entrada: "3.3 Transferência — entrada" };
  if (origem.tipo === "pf" && destino.tipo === "pj") return { titulo: "Aporte do sócio", saida: "3.4 Transferência — saída", entrada: "3.1 Aporte do sócio" };
  if (origem.tipo === "pj" && destino.tipo === "pf") return { titulo: "Retirada do sócio", saida: "3.2 Retirada do sócio", entrada: "3.3 Transferência — entrada" };
  return { titulo: "Entre empresas", saida: "3.4 Transferência — saída", entrada: "3.3 Transferência — entrada" };
}

function NovaTransferencia({ entidadeId, entidades, onClose }: { entidadeId: string; entidades: Entidade[]; onClose: () => void }) {
  const [origem, setOrigem] = useState("");
  const [destino, setDestino] = useState("");
  const [data, setData] = useState(hoje());
  const [valor, setValor] = useState("");
  const [descricao, setDescricao] = useState("");

  // Destino pode ser conta de qualquer empresa; origem, só da selecionada.
  const contas = useQuery({
    queryKey: ["contas_todas"],
    queryFn: async () => {
      const { data, error } = await supabase.from("conta").select("*").eq("ativa", true).order("created_at");
      if (error) throw error;
      return data;
    },
  });
  const saldos = useQuery({
    queryKey: ["saldo_conta", "transferencia", entidadeId],
    enabled: !!entidadeId,
    queryFn: async () => {
      const { data, error } = await supabase.from("vw_saldo_conta").select("conta_id, saldo_sistema").eq("entidade_id", entidadeId);
      if (error) throw error;
      return new Map(data.map((s) => [s.conta_id, s.saldo_sistema]));
    },
  });

  const todas = contas.data ?? [];
  const daEmpresa = todas.filter((c) => c.entidade_id === entidadeId);
  const origemConta = todas.find((c) => c.id === origem);
  const destinoConta = todas.find((c) => c.id === destino);
  const entPorId = useMemo(() => new Map(entidades.map((e) => [e.id, e])), [entidades]);
  const tipo = classificar(entPorId.get(origemConta?.entidade_id ?? ""), entPorId.get(destinoConta?.entidade_id ?? ""));
  const saldoOrigem = origem ? saldos.data?.get(origem) : undefined;
  const valorNum = Number(valor) || 0;

  const valido = !!origem && !!destino && origem !== destino && !!data && valorNum > 0;

  const salvar = useMutation({
    mutationFn: async () => {
      const { error } = await supabase.rpc("fn_transferir", {
        p_conta_origem: origem, p_conta_destino: destino, p_data: data, p_valor: valorNum,
        p_descricao: descricao.trim() || undefined,
      });
      if (error) throw error;
    },
    onSuccess: () => {
      toast.success("Transferência lançada: saída e entrada já baixadas nas duas contas.");
      atualizar();
      onClose();
    },
    onError: (e: Error) => toast.error(e.message),
  });

  const grupos = entidades.map((e) => ({ e, contas: todas.filter((c) => c.entidade_id === e.id && c.id !== origem) })).filter((g) => g.contas.length);

  return (
    <Dialog open onOpenChange={(o) => !o && onClose()}>
      <DialogContent className="max-w-xl">
        <DialogHeader>
          <DialogTitle>Nova transferência</DialogTitle>
          <DialogDescription>Gera a saída na conta de origem e a entrada na de destino, as duas já baixadas.</DialogDescription>
        </DialogHeader>

        {!contas.isLoading && daEmpresa.length === 0 ? (
          <p className="text-sm text-amber-700">Esta empresa não tem conta bancária ativa. Cadastre em Cadastros › Contas bancárias.</p>
        ) : (
          <div className="grid grid-cols-2 gap-3">
            <div className="col-span-2 space-y-1">
              <Label>De (conta desta empresa)</Label>
              <Select value={origem} onValueChange={(v) => { setOrigem(v); if (v === destino) setDestino(""); }}>
                <SelectTrigger><SelectValue placeholder="Conta de origem" /></SelectTrigger>
                <SelectContent>
                  {daEmpresa.map((c) => <SelectItem key={c.id} value={c.id}>{c.nome}{c.banco ? ` · ${c.banco}` : ""}</SelectItem>)}
                </SelectContent>
              </Select>
              {saldoOrigem != null && (
                <p className={cn("text-xs", valorNum > saldoOrigem ? "text-amber-700" : "text-muted-foreground")}>
                  Saldo no sistema: {brl(saldoOrigem)}{valorNum > saldoOrigem ? " — a transferência deixa a conta negativa." : ""}
                </p>
              )}
            </div>
            <div className="col-span-2 space-y-1">
              <Label>Para</Label>
              <Select value={destino} onValueChange={setDestino}>
                <SelectTrigger><SelectValue placeholder="Conta de destino (qualquer empresa)" /></SelectTrigger>
                <SelectContent>
                  {grupos.map((g) => (
                    <SelectGroup key={g.e.id}>
                      <div className="px-2 py-1.5 text-xs font-semibold text-muted-foreground">{g.e.nome}{g.e.tipo === "pf" ? " (PF)" : ""}</div>
                      {g.contas.map((c) => <SelectItem key={c.id} value={c.id}>{c.nome}{c.banco ? ` · ${c.banco}` : ""}</SelectItem>)}
                    </SelectGroup>
                  ))}
                </SelectContent>
              </Select>
            </div>
            <div className="space-y-1"><Label>Data</Label><Input type="date" value={data} onChange={(e) => setData(e.target.value)} /></div>
            <div className="space-y-1"><Label>Valor</Label><Input type="number" step="0.01" min="0.01" value={valor} onChange={(e) => setValor(e.target.value)} /></div>
            <div className="col-span-2 space-y-1">
              <Label>Descrição</Label>
              <Input value={descricao} onChange={(e) => setDescricao(e.target.value)} placeholder={tipo?.titulo ?? "Opcional"} />
            </div>
            {tipo && (
              <div className="col-span-2 rounded-md border bg-muted/40 p-3 text-sm">
                <div className="font-medium">{tipo.titulo}</div>
                <div className="text-xs text-muted-foreground">Saída: {tipo.saida} · Entrada: {tipo.entrada} — fora do DRE.</div>
              </div>
            )}
          </div>
        )}

        <DialogFooter>
          <Button variant="outline" onClick={onClose}>Fechar</Button>
          <Button disabled={!valido || salvar.isPending} onClick={() => salvar.mutate()}>Transferir {valorNum > 0 ? brl(valorNum) : ""}</Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

// -------------------------------------------------------------- cancelar

function CancelarTransferencia({ t, onClose }: { t: Transf; onClose: () => void }) {
  const [motivo, setMotivo] = useState("");

  const salvar = useMutation({
    mutationFn: async () => {
      const { error } = await supabase.rpc("fn_cancelar_transferencia", { p_transferencia: t.id!, p_motivo: motivo.trim() });
      if (error) throw error;
    },
    onSuccess: () => {
      toast.success("Transferência cancelada. Os saldos das duas contas voltaram.");
      atualizar();
      onClose();
    },
    onError: (e: Error) => toast.error(e.message),
  });

  return (
    <Dialog open onOpenChange={(o) => !o && onClose()}>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>Cancelar transferência de {brl(t.valor)}</DialogTitle>
          <DialogDescription>
            {t.origem_conta_nome} ({t.origem_entidade_nome}) → {t.destino_conta_nome} ({t.destino_entidade_nome}), em {fmtData(t.data)}.
            Os dois lançamentos ficam cancelados, com o motivo, e os saldos voltam. Só supervisão pode cancelar.
          </DialogDescription>
        </DialogHeader>
        <div className="space-y-1">
          <Label>Motivo</Label>
          <Textarea value={motivo} onChange={(e) => setMotivo(e.target.value)} placeholder="Ex.: conta de destino errada" />
        </div>
        <DialogFooter>
          <Button variant="outline" onClick={onClose}>Voltar</Button>
          <Button variant="destructive" disabled={!motivo.trim() || salvar.isPending} onClick={() => salvar.mutate()}>Cancelar transferência</Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
