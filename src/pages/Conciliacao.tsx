import { useRef, useState } from "react";
import { useMutation, useQuery } from "@tanstack/react-query";
import { toast } from "sonner";
import { supabase, type Views } from "@/integrations/supabase/client";
import { fetchAll } from "@/lib/fetchAll";
import { contaConfere, lerOfx, type OfxDescartada } from "@/lib/ofx";
import { useEntidade } from "@/hooks/useEntidade";
import { usePeriodo } from "@/hooks/usePeriodo";
import { FiltroPeriodo } from "@/components/FiltroPeriodo";
import { useAuth } from "@/hooks/useAuth";
import { useContas } from "@/hooks/useCadastros";
import { invalidarFinanceiro } from "@/lib/queryClient";
import { brl, data as fmtData, num } from "@/lib/format";
import { cn } from "@/lib/utils";
import { Card, CardContent } from "@/components/ui/card";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Button } from "@/components/ui/button";
import { Textarea } from "@/components/ui/textarea";
import { Dialog, DialogContent, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { SugestoesExtrato } from "@/components/SugestoesExtrato";

const resumoDescartadas = (linhas: OfxDescartada[]) =>
  linhas.slice(0, 5).map((d) => `${d.data ?? "sem data"} ${d.valor ?? "sem valor"}, ${d.motivo}`).join("; ") + (linhas.length > 5 ? "; …" : "");

type Extrato = Views<"vw_extrato_pendente">;
type Baixa = Views<"vw_baixa_pendente">;

export default function Conciliacao() {
  const { entidadeId } = useEntidade();
  const { de, ate, frase, setPeriodo } = usePeriodo();
  const { userId } = useAuth();
  const contas = useContas(entidadeId);
  const [contaSel, setContaSel] = useState("");
  const contaId = contaSel || contas.data?.[0]?.id || "";
  const [extSel, setExtSel] = useState<string | null>(null);
  const [bxSel, setBxSel] = useState<string | null>(null);
  const [ignorar, setIgnorar] = useState<Extrato | null>(null);
  const [motivo, setMotivo] = useState("");
  const fileRef = useRef<HTMLInputElement>(null);

  const saldo = useQuery({
    queryKey: ["saldo_conta", contaId],
    enabled: !!contaId,
    queryFn: async () => {
      const { data, error } = await supabase.from("vw_saldo_conta").select("*").eq("conta_id", contaId).maybeSingle();
      if (error) throw error;
      return data;
    },
  });

  const extrato = useQuery({
    queryKey: ["conciliacao", "extrato", contaId],
    enabled: !!contaId,
    queryFn: () => fetchAll<Extrato>((f, t) => supabase.from("vw_extrato_pendente").select("*").eq("conta_id", contaId).order("data").order("extrato_item_id").range(f, t)),
  });

  const baixas = useQuery({
    queryKey: ["conciliacao", "baixas", contaId],
    enabled: !!contaId,
    queryFn: () => fetchAll<Baixa>((f, t) => supabase.from("vw_baixa_pendente").select("*").eq("conta_id", contaId).order("data").order("baixa_id").range(f, t)),
  });

  const limpar = () => { setExtSel(null); setBxSel(null); invalidarFinanceiro(); };
  const erro = (e: Error) => toast.error(e.message);

  const automatico = useMutation({
    mutationFn: async () => {
      const { data, error } = await supabase.rpc("fn_conciliar_automatico", { p_conta: contaId, p_tolerancia_dias: 3 });
      if (error) throw error;
      return data;
    },
    onSuccess: (n) => { toast.success(`${n} linha(s) conciliada(s) automaticamente.`); limpar(); },
    onError: erro,
  });

  const manual = useMutation({
    mutationFn: async () => {
      const { error } = await supabase.from("conciliacao").insert({ extrato_item_id: extSel!, baixa_id: bxSel!, automatica: false, conciliado_por: userId });
      if (error) throw error;
    },
    onSuccess: () => { toast.success("Conciliado."); limpar(); },
    onError: erro, // conta, valor e sinal são validados pelo trigger; a mensagem dele é a que aparece
  });

  const ignorarLinha = useMutation({
    mutationFn: async () => {
      const { error } = await supabase.from("extrato_item").update({ ignorado: true, ignorado_motivo: motivo }).eq("id", ignorar!.extrato_item_id!);
      if (error) throw error;
    },
    onSuccess: () => { toast.success("Linha ignorada."); setIgnorar(null); setMotivo(""); limpar(); },
    onError: erro,
  });

  const importar = useMutation({
    mutationFn: async (arquivo: File) => {
      const ofx = await lerOfx(arquivo);
      // Arquivo de outra conta não entra: recusa antes de gravar qualquer linha.
      const conta = contas.data?.find((c) => c.id === contaId);
      if (conta && !contaConfere(conta.numero, ofx.conta)) {
        const banco = ofx.conta.banco ? ` (banco ${ofx.conta.banco})` : "";
        throw new Error(`Este arquivo é da conta ${ofx.conta.numero}${banco}; a conta escolhida é ${conta.nome}. Escolha a conta certa no seletor e importe de novo.`);
      }
      if (ofx.transacoes.length === 0) {
        throw new Error(ofx.descartadas.length
          ? `Nenhuma transação legível: ${ofx.descartadas.length} linha(s) ignorada(s) (${resumoDescartadas(ofx.descartadas)}).`
          : "Nenhuma transação encontrada no arquivo.");
      }

      // Mesmo arquivo de novo: reaproveita a importação em vez de duplicar.
      let importacaoId: string;
      const existente = await supabase.from("importacao_extrato").select("id").eq("conta_id", contaId).eq("hash_sha256", ofx.hash).maybeSingle();
      if (existente.error) throw existente.error;
      if (existente.data) {
        importacaoId = existente.data.id;
      } else {
        const { data, error } = await supabase.from("importacao_extrato").insert({
          conta_id: contaId, arquivo_nome: arquivo.name, hash_sha256: ofx.hash,
          periodo_ini: ofx.periodoIni, periodo_fim: ofx.periodoFim, linhas: ofx.transacoes.length, importado_por: userId,
        }).select("id").single();
        if (error) throw error;
        importacaoId = data.id;
      }

      // O índice único (conta_id, fitid) é o que permite reimportar sem duplicar.
      const { data: novas, error } = await supabase
        .from("extrato_item")
        .upsert(
          ofx.transacoes.map((t) => ({ conta_id: contaId, importacao_id: importacaoId, fitid: t.fitid, data: t.data, valor: t.valor, descricao: t.descricao, memo: t.memo })),
          { onConflict: "conta_id,fitid", ignoreDuplicates: true },
        )
        .select("id");
      if (error) throw error;
      const contagem = await supabase.from("importacao_extrato").update({ linhas_novas: novas.length }).eq("id", importacaoId);
      if (contagem.error) throw contagem.error;
      return { total: ofx.transacoes.length, novas: novas.length, descartadas: ofx.descartadas };
    },
    onSuccess: ({ total, novas, descartadas }) => {
      if (descartadas.length) {
        // Não pode passar batido: a linha ignorada não entrou no extrato.
        toast.warning(`${total} linha(s) lida(s), ${novas} nova(s). ${descartadas.length} linha(s) do arquivo ignorada(s): ${resumoDescartadas(descartadas)}.`, { duration: 15000 });
      } else {
        toast.success(`${total} linha(s) no arquivo, ${novas} nova(s).`);
      }
      limpar();
    },
    onError: erro,
  });

  const s = saldo.data;

  // O período corta o que se vê (extrato pela data do banco, baixa pela data dela).
  // O que ficou de fora não some: o aviso abaixo conta e leva até lá.
  const noPeriodo = (d: string | null | undefined) => !!d && (!de || d >= de) && (!ate || d <= ate);
  const extratoTodo = extrato.data ?? [];
  const extratoVisivel = extratoTodo.filter((e) => noPeriodo(e.data));
  const baixasVisiveis = (baixas.data ?? []).filter((b) => noPeriodo(b.data));
  const fora = extratoTodo.filter((e) => !noPeriodo(e.data));
  const foraDatas = fora.map((e) => e.data!).sort();

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center gap-3">
        <h1 className="titulo-pagina">Conciliação bancária</h1>
        <Select value={contaId} onValueChange={(v) => { setContaSel(v); setExtSel(null); setBxSel(null); }}>
          <SelectTrigger className="w-full sm:w-72"><SelectValue placeholder="Conta" /></SelectTrigger>
          <SelectContent>{(contas.data ?? []).map((c) => <SelectItem key={c.id} value={c.id}>{c.nome} · {c.banco}</SelectItem>)}</SelectContent>
        </Select>
        <div className="flex flex-wrap gap-2 sm:ml-auto">
          <input ref={fileRef} type="file" accept=".ofx,.OFX" className="hidden" onChange={(e) => { const f = e.target.files?.[0]; if (f) importar.mutate(f); e.target.value = ""; }} />
          <Button variant="outline" disabled={!contaId || importar.isPending} onClick={() => fileRef.current?.click()}>Importar OFX</Button>
          <Button disabled={!contaId || automatico.isPending} onClick={() => automatico.mutate()}>Conciliar automático</Button>
        </div>
      </div>

      <div className="flex flex-wrap items-start justify-between gap-3">
        <FiltroPeriodo />
        {fora.length > 0 && (
          <div role="status" className="flex flex-wrap items-center gap-x-3 gap-y-1 rounded-md border border-amber-200 bg-amber-50 px-3 py-2 text-sm text-amber-900">
            <span>
              <b className="tabular-nums">{fora.length}</b> {fora.length === 1 ? "linha pendente fica" : "linhas pendentes ficam"} fora do período
              {" "}({fmtData(foraDatas[0])} a {fmtData(foraDatas[foraDatas.length - 1])}).
            </span>
            <Button size="sm" variant="outline" className="h-7 border-amber-300 bg-white" onClick={() => setPeriodo({
              tipo: "intervalo",
              de: de && de < foraDatas[0] ? de : foraDatas[0],
              ate: ate && ate > foraDatas[foraDatas.length - 1] ? ate : foraDatas[foraDatas.length - 1],
            })}>Incluir essas datas</Button>
          </div>
        )}
      </div>

      <Card>
        <CardContent className="grid grid-cols-2 gap-6 p-4 md:grid-cols-5">
          <p className="col-span-2 -mb-3 text-xs text-muted-foreground md:col-span-5">Posição da conta hoje — não muda com o período.</p>
          <div><div className="text-xs text-muted-foreground">Saldo do sistema</div><div className="text-xl font-semibold">{brl(s?.saldo_sistema)}</div></div>
          <div><div className="text-xs text-muted-foreground">Saldo do banco (extrato)</div><div className="text-xl font-semibold">{brl(s?.saldo_extrato)}</div></div>
          <div>
            <div className="text-xs text-muted-foreground">Diferença</div>
            <div className={cn("text-xl font-semibold", (s?.diferenca ?? 0) !== 0 && "text-amber-700")}>{brl(s?.diferenca)}</div>
          </div>
          <div><div className="text-xs text-muted-foreground">Linhas a conciliar</div><div className="text-xl font-semibold">{num(s?.linhas_nao_conciliadas, 0)}</div></div>
          <div><div className="text-xs text-muted-foreground">Último extrato</div><div className="text-xl font-semibold">{fmtData(s?.ultimo_extrato)}</div></div>
        </CardContent>
      </Card>

      {contaId && extratoVisivel.length > 0 && (
        <SugestoesExtrato contaId={contaId} entidadeId={entidadeId} extrato={extratoVisivel} totalPendentes={extratoTodo.length} baixas={baixas.data ?? []}
          onMudou={limpar} onIgnorar={setIgnorar} />
      )}

      <div className="flex flex-wrap items-center gap-3 rounded-md border bg-background p-3 text-sm">
        <span className="text-muted-foreground">Manual: selecione uma linha do extrato e uma baixa.</span>
        <Button size="sm" className="ml-auto" disabled={!extSel || !bxSel || manual.isPending} onClick={() => manual.mutate()}>Conciliar selecionados</Button>
      </div>

      <div className="grid gap-4 md:grid-cols-2">
        <Coluna titulo={`Extrato pendente ${frase} (${extratoVisivel.length})`}>
          {extratoVisivel.map((e) => (
            <Linha key={e.extrato_item_id} ativo={extSel === e.extrato_item_id} onClick={() => setExtSel(extSel === e.extrato_item_id ? null : e.extrato_item_id)}>
              <span className="w-20 text-muted-foreground">{fmtData(e.data)}</span>
              <span className="min-w-0 flex-1 truncate">{e.descricao} <span className="text-muted-foreground">{e.memo}</span></span>
              <span className={cn("w-28 text-right font-medium", (e.valor ?? 0) < 0 ? "text-rose-700" : "text-emerald-700")}>{brl(e.valor)}</span>
              <Button size="sm" variant="ghost" className="h-7 px-2 text-xs" onClick={(ev) => { ev.stopPropagation(); setIgnorar(e); }}>Ignorar</Button>
            </Linha>
          ))}
        </Coluna>
        <Coluna titulo={`Baixas sem extrato ${frase} (${baixasVisiveis.length})`}>
          {baixasVisiveis.map((b) => (
            <Linha key={b.baixa_id} ativo={bxSel === b.baixa_id} onClick={() => setBxSel(bxSel === b.baixa_id ? null : b.baixa_id)}>
              <span className="w-20 text-muted-foreground">{fmtData(b.data)}</span>
              <span className="min-w-0 flex-1 truncate">{b.descricao}</span>
              <span className={cn("w-28 text-right font-medium", b.natureza === "pagar" ? "text-rose-700" : "text-emerald-700")}>
                {b.natureza === "pagar" ? "−" : "+"}{brl(b.valor)}
              </span>
            </Linha>
          ))}
        </Coluna>
      </div>

      <Dialog open={!!ignorar} onOpenChange={(o) => !o && setIgnorar(null)}>
        <DialogContent>
          <DialogHeader><DialogTitle>Ignorar linha do extrato</DialogTitle></DialogHeader>
          <p className="text-sm">{fmtData(ignorar?.data)} · {ignorar?.descricao} · {brl(ignorar?.valor)}</p>
          <Textarea placeholder="Motivo (obrigatório)" value={motivo} onChange={(e) => setMotivo(e.target.value)} />
          <DialogFooter>
            <Button disabled={!motivo.trim() || ignorarLinha.isPending} onClick={() => ignorarLinha.mutate()}>Ignorar</Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
}

function Coluna({ titulo, children }: { titulo: string; children: React.ReactNode }) {
  return (
    <div className="min-w-0 rounded-md border bg-background">
      <div className="border-b px-3 py-2 text-sm font-medium">{titulo}</div>
      <div className="max-h-[60vh] overflow-auto">{children}</div>
    </div>
  );
}

function Linha({ ativo, onClick, children }: { ativo: boolean; onClick: () => void; children: React.ReactNode }) {
  return (
    <div onClick={onClick} className={cn("flex cursor-pointer items-center gap-2 border-b px-3 py-2 text-sm hover:bg-accent", ativo && "bg-primary/10 ring-1 ring-inset ring-primary")}>
      {children}
    </div>
  );
}
