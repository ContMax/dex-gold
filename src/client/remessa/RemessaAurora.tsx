// Remessa à Aurora (9065; fluxo novo em 14/11/2026, 9072).
//
// Organizar: selecionar as compras → validar (nenhuma pode já estar numa
// remessa; o que falta de arquivo é só aviso) → confirmar a remessa
// (fn_registrar_remessa grava, marca as compras como enviadas e recusa compra
// que já está em remessa) → baixar o ZIP e o relatório. O ZIP vem depois de
// registrar: se falhar, a remessa fica e se baixa de novo pelo histórico.
//
// Situação: remessa nova nasce "montada"; "enviada" (com a data) e "parada"
// vieram das levas antigas (9073). A troca de situação pela tela vem depois.

import { useState } from "react";
import { useQuery } from "@tanstack/react-query";
import {
  AlertTriangle, ArrowLeft, Ban, CheckCircle2, ChevronDown, ChevronRight, Download, FileDown, History, Loader2, PackageCheck, PackagePlus,
} from "lucide-react";
import { toast } from "sonner";
import { supabase } from "@/integrations/supabase/client";
import { queryClient } from "@/lib/queryClient";
import { brl, data as fmtData, hoje, num } from "@/lib/format";
import { cn } from "@/lib/utils";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { buscarPendencias, invalidarRemessa } from "./useRemessa";
import { baixarRemessaZip } from "./remessaZip";

const plural = (n: number, um: string, varios: string) => `${n} ${n === 1 ? um : varios}`;

type Remessa = {
  id: string;
  numero: number;
  criada_em: string;
  criada_por: string | null;
  compras: string[];
  incompletas: number;
  situacao: string;
  enviada_em: string | null;
  observacao: string | null;
};
/** bruto = gramas brutas de OURO (vw_compra.peso_ouro_g); fora = prata e outros metais, que não vão à Aurora. */
type Gramas = { bruto: number; puro: number; fora: number };

// Gramas e valor pago de cada compra (vw_compra), em lotes para a URL do .in() não estourar.
async function gramasDasCompras(ids: string[]) {
  const mapa = new Map<string, Gramas & { valor: number; cancelada: boolean }>();
  for (let i = 0; i < ids.length; i += 150) {
    const { data, error } = await supabase
      .from("vw_compra")
      .select("id, peso_ouro_g, peso_outros_g, gramas_finas_declaradas, valor_pago, situacao")
      .in("id", ids.slice(i, i + 150));
    if (error) throw error;
    for (const c of data) {
      mapa.set(c.id!, {
        bruto: c.peso_ouro_g ?? 0,
        fora: c.peso_outros_g ?? 0,
        puro: c.gramas_finas_declaradas ?? 0,
        valor: c.valor_pago ?? 0,
        cancelada: c.situacao === "cancelada",
      });
    }
  }
  return mapa;
}

/** "152,4 g ouro bruto · 98,71 g ouro puro" (sem as canceladas depois). Sem teor informado, o puro é "—", não zero.
 *  Prata e outros metais não vão à Aurora: não somam no bruto e aparecem à parte (16/11/2026). */
const textoGramas = ({ bruto, puro, fora }: Gramas) =>
  `${num(bruto, 1)} g ouro bruto · ${puro > 0 || bruto === 0 ? `${num(puro, 2)} g` : "—"} ouro puro` +
  (fora > 0 ? ` (fora: ${num(fora, 1)} g de prata/outros)` : "");

/** "Montada", "Enviada em 16/07/2026" ou "Parada". */
export const textoSituacao = (r: { situacao: string; enviada_em: string | null }) =>
  r.situacao === "enviada" ? `Enviada${r.enviada_em ? ` em ${fmtData(r.enviada_em)}` : ""}` : r.situacao === "parada" ? "Parada" : "Montada";

function SeloSituacao({ remessa }: { remessa: Pick<Remessa, "situacao" | "enviada_em"> }) {
  const classe =
    remessa.situacao === "enviada"
      ? "border-[#2F5D6A]/40 bg-[#2F5D6A]/10 text-[#2F5D6A] dark:text-[#9cc7d3]"
      : remessa.situacao === "parada"
        ? "border-amber-300 bg-amber-50 text-amber-800 dark:border-amber-800 dark:bg-amber-950/40 dark:text-amber-300"
        : "border-border bg-muted text-muted-foreground";
  return (
    <span className={cn("whitespace-nowrap rounded border px-1.5 py-0.5 text-xs font-medium", classe)}>
      {textoSituacao(remessa).replace(/\/\d{4}$/, "")}
    </span>
  );
}

/** Quem montou; as levas antigas vieram das pastas. */
const origemRemessa = (r: Remessa) =>
  r.criada_por ? ` · ${r.criada_por}` : r.observacao?.includes("Importada das pastas") ? " · importada das pastas" : "";

// ---------------------------------------------------------------------
// Organizar remessa
// ---------------------------------------------------------------------

type Passo = "validar" | "confirmar" | "pronta";

export function OrganizarRemessa({ entidadeId, compras, empresa, logoEmpresa, disabled, onFim }: {
  entidadeId: string;
  /** Ids das compras confirmadas e selecionadas na lista. */
  compras: string[];
  empresa: string;
  logoEmpresa: string;
  disabled?: boolean;
  onFim?: () => void;
}) {
  const [aberto, setAberto] = useState(false);
  const [passo, setPasso] = useState<Passo>("validar");
  const [confirmando, setConfirmando] = useState(false);
  const [criada, setCriada] = useState<Remessa | null>(null);

  const validacao = useQuery({
    queryKey: ["remessa_pendencias", entidadeId, "ids", compras],
    enabled: aberto && passo !== "pronta" && compras.length > 0,
    queryFn: async () => {
      const pendencias = await buscarPendencias(entidadeId, { compras });
      const gramas = await gramasDasCompras(pendencias.filter((p) => p.ultima_remessa == null).map((p) => p.compra_id));
      return { pendencias, gramas };
    },
  });
  const pendencias = validacao.data?.pendencias ?? [];
  const jaEmRemessa = pendencias.filter((p) => p.ultima_remessa != null);
  const gramasDe = (id: string) => validacao.data?.gramas.get(id);
  // Só prata/outros (teor informado, nenhum grama de ouro): não vai à Aurora.
  const semOuro = pendencias.filter((p) => p.ultima_remessa == null && (gramasDe(p.compra_id)?.bruto ?? 0) === 0 && (gramasDe(p.compra_id)?.fora ?? 0) > 0);
  const livres = pendencias.filter((p) => p.ultima_remessa == null && !semOuro.includes(p));
  const mistas = livres.filter((p) => (gramasDe(p.compra_id)?.fora ?? 0) > 0);
  const incompletas = livres.filter((p) => p.faltando.length > 0);
  const total = livres.reduce<Gramas>((t, p) => {
    const g = gramasDe(p.compra_id);
    return { bruto: t.bruto + (g?.bruto ?? 0), puro: t.puro + (g?.puro ?? 0), fora: t.fora + (g?.fora ?? 0) };
  }, { bruto: 0, puro: 0, fora: 0 });

  const abrir = () => {
    setPasso("validar");
    setCriada(null);
    setAberto(true);
  };
  const fechar = () => {
    if (confirmando) return;
    setAberto(false);
    if (criada) onFim?.();
  };

  const handleConfirmar = async () => {
    setConfirmando(true);
    try {
      const ids = livres.map((p) => p.compra_id);
      const { data: numero, error } = await supabase.rpc("fn_registrar_remessa", { p_entidade: entidadeId, p_compras: ids });
      if (error) throw error;
      const { data: r, error: erroR } = await supabase
        .from("remessa")
        .select("id, numero, criada_em, situacao, enviada_em, observacao")
        .eq("entidade_id", entidadeId)
        .eq("numero", numero)
        .single();
      if (erroR) throw erroR;
      setCriada({ ...r, criada_por: null, compras: ids, incompletas: incompletas.length });
      setPasso("pronta");
      toast.success(`Remessa nº ${numero} montada com ${plural(ids.length, "compra", "compras")}.`);
      invalidarRemessa();
      queryClient.invalidateQueries({ queryKey: ["compras"] });
    } catch (e) {
      toast.error((e as Error).message);
    } finally {
      setConfirmando(false);
    }
  };

  return (
    <>
      <Button size="sm" variant="outline" onClick={abrir} disabled={disabled || compras.length === 0}
        title={compras.length === 0 ? "Selecione as compras confirmadas que vão na remessa" : undefined}>
        <PackagePlus className="mr-2 h-4 w-4" />
        Organizar remessa
      </Button>
      <Dialog open={aberto} onOpenChange={(v) => (v ? setAberto(true) : fechar())}>
        <DialogContent className="max-h-[90vh] overflow-y-auto sm:max-w-xl">
          <DialogHeader>
            <DialogTitle>
              {passo === "pronta" && criada ? `Remessa nº ${criada.numero} montada` : "Organizar remessa à Aurora"}
            </DialogTitle>
            <DialogDescription asChild>
              <div><Etapas passo={passo} /></div>
            </DialogDescription>
          </DialogHeader>

          {passo === "pronta" && criada ? (
            <div className="-mx-6 sm:mx-0">
              <DetalheRemessa remessa={criada} empresa={empresa} logoEmpresa={logoEmpresa} nova />
            </div>
          ) : validacao.isLoading ? (
            <p className="flex items-center gap-2 text-sm text-muted-foreground"><Loader2 className="size-4 animate-spin" aria-hidden /> Conferindo as compras…</p>
          ) : validacao.isError ? (
            <p className="text-sm text-destructive">{(validacao.error as Error).message}</p>
          ) : passo === "validar" ? (
            <div className="space-y-3 text-sm">
              {jaEmRemessa.length > 0 && (
                <div className="rounded-md border border-destructive/40 bg-destructive/5 p-3">
                  <p className="flex items-center gap-2 font-medium text-destructive">
                    <Ban className="size-4" aria-hidden />
                    {jaEmRemessa.length === 1
                      ? "1 compra já está numa remessa e fica de fora"
                      : `${jaEmRemessa.length} compras já estão em remessa e ficam de fora`}
                  </p>
                  <ul className="mt-2 max-h-40 space-y-1 overflow-auto text-xs">
                    {jaEmRemessa.map((p) => (
                      <li key={p.compra_id} className="tabular-nums">
                        {fmtData(p.data)} · {p.pessoa_nome} · NF {p.nf_entrada ?? "—"}: <b>remessa nº {p.ultima_remessa}</b>
                      </li>
                    ))}
                  </ul>
                </div>
              )}
              {semOuro.length > 0 && (
                <div className="rounded-md border border-destructive/40 bg-destructive/5 p-3">
                  <p className="flex items-center gap-2 font-medium text-destructive">
                    <Ban className="size-4" aria-hidden />
                    {semOuro.length === 1 ? "1 compra não tem ouro e fica de fora" : `${semOuro.length} compras não têm ouro e ficam de fora`}
                  </p>
                  <ul className="mt-2 max-h-40 space-y-1 overflow-auto text-xs">
                    {semOuro.map((p) => (
                      <li key={p.compra_id} className="tabular-nums">
                        {fmtData(p.data)} · {p.pessoa_nome} · NF {p.nf_entrada ?? "—"}: <b>{num(gramasDe(p.compra_id)?.fora ?? 0, 1)} g de prata/outros</b>
                      </li>
                    ))}
                  </ul>
                </div>
              )}
              {mistas.length > 0 && (
                <div className="rounded-md border p-3 text-xs">
                  <p className="font-medium">Só o ouro vai à Aurora. Ficam fora do peso:</p>
                  <ul className="mt-1 space-y-1">
                    {mistas.map((p) => {
                      const g = gramasDe(p.compra_id);
                      return (
                        <li key={p.compra_id} className="tabular-nums">
                          {p.pessoa_nome} · NF {p.nf_entrada ?? "—"}: vai {num(g?.bruto ?? 0, 1)} g de ouro; {num(g?.fora ?? 0, 1)} g de prata/outros ficam
                        </li>
                      );
                    })}
                  </ul>
                </div>
              )}
              {livres.length > 0 && (incompletas.length === 0 ? (
                <p className="flex items-center gap-2 text-emerald-700 dark:text-emerald-400">
                  <CheckCircle2 className="size-4" aria-hidden />
                  {livres.length === 1 ? "A compra está com os arquivos completos." : `As ${livres.length} compras estão com os arquivos completos.`}
                </p>
              ) : (
                <div className="rounded-md border border-amber-300 bg-amber-50 p-3 dark:border-amber-800 dark:bg-amber-950/40">
                  <p className="flex items-center gap-2 font-medium text-amber-800 dark:text-amber-300">
                    <AlertTriangle className="size-4" aria-hidden />
                    {plural(incompletas.length, "compra com arquivo faltando", "compras com arquivo faltando")} (dá para seguir)
                  </p>
                  <ul className="mt-2 max-h-40 space-y-1 overflow-auto text-xs">
                    {incompletas.map((p) => (
                      <li key={p.compra_id} className="tabular-nums">
                        {fmtData(p.data)} · {p.pessoa_nome} · NF {p.nf_entrada ?? "—"}: <b>{p.faltando.join(", ")}</b>
                      </li>
                    ))}
                  </ul>
                </div>
              ))}
              {livres.length > 0 ? (
                <p className="rounded-md border bg-muted/40 px-3 py-2 tabular-nums">
                  Vão na remessa: <b>{plural(livres.length, "compra", "compras")}</b> · {textoGramas(total)}
                </p>
              ) : (
                <p className="text-muted-foreground">Nenhuma das compras selecionadas pode entrar numa remessa nova.</p>
              )}
            </div>
          ) : (
            <div className="space-y-2 text-sm">
              <p>
                Confirmar a remessa com <b>{plural(livres.length, "compra", "compras")}</b> ({textoGramas(total)})?
              </p>
              <p className="text-muted-foreground">
                As compras ficam marcadas como enviadas e não poderão entrar em outra remessa. Depois de confirmar, você baixa o ZIP e o relatório.
              </p>
              {incompletas.length > 0 && (
                <p className="text-amber-700 dark:text-amber-400">{plural(incompletas.length, "compra vai", "compras vão")} com arquivo faltando.</p>
              )}
            </div>
          )}

          <DialogFooter className="gap-2 sm:gap-0">
            {passo === "validar" && (
              <>
                <Button variant="outline" onClick={fechar}>Cancelar</Button>
                <Button onClick={() => setPasso("confirmar")} disabled={validacao.isLoading || validacao.isError || livres.length === 0}>
                  Continuar
                </Button>
              </>
            )}
            {passo === "confirmar" && (
              <>
                <Button variant="outline" onClick={() => setPasso("validar")} disabled={confirmando}>
                  <ArrowLeft className="mr-2 h-4 w-4" /> Voltar
                </Button>
                <Button onClick={handleConfirmar} disabled={confirmando}>
                  {confirmando ? <Loader2 className="mr-2 h-4 w-4 animate-spin" /> : <PackageCheck className="mr-2 h-4 w-4" />}
                  Confirmar a remessa
                </Button>
              </>
            )}
            {passo === "pronta" && <Button variant="outline" onClick={fechar}>Fechar</Button>}
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </>
  );
}

const ETAPAS: [Passo, string][] = [["validar", "Validar"], ["confirmar", "Confirmar"], ["pronta", "Baixar"]];

function Etapas({ passo }: { passo: Passo }) {
  const atual = ETAPAS.findIndex(([p]) => p === passo);
  return (
    <ol className="flex items-center gap-1.5 text-xs">
      {ETAPAS.map(([p, rotulo], i) => (
        <li key={p} className="flex items-center gap-1.5">
          {i > 0 && <span className="text-muted-foreground/50" aria-hidden>›</span>}
          <span
            className={cn(i === atual ? "font-semibold text-foreground" : i < atual ? "text-foreground/70" : "text-muted-foreground")}
            aria-current={i === atual ? "step" : undefined}
          >
            {i + 1}. {rotulo}
          </span>
        </li>
      ))}
    </ol>
  );
}

// ---------------------------------------------------------------------
// Histórico
// ---------------------------------------------------------------------

export function HistoricoRemessas({ entidadeId, empresa, logoEmpresa }: { entidadeId: string; empresa: string; logoEmpresa: string }) {
  const [aberto, setAberto] = useState(false);
  const [expandida, setExpandida] = useState<string | null>(null);
  const remessas = useQuery({
    queryKey: ["remessas", entidadeId],
    enabled: aberto && !!entidadeId,
    queryFn: async () => {
      const { data, error } = await supabase.rpc("fn_remessas", { p_entidade: entidadeId });
      if (error) throw error;
      const lista = data as Remessa[];
      const gramas = await gramasDasCompras([...new Set(lista.flatMap((r) => r.compras))]);
      return lista.map((r) => {
        const total = { bruto: 0, puro: 0, fora: 0, valor: 0 };
        for (const id of r.compras) {
          const g = gramas.get(id);
          if (!g || g.cancelada) continue;
          total.bruto += g.bruto;
          total.puro += g.puro;
          total.fora += g.fora;
          total.valor += g.valor;
        }
        return { ...r, gramas: total };
      });
    },
  });
  return (
    <>
      <Button size="sm" variant="outline" onClick={() => setAberto(true)}>
        <History className="mr-2 h-4 w-4" />
        Remessas
      </Button>
      <Dialog open={aberto} onOpenChange={setAberto}>
        <DialogContent className="max-h-[90vh] overflow-y-auto sm:max-w-2xl">
          <DialogHeader>
            <DialogTitle>Histórico de remessas</DialogTitle>
            {/* Só para leitor de tela (o Radix pede uma descrição); na tela, sem texto (14/11/2026). */}
            <DialogDescription className="sr-only">Remessas à Aurora com as compras de cada uma.</DialogDescription>
          </DialogHeader>
          {remessas.isLoading ? (
            <p className="text-sm text-muted-foreground">Carregando…</p>
          ) : remessas.isError ? (
            <p className="text-sm text-destructive">{(remessas.error as Error).message}</p>
          ) : !remessas.data?.length ? (
            <p className="text-sm text-muted-foreground">Nenhuma remessa registrada ainda.</p>
          ) : (
            <ul className="divide-y rounded-md border">
              {remessas.data.map((r) => (
                <li key={r.id}>
                  <button
                    type="button"
                    className="flex w-full items-center gap-2 px-3 py-2 text-left text-sm hover:bg-muted/50"
                    onClick={() => setExpandida(expandida === r.id ? null : r.id)}
                    aria-expanded={expandida === r.id}
                  >
                    {expandida === r.id ? <ChevronDown className="size-4 shrink-0" aria-hidden /> : <ChevronRight className="size-4 shrink-0" aria-hidden />}
                    <span className="min-w-0">
                      <span className="flex flex-wrap items-center gap-2">
                        <b className="tabular-nums">Nº {r.numero}</b>
                        <SeloSituacao remessa={r} />
                      </span>
                      <span className="block text-xs text-muted-foreground">
                        {r.situacao === "montada"
                          ? new Date(r.criada_em).toLocaleString("pt-BR", { dateStyle: "short", timeStyle: "short" })
                          : fmtData(r.criada_em.slice(0, 10))}
                        {origemRemessa(r)}
                        {r.situacao === "parada" && r.observacao ? ` · ${r.observacao.replace(/ Importada das pastas.*$/, "")}` : ""}
                      </span>
                    </span>
                    <span className="ml-auto shrink-0 text-right tabular-nums">
                      {plural(r.compras.length, "compra", "compras")} · <b>{brl(r.gramas.valor)}</b>
                      <span className="block text-xs text-muted-foreground">{textoGramas(r.gramas)}</span>
                    </span>
                    {r.incompletas > 0 && (
                      <span className="inline-flex shrink-0 items-center gap-1 text-xs text-amber-700 dark:text-amber-400">
                        <AlertTriangle className="size-3.5" aria-hidden /> {r.incompletas} incompleta{r.incompletas === 1 ? "" : "s"}
                      </span>
                    )}
                  </button>
                  {expandida === r.id && <DetalheRemessa remessa={r} empresa={empresa} logoEmpresa={logoEmpresa} />}
                </li>
              ))}
            </ul>
          )}
        </DialogContent>
      </Dialog>
    </>
  );
}

function DetalheRemessa({ remessa, empresa, logoEmpresa, nova = false }: { remessa: Remessa; empresa: string; logoEmpresa: string; nova?: boolean }) {
  const [progresso, setProgresso] = useState<[number, number] | null>(null);
  const [gerandoPdf, setGerandoPdf] = useState(false);
  const detalhe = useQuery({
    queryKey: ["remessas", "detalhe", remessa.id],
    queryFn: async () => {
      const [compras, itens] = await Promise.all([
        supabase
          .from("vw_compra")
          .select("id, data, pessoa_nome, cpf, nf_entrada, nf_entrada_chave, situacao, peso_bruto_g, peso_ouro_g, peso_outros_g, gramas_finas_declaradas, composicao, valor_pago")
          .in("id", remessa.compras),
        supabase.from("remessa_compra").select("compra_id, faltando").eq("remessa_id", remessa.id),
      ]);
      if (compras.error) throw compras.error;
      if (itens.error) throw itens.error;
      const faltando = new Map(itens.data.map((i) => [i.compra_id, i.faltando]));
      return compras.data
        .map((c) => ({ ...c, faltando: faltando.get(c.id!) ?? [] }))
        .sort((a, b) => (a.data ?? "").localeCompare(b.data ?? "") || (a.nf_entrada ?? "").localeCompare(b.nf_entrada ?? ""));
    },
  });
  const handleBaixar = async () => {
    if (!detalhe.data) return;
    try {
      const { avisos } = await baixarRemessaZip({
        compras: detalhe.data.map((c) => ({ id: c.id!, data: c.data, pessoa_nome: c.pessoa_nome, nf_entrada: c.nf_entrada, nf_entrada_chave: c.nf_entrada_chave })),
        nome: `remessa-aurora-${remessa.numero}-${hoje()}`,
        onProgresso: (f, t) => setProgresso([f, t]),
      });
      if (avisos.length) toast.warning(`ZIP baixado; ${plural(avisos.length, "compra", "compras")} com arquivo faltando (LEIA-ME.txt).`);
      else toast.success("ZIP baixado.");
    } catch (e) {
      toast.error((e as Error).message);
    } finally {
      setProgresso(null);
    }
  };
  const validas = (detalhe.data ?? []).filter((c) => c.situacao !== "cancelada");
  const totalDetalhe: Gramas = {
    bruto: validas.reduce((s, c) => s + (c.peso_ouro_g ?? 0), 0),
    puro: validas.reduce((s, c) => s + (c.gramas_finas_declaradas ?? 0), 0),
    fora: validas.reduce((s, c) => s + (c.peso_outros_g ?? 0), 0),
  };
  const valorDetalhe = validas.reduce((s, c) => s + (c.valor_pago ?? 0), 0);
  const handleRelatorio = async () => {
    if (!detalhe.data) return;
    setGerandoPdf(true);
    try {
      const { baixarRelatorioRemessa } = await import("./relatorioRemessa");
      await baixarRelatorioRemessa({
        numero: remessa.numero,
        criadaEm: remessa.criada_em,
        criadaPor: remessa.criada_por,
        situacao: textoSituacao(remessa),
        importada: !remessa.criada_por && !!remessa.observacao?.includes("Importada das pastas"),
        compras: detalhe.data,
        empresa,
        logoEmpresa,
        hoje: hoje(),
      });
    } catch (e) {
      toast.error((e as Error).message);
    } finally {
      setGerandoPdf(false);
    }
  };
  return (
    <div className="space-y-2 bg-muted/30 px-3 pb-3 pt-1 text-xs">
      {detalhe.isLoading ? (
        <p className="text-muted-foreground">Carregando…</p>
      ) : detalhe.isError ? (
        <p className="text-destructive">{(detalhe.error as Error).message}</p>
      ) : (
        <>
          <ul className="max-h-72 space-y-0.5 overflow-auto">
            {detalhe.data?.map((c) => (
              <li key={c.id} className="tabular-nums">
                {fmtData(c.data)} · {c.pessoa_nome} · NF {c.nf_entrada ?? "—"}
                {" · "}
                <span className="whitespace-nowrap">
                  {c.peso_ouro_g != null ? `${num(c.peso_ouro_g, 1)} g ouro bruto` : "bruto —"}
                  {c.gramas_finas_declaradas != null && ` · ${num(c.gramas_finas_declaradas, 2)} g puro`}
                  {(c.peso_outros_g ?? 0) > 0 && (
                    <span className="text-muted-foreground"> (fora: {num(c.peso_outros_g!, 1)} g de prata/outros)</span>
                  )}
                </span>
                {c.situacao === "cancelada" && <span className="ml-1 text-muted-foreground">(cancelada depois)</span>}
                {c.faltando.length > 0 && <span className="ml-1 text-amber-700 dark:text-amber-400">— faltava: {c.faltando.join(", ")}</span>}
              </li>
            ))}
          </ul>
          <p className="border-t pt-2 font-medium tabular-nums">
            Total: {plural(validas.length, "compra", "compras")} · {textoGramas(totalDetalhe)} · {brl(valorDetalhe)}
          </p>
          <div className="flex flex-wrap gap-2">
            <Button size="sm" variant={nova ? "default" : "outline"} onClick={handleBaixar} disabled={!!progresso || !detalhe.data?.length}>
              {progresso ? <Loader2 className="mr-2 h-4 w-4 animate-spin" /> : <Download className="mr-2 h-4 w-4" />}
              {progresso
                ? `Compra ${Math.min(progresso[0] + 1, progresso[1])} de ${progresso[1]}`
                : nova ? "Baixar ZIP da remessa" : "Baixar o ZIP"}
            </Button>
            <Button size="sm" variant="outline" onClick={handleRelatorio} disabled={gerandoPdf || !detalhe.data?.length}>
              {gerandoPdf ? <Loader2 className="mr-2 h-4 w-4 animate-spin" /> : <FileDown className="mr-2 h-4 w-4" />}
              Baixar relatório da remessa
            </Button>
          </div>
        </>
      )}
    </div>
  );
}
