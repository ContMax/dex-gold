// "Baixar ZIP para Remessa" e o histórico de remessas (9065).
//
// Gerar: confere o que falta em cada compra (fn_remessa_pendencias), avisa, e só
// então monta o ZIP. Com o ZIP baixado, fn_registrar_remessa grava a remessa no
// histórico e marca as compras como enviadas (decisão de 13/11/2026). Se o ZIP
// falhar, nada é gravado.

import { useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { AlertTriangle, ChevronDown, ChevronRight, Download, FileArchive, FileDown, History, Loader2 } from "lucide-react";
import { toast } from "sonner";
import { supabase } from "@/integrations/supabase/client";
import { queryClient } from "@/lib/queryClient";
import { data as fmtData, hoje, num } from "@/lib/format";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { buscarPendencias, invalidarRemessa } from "./useRemessa";
import { baixarRemessaZip, type CompraDaRemessa } from "./remessaZip";

const plural = (n: number, um: string, varios: string) => `${n} ${n === 1 ? um : varios}`;

export function GerarRemessa({ entidadeId, compras, disabled, onFim }: {
  entidadeId: string;
  compras: CompraDaRemessa[];
  disabled?: boolean;
  onFim?: () => void;
}) {
  const [aberto, setAberto] = useState(false);
  const [progresso, setProgresso] = useState<[number, number] | null>(null);
  const ids = compras.map((c) => c.id);
  const pendencias = useQuery({
    queryKey: ["remessa_pendencias", entidadeId, "ids", ids],
    enabled: aberto && ids.length > 0,
    queryFn: () => buscarPendencias(entidadeId, { compras: ids }),
  });
  const incompletas = (pendencias.data ?? []).filter((p) => p.faltando.length > 0);
  const jaEnviadas = (pendencias.data ?? []).filter((p) => p.ultima_remessa != null);

  const handleGerar = async () => {
    try {
      const { arquivos, avisos } = await baixarRemessaZip({
        compras,
        nome: `remessa-aurora-${hoje()}`,
        onProgresso: (f, t) => setProgresso([f, t]),
      });
      const { data: numero, error } = await supabase.rpc("fn_registrar_remessa", { p_entidade: entidadeId, p_compras: ids });
      if (error) throw new Error(`O ZIP foi baixado, mas a remessa não foi registrada: ${error.message}`);
      const msg = `Remessa nº ${numero} registrada: ${plural(ids.length, "compra marcada", "compras marcadas")} como enviada${ids.length === 1 ? "" : "s"} (${plural(arquivos, "arquivo", "arquivos")}).`;
      if (avisos.length) toast.warning(`${msg} ${plural(avisos.length, "compra foi", "compras foram")} com arquivo faltando (lista no LEIA-ME.txt).`);
      else toast.success(msg);
      invalidarRemessa();
      queryClient.invalidateQueries({ queryKey: ["compras"] });
      setAberto(false);
      onFim?.();
    } catch (e) {
      toast.error((e as Error).message);
    } finally {
      setProgresso(null);
    }
  };

  return (
    <>
      <Button size="sm" variant="outline" onClick={() => setAberto(true)} disabled={disabled || ids.length === 0}
        title={ids.length === 0 ? "Nenhuma compra confirmada na seleção" : undefined}>
        <FileArchive className="mr-2 h-4 w-4" />
        Baixar ZIP para Remessa
      </Button>
      <Dialog open={aberto} onOpenChange={(v) => !progresso && setAberto(v)}>
        <DialogContent className="sm:max-w-xl">
          <DialogHeader>
            <DialogTitle>ZIP para Remessa à Aurora</DialogTitle>
            <DialogDescription>
              {plural(ids.length, "compra confirmada", "compras confirmadas")}. Uma pasta por compra com documento, balança, Nota Fiscal e comprovante.
              Ao baixar, a remessa entra no histórico e as compras ficam como enviadas.
            </DialogDescription>
          </DialogHeader>
          {pendencias.isLoading ? (
            <p className="flex items-center gap-2 text-sm text-muted-foreground"><Loader2 className="size-4 animate-spin" aria-hidden /> Conferindo os arquivos…</p>
          ) : pendencias.isError ? (
            <p className="text-sm text-destructive">{(pendencias.error as Error).message}</p>
          ) : (
            <div className="space-y-3 text-sm">
              {incompletas.length === 0 ? (
                <p className="text-emerald-700 dark:text-emerald-400">Todas as compras estão com os arquivos completos.</p>
              ) : (
                <div className="rounded-md border border-amber-300 bg-amber-50 p-3 dark:border-amber-800 dark:bg-amber-950/40">
                  <p className="flex items-center gap-2 font-medium text-amber-800 dark:text-amber-300">
                    <AlertTriangle className="size-4" aria-hidden />
                    {plural(incompletas.length, "compra com arquivo faltando", "compras com arquivo faltando")}
                  </p>
                  <ul className="mt-2 max-h-48 space-y-1 overflow-auto text-xs">
                    {incompletas.map((p) => (
                      <li key={p.compra_id}>
                        <span className="tabular-nums">{fmtData(p.data)}</span> · {p.pessoa_nome} · NF {p.nf_entrada ?? "—"}:{" "}
                        <b>{p.faltando.join(", ")}</b>
                      </li>
                    ))}
                  </ul>
                </div>
              )}
              {jaEnviadas.length > 0 && (
                <p className="text-xs text-muted-foreground">
                  {plural(jaEnviadas.length, "compra já foi", "compras já foram")} em remessa anterior
                  ({[...new Set(jaEnviadas.map((p) => `nº ${p.ultima_remessa}`))].join(", ")}).
                </p>
              )}
            </div>
          )}
          <DialogFooter>
            <Button variant="outline" onClick={() => setAberto(false)} disabled={!!progresso}>Cancelar</Button>
            <Button onClick={handleGerar} disabled={!!progresso || pendencias.isLoading || pendencias.isError}>
              {progresso ? <Loader2 className="mr-2 h-4 w-4 animate-spin" /> : <Download className="mr-2 h-4 w-4" />}
              {progresso ? `Compra ${Math.min(progresso[0] + 1, progresso[1])} de ${progresso[1]}` : incompletas.length ? "Gerar mesmo assim" : "Gerar ZIP"}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </>
  );
}

type Remessa = { id: string; numero: number; criada_em: string; criada_por: string | null; compras: string[]; incompletas: number };
type Gramas = { bruto: number; puro: number };

// Gramas de cada compra (vw_compra), em lotes para a URL do .in() não estourar.
async function gramasDasCompras(ids: string[]) {
  const mapa = new Map<string, Gramas & { cancelada: boolean }>();
  for (let i = 0; i < ids.length; i += 150) {
    const { data, error } = await supabase
      .from("vw_compra")
      .select("id, peso_bruto_g, gramas_finas_declaradas, situacao")
      .in("id", ids.slice(i, i + 150));
    if (error) throw error;
    for (const c of data) {
      mapa.set(c.id!, { bruto: c.peso_bruto_g ?? 0, puro: c.gramas_finas_declaradas ?? 0, cancelada: c.situacao === "cancelada" });
    }
  }
  return mapa;
}

/** "152,4 g bruto · 98,71 g ouro puro" (sem as canceladas depois). */
const textoGramas = ({ bruto, puro }: Gramas) => `${num(bruto, 1)} g bruto · ${num(puro, 2)} g ouro puro`;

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
        const total: Gramas = { bruto: 0, puro: 0 };
        for (const id of r.compras) {
          const g = gramas.get(id);
          if (!g || g.cancelada) continue;
          total.bruto += g.bruto;
          total.puro += g.puro;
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
            <DialogDescription>Cada ZIP baixado para a Aurora, com as compras e o que faltava na hora.</DialogDescription>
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
                    {expandida === r.id ? <ChevronDown className="size-4" aria-hidden /> : <ChevronRight className="size-4" aria-hidden />}
                    <b className="tabular-nums">Nº {r.numero}</b>
                    <span className="text-muted-foreground">
                      {new Date(r.criada_em).toLocaleString("pt-BR", { dateStyle: "short", timeStyle: "short" })}
                      {r.criada_por ? ` · ${r.criada_por}` : ""}
                    </span>
                    <span className="ml-auto text-right tabular-nums">
                      {plural(r.compras.length, "compra", "compras")}
                      <span className="block text-xs text-muted-foreground">{textoGramas(r.gramas)}</span>
                    </span>
                    {r.incompletas > 0 && (
                      <span className="inline-flex items-center gap-1 text-xs text-amber-700 dark:text-amber-400">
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

function DetalheRemessa({ remessa, empresa, logoEmpresa }: { remessa: Remessa; empresa: string; logoEmpresa: string }) {
  const [progresso, setProgresso] = useState<[number, number] | null>(null);
  const [gerandoPdf, setGerandoPdf] = useState(false);
  const detalhe = useQuery({
    queryKey: ["remessas", "detalhe", remessa.id],
    queryFn: async () => {
      const [compras, itens] = await Promise.all([
        supabase
          .from("vw_compra")
          .select("id, data, pessoa_nome, cpf, nf_entrada, nf_entrada_chave, situacao, peso_bruto_g, gramas_finas_declaradas, composicao, valor_pago")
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
    bruto: validas.reduce((s, c) => s + (c.peso_bruto_g ?? 0), 0),
    puro: validas.reduce((s, c) => s + (c.gramas_finas_declaradas ?? 0), 0),
  };
  const handleRelatorio = async () => {
    if (!detalhe.data) return;
    setGerandoPdf(true);
    try {
      const { baixarRelatorioRemessa } = await import("./relatorioRemessa");
      await baixarRelatorioRemessa({
        numero: remessa.numero,
        criadaEm: remessa.criada_em,
        criadaPor: remessa.criada_por,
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
          <ul className="space-y-0.5">
            {detalhe.data?.map((c) => (
              <li key={c.id} className="tabular-nums">
                {fmtData(c.data)} · {c.pessoa_nome} · NF {c.nf_entrada ?? "—"}
                {" · "}
                <span className="whitespace-nowrap">
                  {c.peso_bruto_g != null ? `${num(c.peso_bruto_g, 1)} g bruto` : "bruto —"}
                  {c.gramas_finas_declaradas != null && ` · ${num(c.gramas_finas_declaradas, 2)} g puro`}
                </span>
                {c.situacao === "cancelada" && <span className="ml-1 text-muted-foreground">(cancelada depois)</span>}
                {c.faltando.length > 0 && <span className="ml-1 text-amber-700 dark:text-amber-400">— faltava: {c.faltando.join(", ")}</span>}
              </li>
            ))}
          </ul>
          <p className="border-t pt-2 font-medium tabular-nums">
            Total: {plural(validas.length, "compra", "compras")} · {textoGramas(totalDetalhe)}
          </p>
          <div className="flex flex-wrap gap-2">
            <Button size="sm" variant="outline" onClick={handleBaixar} disabled={!!progresso || !detalhe.data?.length}>
              {progresso ? <Loader2 className="mr-2 h-4 w-4 animate-spin" /> : <Download className="mr-2 h-4 w-4" />}
              {progresso ? `Compra ${Math.min(progresso[0] + 1, progresso[1])} de ${progresso[1]}` : "Baixar o ZIP de novo (arquivos de hoje)"}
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
