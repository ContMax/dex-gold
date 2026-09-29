import { useMemo, useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { toast } from "sonner";
import { Check, Loader2, Search } from "lucide-react";
import { supabase, type Views } from "@/integrations/supabase/client";
import { fetchAll } from "@/lib/fetchAll";
import { mensagemErro } from "@/lib/erros";
import { brl, data as fmtData } from "@/lib/format";
import { cn } from "@/lib/utils";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";

// "Baixar pelo extrato" (9034). O banco propõe o que cada linha pendente é
// (fn_sugestoes_extrato); a operadora confere e aceita. Nada é gravado sem clique.
//   · baixa   — a baixa já existe (a compra nasce paga): só concilia.
//   · titulos — títulos em aberto que somam a linha (a refinaria paga várias notas
//               numa TED): baixa cada um na data e conta do extrato e concilia.

type Extrato = Views<"vw_extrato_pendente">;
type Baixa = Views<"vw_baixa_pendente">;
type Sugestao = { extrato_item_id: string; tipo: string | null; confianca: string | null; ids: string[] | null; descricao: string | null; candidatos: number };
type Filtro = "certa" | "provavel" | "nada";
type Titulo = { id: string; descricao: string; vencimento: string; saldo: number; situacao: string };

const ABERTO = ["aberto", "parcial", "vencido", "parcial_vencido"];

async function aceitar(extratoId: string, tipo: string, ids: string[]) {
  const { error } = tipo === "titulos"
    ? await supabase.rpc("fn_baixar_pelo_extrato", { p_extrato: extratoId, p_lancamentos: ids })
    : await supabase.rpc("fn_conciliar_extrato", { p_extrato: extratoId, p_baixas: ids });
  if (error) throw new Error(mensagemErro(error));
}

// `extrato` já vem cortado pelo período da tela; `totalPendentes` (a conta inteira) é o
// que decide quando refazer as sugestões — trocar o período só filtra o que se vê.
export function SugestoesExtrato({ contaId, entidadeId, extrato, totalPendentes, baixas, onMudou, onIgnorar }: {
  contaId: string;
  entidadeId: string;
  extrato: Extrato[];
  totalPendentes: number;
  baixas: Baixa[];
  onMudou: () => void;
  onIgnorar: (e: Extrato) => void;
}) {
  const [filtro, setFiltro] = useState<Filtro>("certa");
  const [ocupado, setOcupado] = useState<string | null>(null);
  const [lote, setLote] = useState<{ feitas: number; total: number } | null>(null);
  const [confirmarLote, setConfirmarLote] = useState(false);
  const [escolher, setEscolher] = useState<Extrato | null>(null);

  const sugestoes = useQuery({
    queryKey: ["conciliacao", "sugestoes", contaId, totalPendentes, baixas.length],
    enabled: !!contaId,
    queryFn: async () => {
      const { data, error } = await supabase.rpc("fn_sugestoes_extrato", { p_conta: contaId });
      if (error) throw error;
      return data as Sugestao[];
    },
  });

  const porLinha = useMemo(() => new Map(extrato.map((e) => [e.extrato_item_id!, e])), [extrato]);
  const linhas = (sugestoes.data ?? [])
    .map((s) => ({ s, e: porLinha.get(s.extrato_item_id) }))
    .filter((x): x is { s: Sugestao; e: Extrato } => !!x.e)
    .sort((a, b) => (a.e.data ?? "").localeCompare(b.e.data ?? ""));
  const grupo = (f: Filtro) => linhas.filter(({ s }) => (f === "nada" ? !s.tipo : s.confianca === f));
  const certas = grupo("certa");
  const soma = (xs: { e: Extrato }[]) => xs.reduce((t, x) => t + Math.abs(x.e.valor ?? 0), 0);
  const visiveis = grupo(filtro);

  async function handleAceitar(s: Sugestao) {
    setOcupado(s.extrato_item_id);
    try {
      await aceitar(s.extrato_item_id, s.tipo!, s.ids!);
      toast.success(s.tipo === "titulos" ? "Títulos baixados e conciliados." : "Conciliado com a baixa.");
      onMudou();
    } catch (e) {
      toast.error((e as Error).message);
    } finally {
      setOcupado(null);
    }
  }

  // Em série: cada aceite muda o que está em aberto para o seguinte.
  async function handleAceitarCertas() {
    setConfirmarLote(false);
    const alvo = certas.map((x) => x.s);
    const erros: string[] = [];
    setLote({ feitas: 0, total: alvo.length });
    for (const [i, s] of alvo.entries()) {
      try {
        await aceitar(s.extrato_item_id, s.tipo!, s.ids!);
      } catch (e) {
        erros.push((e as Error).message);
      }
      setLote({ feitas: i + 1, total: alvo.length });
    }
    setLote(null);
    onMudou();
    if (erros.length) toast.warning(`${alvo.length - erros.length} de ${alvo.length} aceitas. ${erros.length} com erro: ${erros[0]}`);
    else toast.success(`${alvo.length} linha(s) conciliada(s).`);
  }

  const abas: { f: Filtro; rotulo: string }[] = [
    { f: "certa", rotulo: "Certas" },
    { f: "provavel", rotulo: "Prováveis" },
    { f: "nada", rotulo: "Sem correspondência" },
  ];

  return (
    <section aria-labelledby="sugestoes-titulo" className="rounded-md border bg-background">
      <div className="flex flex-wrap items-center gap-3 border-b px-4 py-3">
        <div className="mr-auto">
          <h2 id="sugestoes-titulo" className="font-semibold">Sugestões do extrato</h2>
          <p className="text-xs text-muted-foreground">
            O sistema propõe; você confere e aceita. Aceitar baixa os títulos na data do extrato, ou casa com a baixa que já existe.
          </p>
        </div>
        <Button disabled={!certas.length || !!lote || !!ocupado} onClick={() => setConfirmarLote(true)}>
          {lote ? <><Loader2 className="size-4 animate-spin" aria-hidden /> Aceitando {lote.feitas} de {lote.total}…</> : `Aceitar ${certas.length} certa(s)`}
        </Button>
      </div>

      <div role="tablist" aria-label="Filtrar sugestões" className="flex flex-wrap gap-1 border-b px-3 py-2">
        {abas.map(({ f, rotulo }) => {
          const n = grupo(f).length;
          return (
            <button key={f} role="tab" aria-selected={filtro === f} onClick={() => setFiltro(f)}
              className={cn("rounded-md px-3 py-1.5 text-sm transition-colors",
                filtro === f ? "bg-primary text-primary-foreground" : "text-muted-foreground hover:bg-muted hover:text-foreground")}>
              {rotulo} <span className="tabular-nums opacity-80">{n}</span>
            </button>
          );
        })}
        <span className="ml-auto self-center text-xs tabular-nums text-muted-foreground">{brl(soma(visiveis))}</span>
      </div>

      <div className="max-h-[50vh] overflow-auto">
        {sugestoes.isLoading && <p className="flex items-center gap-2 px-4 py-6 text-sm text-muted-foreground"><Loader2 className="size-4 animate-spin" aria-hidden /> Procurando correspondências…</p>}
        {sugestoes.isError && <p className="px-4 py-6 text-sm text-destructive">{(sugestoes.error as Error).message}</p>}
        {sugestoes.isSuccess && visiveis.length === 0 && (
          <p className="px-4 py-6 text-sm text-muted-foreground">
            {filtro === "certa" ? "Nenhuma sugestão certa agora." : filtro === "provavel" ? "Nenhuma sugestão provável." : "Toda linha pendente tem alguma sugestão."}
          </p>
        )}
        <ul className="divide-y">
          {visiveis.map(({ s, e }) => (
            <li key={s.extrato_item_id} className="grid gap-2 px-4 py-3 text-sm md:grid-cols-[5.5rem_minmax(0,1fr)_8rem_minmax(0,1.4fr)_auto] md:items-center md:gap-4">
              <span className="tabular-nums text-muted-foreground">{fmtData(e.data)}</span>
              <span className="truncate" title={`${e.descricao ?? ""} ${e.memo ?? ""}`}>{e.descricao} <span className="text-muted-foreground">{e.memo}</span></span>
              <span className={cn("font-medium tabular-nums md:text-right", (e.valor ?? 0) < 0 ? "text-rose-700" : "text-emerald-700")}>{brl(e.valor)}</span>
              <span className="min-w-0">
                {s.tipo ? (
                  <span className="flex items-start gap-2">
                    <Badge variant="outline" className={cn("shrink-0 font-medium",
                      s.confianca === "certa" ? "border-emerald-200 bg-emerald-100 text-emerald-800" : "border-amber-200 bg-amber-100 text-amber-800")}>
                      {s.confianca === "certa" ? "Certa" : "Provável"}
                    </Badge>
                    <span className="line-clamp-2">{s.tipo === "titulos" ? "Baixar " : "Casar com "}{s.descricao}
                      {s.candidatos > 1 && <span className="text-muted-foreground"> · {s.candidatos} alternativas</span>}
                    </span>
                  </span>
                ) : (
                  <span className="text-muted-foreground">Nenhum título ou baixa com esse valor. Transferência, aporte ou tarifa? Lance e volte, ou ignore.</span>
                )}
              </span>
              <span className="flex flex-wrap gap-2 md:justify-end">
                {s.tipo && (
                  <Button size="sm" disabled={!!ocupado || !!lote} onClick={() => handleAceitar(s)}>
                    {ocupado === s.extrato_item_id ? <Loader2 className="size-4 animate-spin" aria-hidden /> : <Check className="size-4" aria-hidden />} Aceitar
                  </Button>
                )}
                <Button size="sm" variant="outline" disabled={!!lote} onClick={() => setEscolher(e)}>Escolher</Button>
                {!s.tipo && <Button size="sm" variant="ghost" onClick={() => onIgnorar(e)}>Ignorar</Button>}
              </span>
            </li>
          ))}
        </ul>
      </div>

      <Dialog open={confirmarLote} onOpenChange={setConfirmarLote}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Aceitar {certas.length} sugestão(ões) certa(s)?</DialogTitle>
            <DialogDescription>
              {certas.filter((x) => x.s.tipo === "titulos").length} entrada(s) baixam títulos em aberto na data do extrato;{" "}
              {certas.filter((x) => x.s.tipo === "baixa").length} linha(s) casam com baixas já lançadas. Total de {brl(soma(certas))}.
            </DialogDescription>
          </DialogHeader>
          <p className="text-sm text-muted-foreground">Dá para desfazer depois, linha a linha, apagando a conciliação e a baixa em Pagar / Receber.</p>
          <DialogFooter>
            <Button variant="outline" onClick={() => setConfirmarLote(false)}>Voltar</Button>
            <Button onClick={handleAceitarCertas}>Aceitar todas</Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {escolher && (
        <EscolherDialog linha={escolher} entidadeId={entidadeId} baixas={baixas} onFechar={() => setEscolher(null)}
          onFeito={() => { setEscolher(null); onMudou(); }} />
      )}
    </section>
  );
}

function EscolherDialog({ linha, entidadeId, baixas, onFechar, onFeito }: {
  linha: Extrato; entidadeId: string; baixas: Baixa[]; onFechar: () => void; onFeito: () => void;
}) {
  const alvo = Math.abs(linha.valor ?? 0);
  const natureza = linha.natureza_esperada!;
  const [modo, setModo] = useState<"titulos" | "baixa">("titulos");
  const [marcados, setMarcados] = useState<Set<string>>(new Set());
  const [busca, setBusca] = useState("");
  const [gravando, setGravando] = useState(false);

  const titulos = useQuery({
    queryKey: ["conciliacao", "titulos-abertos", entidadeId, natureza],
    queryFn: async (): Promise<Titulo[]> => {
      const linhas = await fetchAll((f, t) =>
        supabase.from("vw_lancamento").select("id, descricao, vencimento, saldo, situacao")
          .eq("entidade_id", entidadeId).eq("natureza", natureza).in("situacao", ABERTO).gt("saldo", 0)
          .order("vencimento").order("id").range(f, t));
      return linhas.map((l) => ({ id: l.id!, descricao: l.descricao ?? "Título", vencimento: l.vencimento!, saldo: l.saldo ?? 0, situacao: l.situacao ?? "" }));
    },
  });

  // Candidatos cabem na linha e ficam por perto da data; a busca refina pelo texto.
  const perto = (d: string | null) => (d && linha.data ? Math.abs(new Date(d).getTime() - new Date(linha.data).getTime()) / 864e5 : 9e9);
  const termo = busca.trim().toLowerCase();
  const itens = (modo === "titulos"
    ? (titulos.data ?? []).map((t) => ({ id: t.id, texto: t.descricao, data: t.vencimento, valor: t.saldo, rotuloData: "venc." }))
    : baixas.filter((b) => b.natureza === natureza).map((b) => ({ id: b.baixa_id!, texto: b.descricao ?? "Baixa", data: b.data!, valor: b.valor ?? 0, rotuloData: "baixa" })))
    .filter((x) => x.valor <= alvo + 0.005 && (!termo || x.texto.toLowerCase().includes(termo)))
    .sort((a, b) => perto(a.data) - perto(b.data))
    .slice(0, 200);

  const soma = [...marcados].reduce((t, id) => t + (itens.find((x) => x.id === id)?.valor ?? 0), 0);
  const fecha = Math.abs(soma - alvo) <= 0.005;
  const alternar = (id: string) => setMarcados((m) => { const n = new Set(m); if (n.has(id)) n.delete(id); else n.add(id); return n; });

  async function handleGravar() {
    setGravando(true);
    try {
      await aceitar(linha.extrato_item_id!, modo, [...marcados]);
      toast.success(modo === "titulos" ? "Títulos baixados e conciliados." : "Conciliado.");
      onFeito();
    } catch (e) {
      toast.error((e as Error).message);
    } finally {
      setGravando(false);
    }
  }

  return (
    <Dialog open onOpenChange={(o) => !o && onFechar()}>
      <DialogContent className="max-w-2xl">
        <DialogHeader>
          <DialogTitle>Escolher para a linha de {brl(linha.valor)}</DialogTitle>
          <DialogDescription>{fmtData(linha.data)} · {linha.descricao} {linha.memo}</DialogDescription>
        </DialogHeader>

        <div className="flex flex-wrap items-center gap-2">
          <div role="tablist" className="flex gap-1 rounded-md bg-muted p-1">
            {(["titulos", "baixa"] as const).map((m) => (
              <button key={m} role="tab" aria-selected={modo === m} onClick={() => { setModo(m); setMarcados(new Set()); }}
                className={cn("rounded px-3 py-1 text-sm", modo === m ? "bg-background shadow-sm" : "text-muted-foreground")}>
                {m === "titulos" ? "Títulos em aberto" : "Baixas já lançadas"}
              </button>
            ))}
          </div>
          <div className="relative ml-auto">
            <Search className="pointer-events-none absolute left-2 top-2.5 size-4 text-muted-foreground" aria-hidden />
            <Input className="h-9 w-56 pl-8" placeholder="Buscar pelo nome ou NF" value={busca} onChange={(e) => setBusca(e.target.value)} />
          </div>
        </div>

        <div className="max-h-80 overflow-auto rounded-md border">
          {modo === "titulos" && titulos.isLoading && <p className="p-4 text-sm text-muted-foreground">Carregando títulos…</p>}
          {itens.length === 0 && !(modo === "titulos" && titulos.isLoading) && (
            <p className="p-4 text-sm text-muted-foreground">Nada em aberto que caiba nesse valor.</p>
          )}
          <ul className="divide-y">
            {itens.map((x) => (
              <li key={x.id}>
                <label className="flex cursor-pointer items-center gap-3 px-3 py-2 text-sm hover:bg-muted">
                  <input type="checkbox" checked={marcados.has(x.id)} onChange={() => alternar(x.id)} />
                  <span className="min-w-0 flex-1 truncate">{x.texto}</span>
                  <span className="whitespace-nowrap text-xs tabular-nums text-muted-foreground">{x.rotuloData} {fmtData(x.data)}</span>
                  <span className="w-28 text-right tabular-nums">{brl(x.valor)}</span>
                </label>
              </li>
            ))}
          </ul>
        </div>

        <div className="flex items-center justify-between rounded-md bg-muted px-3 py-2 text-sm tabular-nums" aria-live="polite">
          <span>Selecionado: <b>{brl(soma)}</b> de {brl(alvo)}</span>
          <span className={cn(fecha ? "text-emerald-700" : "text-muted-foreground")}>
            {fecha ? "Fecha com a linha" : soma > alvo ? `Passou ${brl(soma - alvo)}` : `Faltam ${brl(alvo - soma)}`}
          </span>
        </div>

        <DialogFooter>
          <Button variant="outline" onClick={onFechar}>Cancelar</Button>
          <Button disabled={!fecha || gravando} onClick={handleGravar}>
            {gravando && <Loader2 className="size-4 animate-spin" aria-hidden />}
            {modo === "titulos" ? "Baixar e conciliar" : "Conciliar"}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
