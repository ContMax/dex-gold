// "Documentos da remessa" (13/11/2026): onde o funcionário da Dex anexa, no
// balcão, os arquivos que vão para a Aurora — documento do cliente, foto da
// balança, Nota Fiscal e comprovante. Sem valor nenhum: o funcionário não vê o
// financeiro, e a lista vem de fn_remessa_pendencias (9065), não de Compras.

import { useState } from "react";
import { AlertTriangle, CheckCircle2, ChevronRight, Paperclip, Search } from "lucide-react";
import { useEntidade } from "@/hooks/useEntidade";
import { usePeriodo } from "@/hooks/usePeriodo";
import { FiltroPeriodo } from "@/components/FiltroPeriodo";
import { data as fmtData } from "@/lib/format";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Tabs, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { vendeParaAurora } from "@/client/aurora/linhas";
import { AnexosCompraDialog, type CompraDoDialog } from "./AnexosCompraDialog";
import { usePendencias, type Pendencia } from "./useRemessa";

const normalizar = (v: string | null | undefined) => (v ?? "").normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase();

function Contagem({ n, ok }: { n: number; ok: boolean }) {
  return ok ? (
    <span className="inline-flex items-center gap-1 text-emerald-700 dark:text-emerald-400">
      <CheckCircle2 className="h-3.5 w-3.5" aria-hidden />
      <span className="tabular-nums">{n > 0 ? n : "Bling"}</span>
    </span>
  ) : (
    <span className="inline-flex items-center gap-1 text-amber-700 dark:text-amber-400">
      <AlertTriangle className="h-3.5 w-3.5" aria-hidden />
      falta
    </span>
  );
}

export default function DocumentosRemessa() {
  const { entidades, entidadeId } = useEntidade();
  const { de, ate, frase } = usePeriodo();
  const [filtro, setFiltro] = useState<"pendentes" | "todas">("pendentes");
  const [busca, setBusca] = useState("");
  const [aberta, setAberta] = useState<CompraDoDialog | null>(null);
  const entidade = entidades.find((e) => e.id === entidadeId);
  const aurora = vendeParaAurora(entidade?.documento);
  const pendencias = usePendencias(entidadeId, de, ate, aurora);

  const termo = normalizar(busca.trim());
  const linhas = (pendencias.data ?? [])
    .filter((p) => filtro === "todas" || p.faltando.length > 0)
    .filter((p) => !termo || normalizar(p.pessoa_nome).includes(termo) || (p.nf_entrada ?? "").includes(busca.trim()));
  const comPendencia = (pendencias.data ?? []).filter((p) => p.faltando.length > 0).length;
  const abrir = (p: Pendencia) => setAberta({ id: p.compra_id, data: p.data, pessoa_nome: p.pessoa_nome, nf_entrada: p.nf_entrada, tem_chave: p.tem_chave });

  return (
    <div className="space-y-4">
      <div>
        <h1 className="titulo-pagina">Documentos da remessa</h1>
        <p className="text-sm text-muted-foreground">
          Para cada compra: documento do cliente (frente e verso), foto da balança, Nota Fiscal e comprovante de pagamento.
        </p>
      </div>
      {!aurora ? (
        <p className="rounded-md border p-4 text-sm text-muted-foreground">Esta empresa não envia remessa à Aurora. Escolha a Dex Gold ou a L'FEMME no seletor.</p>
      ) : (
        <>
          <div className="flex flex-wrap items-center gap-3">
            <FiltroPeriodo />
            <Tabs className="w-full sm:w-auto" value={filtro} onValueChange={(v) => setFiltro(v as "pendentes" | "todas")}>
              <TabsList className="flex w-full sm:inline-flex sm:w-auto">
                <TabsTrigger className="flex-1 sm:flex-none" value="pendentes">Com pendência{pendencias.isSuccess ? ` (${comPendencia})` : ""}</TabsTrigger>
                <TabsTrigger className="flex-1 sm:flex-none" value="todas">Todas</TabsTrigger>
              </TabsList>
            </Tabs>
            <div className="relative w-full sm:w-64">
              <Search className="pointer-events-none absolute left-2.5 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" aria-hidden />
              <Input value={busca} onChange={(e) => setBusca(e.target.value)} placeholder="Cliente ou NF…" aria-label="Buscar cliente ou NF" className="pl-8" />
            </div>
          </div>
          <div className="rounded-md border bg-background">
            {/* Celular (é daqui que o balcão anexa): a compra inteira é um botão, com o que
                falta escrito tipo a tipo. */}
            <ul className="divide-y md:hidden">
              {pendencias.isLoading && <li className="p-4 text-center text-sm text-muted-foreground">Carregando…</li>}
              {pendencias.isError && <li className="p-4 text-center text-sm text-destructive">{(pendencias.error as Error).message}</li>}
              {pendencias.isSuccess && linhas.length === 0 && (
                <li className="p-4 text-center text-sm text-muted-foreground">
                  {filtro === "pendentes" ? `Nenhuma compra com arquivo faltando ${frase}.` : `Nenhuma compra ${frase}.`}
                </li>
              )}
              {linhas.map((p) => (
                <li key={p.compra_id}>
                  <button type="button" onClick={() => abrir(p)}
                    className="flex w-full items-center gap-2 px-3 py-3 text-left text-sm active:bg-muted focus-visible:bg-muted focus-visible:outline-none">
                    <span className="min-w-0 flex-1">
                      <span className="block break-words font-medium leading-snug">{p.pessoa_nome}</span>
                      <span className="mt-0.5 block text-xs tabular-nums text-muted-foreground">{fmtData(p.data)} · NF {p.nf_entrada ?? "—"}</span>
                      <span className="mt-2 grid grid-cols-2 gap-x-5 gap-y-1.5 text-xs">
                        {([
                          ["Documento", p.documentos, p.documentos > 0],
                          ["Balança", p.balanca, p.balanca > 0],
                          ["Nota Fiscal", p.notas, p.notas > 0 || p.tem_chave],
                          ["Comprovante", p.comprovantes, p.comprovantes > 0],
                        ] as const).map(([rotulo, n, ok]) => (
                          <span key={rotulo} className="flex items-center justify-between gap-2">
                            <span className="text-muted-foreground">{rotulo}</span>
                            <Contagem n={n} ok={ok} />
                          </span>
                        ))}
                      </span>
                    </span>
                    <ChevronRight className="size-5 shrink-0 text-muted-foreground" aria-hidden />
                  </button>
                </li>
              ))}
            </ul>
            <div className="hidden md:block">
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead>Data</TableHead>
                  <TableHead>Cliente</TableHead>
                  <TableHead>NF</TableHead>
                  <TableHead>Documento</TableHead>
                  <TableHead>Balança</TableHead>
                  <TableHead>Nota Fiscal</TableHead>
                  <TableHead>Comprovante</TableHead>
                  <TableHead className="w-32" />
                </TableRow>
              </TableHeader>
              <TableBody>
                {pendencias.isLoading && <TableRow><TableCell colSpan={8} className="text-center text-muted-foreground">Carregando…</TableCell></TableRow>}
                {pendencias.isError && <TableRow><TableCell colSpan={8} className="text-center text-destructive">{(pendencias.error as Error).message}</TableCell></TableRow>}
                {pendencias.isSuccess && linhas.length === 0 && (
                  <TableRow>
                    <TableCell colSpan={8} className="text-center text-muted-foreground">
                      {filtro === "pendentes" ? `Nenhuma compra com arquivo faltando ${frase}.` : `Nenhuma compra ${frase}.`}
                    </TableCell>
                  </TableRow>
                )}
                {linhas.map((p) => (
                  <TableRow key={p.compra_id} className="cursor-pointer" onClick={() => abrir(p)}>
                    <TableCell className="tabular-nums">{fmtData(p.data)}</TableCell>
                    <TableCell>{p.pessoa_nome}</TableCell>
                    <TableCell className="font-mono text-xs">{p.nf_entrada ?? "—"}</TableCell>
                    <TableCell className="text-xs"><Contagem n={p.documentos} ok={p.documentos > 0} /></TableCell>
                    <TableCell className="text-xs"><Contagem n={p.balanca} ok={p.balanca > 0} /></TableCell>
                    <TableCell className="text-xs"><Contagem n={p.notas} ok={p.notas > 0 || p.tem_chave} /></TableCell>
                    <TableCell className="text-xs"><Contagem n={p.comprovantes} ok={p.comprovantes > 0} /></TableCell>
                    <TableCell className="text-right">
                      <Button size="sm" variant="outline" onClick={(e) => { e.stopPropagation(); abrir(p); }}>
                        <Paperclip className="mr-1.5 h-4 w-4" aria-hidden />
                        Arquivos
                      </Button>
                    </TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
            </div>
          </div>
        </>
      )}
      <AnexosCompraDialog compra={aberta} onOpenChange={(v) => !v && setAberta(null)} />
    </div>
  );
}
