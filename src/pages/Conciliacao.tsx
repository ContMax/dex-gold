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
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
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

  // Busca por coluna (descrição ou valor) e lista curta: 30 por vez, "mostrar mais".
  const [buscaExt, setBuscaExt] = useState("");
  const [buscaBx, setBuscaBx] = useState("");
  const extratoFiltrado = extratoVisivel.filter((e) => casa(buscaExt, [e.descricao, e.memo], e.valor));
  const baixasFiltradas = baixasVisiveis.filter((b) => casa(buscaBx, [b.descricao], b.valor));
  const ext = extratoTodo.find((e) => e.extrato_item_id === extSel);
  const bx = (baixas.data ?? []).find((b) => b.baixa_id === bxSel);
  const valorBx = bx ? (bx.natureza === "pagar" ? -1 : 1) * (bx.valor ?? 0) : null;
  const bate = ext && valorBx !== null && Math.abs((ext.valor ?? 0) - valorBx) < 0.005;

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-end gap-3">
        <div className="mr-auto">
          <h1 className="titulo-pagina">Conciliação bancária</h1>
          <p className="text-sm text-muted-foreground">Confere o extrato do banco com as baixas lançadas no sistema.</p>
        </div>
        <Select value={contaId} onValueChange={(v) => { setContaSel(v); setExtSel(null); setBxSel(null); }}>
          <SelectTrigger className="w-full sm:w-72" aria-label="Conta"><SelectValue placeholder="Conta" /></SelectTrigger>
          <SelectContent>{(contas.data ?? []).map((c) => <SelectItem key={c.id} value={c.id}>{c.nome} · {c.banco}</SelectItem>)}</SelectContent>
        </Select>
      </div>

      {/* Posição da conta hoje: uma linha só, a diferença em destaque. */}
      <div className="flex flex-wrap items-baseline gap-x-6 gap-y-1 rounded-md border bg-background px-4 py-3 text-sm">
        <span className="text-muted-foreground">Sistema <b className="text-base text-foreground tabular-nums">{brl(s?.saldo_sistema)}</b></span>
        <span className="text-muted-foreground">Banco <b className="text-base text-foreground tabular-nums">{brl(s?.saldo_extrato)}</b></span>
        <span className={cn("rounded px-2 py-0.5", (s?.diferenca ?? 0) !== 0 ? "bg-amber-50 text-amber-800 dark:bg-amber-950 dark:text-amber-300" : "text-emerald-700 dark:text-emerald-400")}>
          Diferença <b className="text-base tabular-nums">{brl(s?.diferenca)}</b>
        </span>
        <span className="ml-auto text-xs text-muted-foreground">
          {num(s?.linhas_nao_conciliadas, 0)} linha(s) a conciliar · último extrato {fmtData(s?.ultimo_extrato)} · posição de hoje
        </span>
      </div>

      <div className="grid gap-3 md:grid-cols-2">
        <Passo n={1} titulo="Trazer o extrato" texto="Baixe o OFX no banco e importe aqui. Reimportar o mesmo arquivo não duplica.">
          <input ref={fileRef} type="file" accept=".ofx,.OFX" className="hidden" onChange={(e) => { const f = e.target.files?.[0]; if (f) importar.mutate(f); e.target.value = ""; }} />
          <Button variant="outline" disabled={!contaId || importar.isPending} onClick={() => fileRef.current?.click()}>
            {importar.isPending ? "Importando…" : "Importar OFX"}
          </Button>
        </Passo>
        <Passo n={2} titulo="Conciliar o que bate sozinho" texto="Mesmo valor e data até 3 dias de diferença: o sistema liga extrato e baixa.">
          <Button disabled={!contaId || automatico.isPending} onClick={() => automatico.mutate()}>
            {automatico.isPending ? "Conciliando…" : "Conciliar automático"}
          </Button>
        </Passo>
      </div>

      {contaId && extratoVisivel.length > 0 && (
        <SugestoesExtrato contaId={contaId} entidadeId={entidadeId} extrato={extratoVisivel} totalPendentes={extratoTodo.length} baixas={baixas.data ?? []}
          onMudou={limpar} onIgnorar={setIgnorar} />
      )}

      <div className="space-y-3 rounded-md border bg-background p-3">
        <div className="flex flex-wrap items-start gap-3">
          <div className="mr-auto">
            <h2 className="text-sm font-semibold"><span className="mr-1.5 inline-flex size-5 items-center justify-center rounded-full bg-muted text-xs">3</span>Resolver o que sobrou</h2>
            <p className="text-xs text-muted-foreground">Clique numa linha do extrato e na baixa correspondente; o botão libera quando os valores batem.</p>
          </div>
          <FiltroPeriodo />
        </div>
        {fora.length > 0 && (
          <div role="status" className="flex flex-wrap items-center gap-x-3 gap-y-1 rounded-md border border-amber-200 bg-amber-50 px-3 py-2 text-sm text-amber-900 dark:border-amber-900 dark:bg-amber-950 dark:text-amber-200">
            <span>
              <b className="tabular-nums">{fora.length}</b> {fora.length === 1 ? "linha pendente fica" : "linhas pendentes ficam"} fora do período
              {" "}({fmtData(foraDatas[0])} a {fmtData(foraDatas[foraDatas.length - 1])}).
            </span>
            <Button size="sm" variant="outline" className="h-7" onClick={() => setPeriodo({
              tipo: "intervalo",
              de: de && de < foraDatas[0] ? de : foraDatas[0],
              ate: ate && ate > foraDatas[foraDatas.length - 1] ? ate : foraDatas[foraDatas.length - 1],
            })}>Incluir essas datas</Button>
          </div>
        )}

        <div className={cn("flex flex-wrap items-center gap-3 rounded-md border px-3 py-2 text-sm", ext && bx && (bate ? "border-emerald-300 bg-emerald-50 dark:border-emerald-900 dark:bg-emerald-950" : "border-amber-300 bg-amber-50 dark:border-amber-900 dark:bg-amber-950"))}>
          <span className="tabular-nums">Extrato: <b>{ext ? brl(ext.valor) : "—"}</b></span>
          <span className="tabular-nums">Baixa: <b>{valorBx !== null ? brl(valorBx) : "—"}</b></span>
          {ext && bx && <span className="text-xs">{bate ? "Os valores batem." : "Os valores não batem."}</span>}
          <Button size="sm" className="ml-auto" disabled={!bate || manual.isPending} onClick={() => manual.mutate()}>Conciliar selecionados</Button>
        </div>

        <div className="grid gap-4 md:grid-cols-2">
          <Coluna titulo={`Extrato pendente ${frase}`} qtd={extratoFiltrado.length} busca={buscaExt} onBusca={setBuscaExt}>
            <MostrarMais itens={extratoFiltrado} chave={(e) => e.extrato_item_id!}>
              {(e) => (
                <Linha ativo={extSel === e.extrato_item_id} onClick={() => setExtSel(extSel === e.extrato_item_id ? null : e.extrato_item_id)}>
                  <span className="w-20 shrink-0 tabular-nums text-muted-foreground">{fmtData(e.data)}</span>
                  <span className="min-w-0 flex-1 truncate" title={[e.descricao, e.memo].filter(Boolean).join(" · ")}>{e.descricao} <span className="text-muted-foreground">{e.memo}</span></span>
                  <span className={cn("w-28 shrink-0 text-right font-medium tabular-nums", (e.valor ?? 0) < 0 ? "text-rose-700" : "text-emerald-700")}>{brl(e.valor)}</span>
                  <Button size="sm" variant="ghost" className="h-7 px-2 text-xs" onClick={(ev) => { ev.stopPropagation(); setIgnorar(e); }}>Ignorar</Button>
                </Linha>
              )}
            </MostrarMais>
          </Coluna>
          <Coluna titulo={`Baixas sem extrato ${frase}`} qtd={baixasFiltradas.length} busca={buscaBx} onBusca={setBuscaBx}>
            <MostrarMais itens={baixasFiltradas} chave={(b) => b.baixa_id!}>
              {(b) => (
                <Linha ativo={bxSel === b.baixa_id} onClick={() => setBxSel(bxSel === b.baixa_id ? null : b.baixa_id)}>
                  <span className="w-20 shrink-0 tabular-nums text-muted-foreground">{fmtData(b.data)}</span>
                  <span className="min-w-0 flex-1 truncate" title={b.descricao ?? ""}>{b.descricao}</span>
                  <span className={cn("w-28 shrink-0 text-right font-medium tabular-nums", b.natureza === "pagar" ? "text-rose-700" : "text-emerald-700")}>
                    {b.natureza === "pagar" ? "−" : "+"}{brl(b.valor)}
                  </span>
                </Linha>
              )}
            </MostrarMais>
          </Coluna>
        </div>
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

const semAcento = (v: string | null | undefined) => (v ?? "").normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase();

/** Busca por texto (descrição/memo) ou por valor ("1200", "1.200,50"). */
function casa(busca: string, textos: (string | null | undefined)[], valor: number | null | undefined) {
  const t = semAcento(busca.trim());
  if (!t) return true;
  if (textos.some((x) => semAcento(x).includes(t))) return true;
  const n = Number(t.replace(/\./g, "").replace(",", "."));
  return Number.isFinite(n) && n !== 0 && Math.abs(Math.abs(valor ?? 0) - n) < 0.005;
}

function Passo({ n, titulo, texto, children }: { n: number; titulo: string; texto: string; children: React.ReactNode }) {
  return (
    <div className="flex items-center gap-3 rounded-md border bg-background p-3">
      <span className="inline-flex size-6 shrink-0 items-center justify-center rounded-full bg-muted text-xs font-semibold">{n}</span>
      <div className="min-w-0 flex-1">
        <div className="text-sm font-semibold">{titulo}</div>
        <div className="text-xs text-muted-foreground">{texto}</div>
      </div>
      {children}
    </div>
  );
}

function Coluna({ titulo, qtd, busca, onBusca, children }: {
  titulo: string; qtd: number; busca: string; onBusca: (v: string) => void; children: React.ReactNode;
}) {
  return (
    <div className="min-w-0 rounded-md border">
      <div className="flex items-center gap-2 border-b px-3 py-2">
        <span className="text-sm font-medium">{titulo}</span>
        <span className="rounded-full bg-muted px-2 text-xs tabular-nums">{qtd}</span>
        <Input value={busca} onChange={(e) => onBusca(e.target.value)} placeholder="Buscar texto ou valor" aria-label={`Buscar em ${titulo}`} className="ml-auto h-8 w-40" />
      </div>
      <div className="max-h-[60vh] overflow-auto">{children}</div>
    </div>
  );
}

const LOTE = 30;

function MostrarMais<T>({ itens, chave, children }: { itens: T[]; chave: (x: T) => string; children: (x: T) => React.ReactNode }) {
  const [n, setN] = useState(LOTE);
  if (!itens.length) return <p className="px-3 py-6 text-center text-sm text-muted-foreground">Nada pendente aqui.</p>;
  return (
    <>
      {itens.slice(0, n).map((x) => <div key={chave(x)}>{children(x)}</div>)}
      {itens.length > n && (
        <button type="button" className="w-full px-3 py-2 text-sm text-muted-foreground hover:bg-accent" onClick={() => setN((v) => v + LOTE)}>
          Mostrar mais ({itens.length - n} restantes)
        </button>
      )}
    </>
  );
}

function Linha({ ativo, onClick, children }: { ativo: boolean; onClick: () => void; children: React.ReactNode }) {
  return (
    <div
      role="button"
      tabIndex={0}
      aria-pressed={ativo}
      onClick={onClick}
      onKeyDown={(e) => { if (e.key === "Enter" || e.key === " ") { e.preventDefault(); onClick(); } }}
      className={cn("flex cursor-pointer items-center gap-2 border-b px-3 py-2 text-sm hover:bg-accent", ativo && "bg-primary/10 ring-1 ring-inset ring-primary")}
    >
      {children}
    </div>
  );
}
