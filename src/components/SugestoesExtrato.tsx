import { useMemo, useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { toast } from "sonner";
import { ArrowDownLeft, ArrowUpRight, Check, Loader2, Search } from "lucide-react";
import { lerExtrato } from "@/client/extratoTexto";
import { supabase, type Views } from "@/integrations/supabase/client";
import { fetchAll } from "@/lib/fetchAll";
import { mensagemErro } from "@/lib/erros";
import { brl, data as fmtData } from "@/lib/format";
import { cn } from "@/lib/utils";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { useCategorias } from "@/hooks/useCadastros";
import { categoriasDoEscopo } from "@/client/pf/dados";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";

// "Baixar pelo extrato" (9034). O banco propõe o que cada linha pendente é
// (fn_sugestoes_extrato); a operadora confere e aceita. Nada é gravado sem clique.
//   · baixa   — a baixa já existe (a compra nasce paga): só concilia.
//   · titulos — títulos em aberto que somam a linha (a refinaria paga várias notas
//               numa TED): baixa cada um na data e conta do extrato e concilia.

type Extrato = Views<"vw_extrato_pendente">;
type Baixa = Views<"vw_baixa_pendente">;
type Sugestao = { extrato_item_id: string; tipo: string | null; confianca: string | null; ids: string[] | null; descricao: string | null; candidatos: number };
type Titulo = { id: string; descricao: string; vencimento: string; saldo: number; situacao: string };

const ABERTO = ["aberto", "parcial", "vencido", "parcial_vencido"];

async function aceitar(extratoId: string, tipo: string, ids: string[]) {
  const { error } = tipo === "titulos"
    ? await supabase.rpc("fn_baixar_pelo_extrato", { p_extrato: extratoId, p_lancamentos: ids })
    : await supabase.rpc("fn_conciliar_extrato", { p_extrato: extratoId, p_baixas: ids });
  if (error) throw new Error(mensagemErro(error));
}

// Lista única da Conciliação (13/11/2026): cada linha do extrato com o que ela é
// no sistema. Com par: Confirmar. Sem par: Lançar (vira lançamento já pago e
// conciliado, fn_lancar_pelo_extrato), Escolher à mão ou Ignorar.
export function SugestoesExtrato({ contaId, entidadeId, extrato, totalPendentes, baixas, onMudou, onIgnorar }: {
  contaId: string;
  entidadeId: string;
  extrato: Extrato[];
  totalPendentes: number;
  baixas: Baixa[];
  onMudou: () => void;
  onIgnorar: (e: Extrato) => void;
}) {
  const [busca, setBusca] = useState("");
  const [qtd, setQtd] = useState(LOTE);
  const [ocupado, setOcupado] = useState<string | null>(null);
  const [lote, setLote] = useState<{ feitas: number; total: number } | null>(null);
  const [confirmarLote, setConfirmarLote] = useState(false);
  const [escolher, setEscolher] = useState<Extrato | null>(null);
  const [lancar, setLancar] = useState<Extrato | null>(null);

  const sugestoes = useQuery({
    queryKey: ["conciliacao", "sugestoes", contaId, totalPendentes, baixas.length],
    enabled: !!contaId,
    queryFn: async () => {
      const { data, error } = await supabase.rpc("fn_sugestoes_extrato", { p_conta: contaId });
      if (error) throw error;
      return data as Sugestao[];
    },
  });

  const porLinha = useMemo(() => new Map((sugestoes.data ?? []).map((s) => [s.extrato_item_id, s])), [sugestoes.data]);
  const linhas = extrato
    .map((e) => ({ e, s: porLinha.get(e.extrato_item_id!) }))
    .sort((a, b) => (a.e.data ?? "").localeCompare(b.e.data ?? ""));
  const certas = linhas.filter((x): x is { e: Extrato; s: Sugestao } => !!x.s?.tipo && x.s.confianca === "certa");
  const filtradas = linhas.filter(({ e, s }) => casaBusca(busca, [e.descricao, e.memo, s?.descricao], e.valor));
  const soma = (xs: { e: Extrato }[]) => xs.reduce((t, x) => t + Math.abs(x.e.valor ?? 0), 0);

  async function handleAceitar(s: Sugestao) {
    setOcupado(s.extrato_item_id);
    try {
      await aceitar(s.extrato_item_id, s.tipo!, s.ids!);
      toast.success("Confirmado.");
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
    if (erros.length) toast.warning(`${alvo.length - erros.length} de ${alvo.length} confirmadas. ${erros.length} com erro: ${erros[0]}`);
    else toast.success(`${alvo.length} linha(s) confirmada(s).`);
  }

  return (
    <section aria-labelledby="extrato-titulo" className="rounded-md border bg-background">
      <div className="flex flex-wrap items-center gap-3 border-b px-4 py-3">
        <div className="mr-auto">
          <h2 id="extrato-titulo" className="font-semibold">
            Linhas do extrato para conferir <span className="ml-1 rounded-full bg-muted px-2 text-xs font-normal tabular-nums">{linhas.length}</span>
          </h2>
          <p className="text-xs text-muted-foreground">
            Cada movimento do banco precisa ter o seu registro no sistema. Onde o sistema achou, confirme; onde não achou, lance ou ignore.
          </p>
        </div>
        <div className="relative">
          <Search className="pointer-events-none absolute left-2 top-2.5 size-4 text-muted-foreground" aria-hidden />
          <Input className="h-9 w-48 pl-8" placeholder="Buscar texto ou valor" aria-label="Buscar no extrato" value={busca} onChange={(e) => { setBusca(e.target.value); setQtd(LOTE); }} />
        </div>
        <Button disabled={!certas.length || !!lote || !!ocupado} onClick={() => setConfirmarLote(true)}>
          {lote ? <><Loader2 className="size-4 animate-spin" aria-hidden /> Confirmando {lote.feitas} de {lote.total}…</> : `Confirmar ${certas.length} certa(s)`}
        </Button>
      </div>

      {sugestoes.isLoading && <p className="flex items-center gap-2 px-4 py-6 text-sm text-muted-foreground"><Loader2 className="size-4 animate-spin" aria-hidden /> Procurando no sistema…</p>}
      {sugestoes.isError && <p className="px-4 py-6 text-sm text-destructive">{(sugestoes.error as Error).message}</p>}
      {sugestoes.isSuccess && filtradas.length === 0 && (
        <p className="px-4 py-6 text-center text-sm text-muted-foreground">{busca.trim() ? "Nada encontrado." : "Nenhuma linha do extrato para conferir."}</p>
      )}

      <ul className="divide-y">
        {sugestoes.isSuccess && filtradas.slice(0, qtd).map(({ e, s }) => {
          const leitura = lerExtrato(e.memo, e.descricao, e.valor);
          const entrada = leitura.entrada;
          const original = [e.descricao, e.memo].filter(Boolean).join(" · ");
          return (
            <li key={e.extrato_item_id} className="grid grid-cols-1 gap-2 px-4 py-3 text-sm md:grid-cols-[5.5rem_minmax(0,1fr)_8rem] md:items-start md:gap-x-4">
              <span className="tabular-nums text-muted-foreground">{fmtData(e.data)}</span>
              <div className="min-w-0">
                {/* O que aconteceu, em português; o texto do banco fica pequeno embaixo. */}
                <div className="flex flex-wrap items-center gap-2">
                  <span className={cn("inline-flex items-center gap-1 rounded px-1.5 py-0.5 text-xs font-medium",
                    entrada ? "bg-emerald-50 text-emerald-800 dark:bg-emerald-950 dark:text-emerald-300" : "bg-rose-50 text-rose-800 dark:bg-rose-950 dark:text-rose-300")}>
                    {entrada ? <ArrowDownLeft className="size-3.5" aria-hidden /> : <ArrowUpRight className="size-3.5" aria-hidden />}
                    {entrada ? "Entrada" : "Saída"}
                  </span>
                  <span className="font-medium">{leitura.texto}</span>
                </div>
                <div className="truncate text-xs text-muted-foreground" title={original}>
                  No extrato: {original || "—"}{leitura.nota ? ` · ${leitura.nota}` : ""}
                </div>
                <div className="mt-1 flex flex-wrap items-center gap-2">
                  {s?.tipo ? (
                    <>
                      <span className="min-w-0 flex-1 text-muted-foreground">
                        <span aria-hidden>→ </span>
                        {s.tipo === "baixa"
                          ? `O sistema já tem ${entrada ? "um recebimento" : "um pagamento"} com este valor e data: `
                          : `Em aberto no sistema (confirmar dá baixa nesta data): `}
                        <span className="text-foreground">{s.descricao}</span>
                        {s.confianca !== "certa" && <Badge variant="outline" className="ml-2 border-amber-200 bg-amber-100 text-amber-800">não é certeza</Badge>}
                        {s.candidatos > 1 && <span> · há {s.candidatos} lançamentos com esse valor, veja em "Outro"</span>}
                      </span>
                      <span className="flex gap-1">
                        <Button size="sm" disabled={!!ocupado || !!lote} onClick={() => handleAceitar(s)}>
                          {ocupado === s.extrato_item_id ? <Loader2 className="size-4 animate-spin" aria-hidden /> : <Check className="size-4" aria-hidden />} Confirmar
                        </Button>
                        <Button size="sm" variant="ghost" disabled={!!lote} onClick={() => setEscolher(e)}>Outro</Button>
                      </span>
                    </>
                  ) : (
                    <>
                      <span className="flex-1 text-muted-foreground">→ Nada no sistema com este valor. Lance (vira {entrada ? "um recebimento" : "um pagamento"} já conferido), escolha à mão ou ignore.</span>
                      <span className="flex gap-1">
                        <Button size="sm" variant="outline" disabled={!!lote} onClick={() => setLancar(e)}>Lançar</Button>
                        <Button size="sm" variant="ghost" disabled={!!lote} onClick={() => setEscolher(e)}>Escolher</Button>
                        <Button size="sm" variant="ghost" onClick={() => onIgnorar(e)}>Ignorar</Button>
                      </span>
                    </>
                  )}
                </div>
              </div>
              <span className={cn("font-medium tabular-nums md:text-right", entrada ? "text-emerald-700" : "text-rose-700")}>{brl(e.valor)}</span>
            </li>
          );
        })}
      </ul>
      {sugestoes.isSuccess && filtradas.length > qtd && (
        <button type="button" className="w-full border-t px-3 py-2 text-sm text-muted-foreground hover:bg-accent" onClick={() => setQtd((v) => v + LOTE)}>
          Mostrar mais ({filtradas.length - qtd} restantes)
        </button>
      )}

      <Dialog open={confirmarLote} onOpenChange={setConfirmarLote}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Confirmar {certas.length} linha(s)?</DialogTitle>
            <DialogDescription>
              {certas.filter((x) => x.s.tipo === "titulos").length} dão baixa em títulos em aberto na data do extrato;{" "}
              {certas.filter((x) => x.s.tipo === "baixa").length} já estavam lançadas e só são ligadas ao banco. Total de {brl(soma(certas))}.
            </DialogDescription>
          </DialogHeader>
          <DialogFooter>
            <Button variant="outline" onClick={() => setConfirmarLote(false)}>Voltar</Button>
            <Button onClick={handleAceitarCertas}>Confirmar todas</Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {escolher && (
        <EscolherDialog linha={escolher} entidadeId={entidadeId} baixas={baixas} onFechar={() => setEscolher(null)}
          onFeito={() => { setEscolher(null); onMudou(); }} />
      )}
      {lancar && <LancarDialog linha={lancar} onFechar={() => setLancar(null)} onFeito={() => { setLancar(null); onMudou(); }} />}
    </section>
  );
}

const LOTE = 30;
// Compra de ouro nasce em Compras, nunca de uma linha do banco.
const COMPRA = ["2.1", "2.6"];

const semAcento = (v: string | null | undefined) => (v ?? "").normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase();

/** Busca por texto ou por valor ("1200", "1.200,50"). */
function casaBusca(busca: string, textos: (string | null | undefined)[], valor: number | null | undefined) {
  const t = semAcento(busca.trim());
  if (!t) return true;
  if (textos.some((x) => semAcento(x).includes(t))) return true;
  const n = Number(t.replace(/\./g, "").replace(",", "."));
  return Number.isFinite(n) && n !== 0 && Math.abs(Math.abs(valor ?? 0) - n) < 0.005;
}

/** Linha do banco sem registro (tarifa, imposto, despesa paga direto): vira lançamento já pago e conciliado. */
function LancarDialog({ linha, onFechar, onFeito }: { linha: Extrato; onFechar: () => void; onFeito: () => void }) {
  const natureza = (linha.valor ?? 0) > 0 ? "receber" : "pagar";
  const categorias = useCategorias();
  const opcoes = categoriasDoEscopo(categorias.data, false).filter((c) => c.natureza === natureza && c.codigo.includes(".") && !COMPRA.includes(c.codigo));
  const [categoria, setCategoria] = useState("");
  const [gravando, setGravando] = useState(false);

  async function handleGravar() {
    setGravando(true);
    try {
      const { error } = await supabase.rpc("fn_lancar_pelo_extrato", { p_itens: [{ extrato_item_id: linha.extrato_item_id, categoria_id: categoria }] });
      if (error) throw new Error(mensagemErro(error));
      toast.success("Lançado e conferido.");
      onFeito();
    } catch (e) {
      toast.error((e as Error).message);
    } finally {
      setGravando(false);
    }
  }

  return (
    <Dialog open onOpenChange={(o) => !o && onFechar()}>
      <DialogContent className="sm:max-w-md">
        <DialogHeader>
          <DialogTitle>Lançar {natureza === "pagar" ? "saída" : "entrada"} de {brl(linha.valor)}</DialogTitle>
          <DialogDescription>{fmtData(linha.data)} · {linha.descricao} {linha.memo}</DialogDescription>
        </DialogHeader>
        <p className="text-sm text-muted-foreground">
          Vira um lançamento {natureza === "pagar" ? "pago" : "recebido"} nesta data, já ligado a esta linha do banco.
        </p>
        <Select value={categoria} onValueChange={setCategoria}>
          <SelectTrigger aria-label="Categoria"><SelectValue placeholder="Categoria" /></SelectTrigger>
          <SelectContent>{opcoes.map((c) => <SelectItem key={c.id} value={c.id}>{c.nome}</SelectItem>)}</SelectContent>
        </Select>
        <DialogFooter>
          <Button variant="outline" onClick={onFechar}>Cancelar</Button>
          <Button disabled={!categoria || gravando} onClick={handleGravar}>
            {gravando && <Loader2 className="size-4 animate-spin" aria-hidden />} Lançar
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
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
