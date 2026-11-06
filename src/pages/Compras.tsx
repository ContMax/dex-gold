import { useState } from "react";
import { Link } from "react-router-dom";
import { useMutation, useQuery } from "@tanstack/react-query";
import { ArrowDownUp, FileDown, Loader2, Search } from "lucide-react";
import { toast } from "sonner";
import { supabase, type Views } from "@/integrations/supabase/client";
import { queryClient } from "@/lib/queryClient";
import { danfe } from "@/client/bling";
import { fetchAll } from "@/lib/fetchAll";
import { useEntidade } from "@/hooks/useEntidade";
import { usePeriodo } from "@/hooks/usePeriodo";
import { FiltroPeriodo } from "@/components/FiltroPeriodo";
import { brl, data as fmtData, documento, num } from "@/lib/format";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Tabs, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { SituacaoBadge } from "@/components/SituacaoBadge";
import { useAuth } from "@/hooks/useAuth";
import { ResumoTeores, TeorDialog, useTeoresPeriodo, useValoresPeriodo } from "@/client/TeorCompra";
import { ComprasPorCliente } from "@/client/ComprasPorCliente";
import { marcaDaEmpresa } from "@/client/marca";
import { empresaDaMarca, rotuloEntidadeCompleto } from "@/lib/entidade";

type Compra = Views<"vw_compra">;

const composicaoBr = (v: string | null) => v?.replace(/(\d)\.(\d)/g, "$1,$2") ?? null;

// Rascunho não entra na aba (05/11/2026): o foco são as confirmadas.
const SITUACOES = { confirmada: "Confirmadas", cancelada: "Canceladas", todas: "Todas" } as const;
type FiltroSituacao = keyof typeof SITUACOES;
const VAZIO: Record<FiltroSituacao, string> = { confirmada: " confirmada", cancelada: " cancelada", todas: "" };

// Busca sem acento e sem caixa; com dígitos, procura também no CPF.
const normalizar = (v: string | null | undefined) => (v ?? "").normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase();
const digitos = (v: string | null | undefined) => (v ?? "").replace(/\D/g, "");

export default function Compras() {
  const { entidades, entidadeId } = useEntidade();
  const { de, ate, frase } = usePeriodo();
  const { somenteLeitura } = useAuth();
  const [teorDe, setTeorDe] = useState<Compra | null>(null);
  const [situacao, setSituacao] = useState<FiltroSituacao>("confirmada");
  const [busca, setBusca] = useState("");
  const [modo, setModo] = useState<"data" | "cliente">("data");
  const [recentesPrimeiro, setRecentesPrimeiro] = useState(true);
  const compras = useQuery({
    queryKey: ["compras", entidadeId, de, ate],
    enabled: !!entidadeId,
    queryFn: () => fetchAll<Compra>((f, t) => {
      let q = supabase.from("vw_compra").select("*").eq("entidade_id", entidadeId).neq("situacao", "rascunho");
      if (de && ate) q = q.gte("data", de).lte("data", ate);
      return q.order("data", { ascending: false }).order("id").range(f, t);
    }),
  });
  // "Enviado" é marcado à mão (9053); a policy compra_upd deixa só admin/operador.
  const enviado = useMutation({
    mutationFn: async (c: Compra) => {
      const { error } = await supabase.from("compra").update({ enviado: !c.enviado }).eq("id", c.id!);
      if (error) throw error;
    },
    onSuccess: () => queryClient.invalidateQueries({ queryKey: ["compras"] }),
    onError: (e: Error) => toast.error(e.message),
  });

  // O PDF vem pela bling-notas e baixa direto, sem aba nova. Enquanto isso o
  // ícone gira e nenhum outro botão de DANFE responde.
  const [danfeDe, setDanfeDe] = useState<string | null>(null);
  const handleDanfe = async (compraId: string) => {
    setDanfeDe(compraId);
    try {
      const { nome, pdf } = await danfe(compraId);
      const bytes = Uint8Array.from(atob(pdf), (c) => c.charCodeAt(0));
      const url = URL.createObjectURL(new Blob([bytes], { type: "application/pdf" }));
      const a = document.createElement("a");
      a.href = url;
      a.download = nome;
      a.click();
      URL.revokeObjectURL(url);
    } catch (e) {
      toast.error((e as Error).message);
    } finally {
      setDanfeDe(null);
    }
  };

  const termo = normalizar(busca.trim());
  const termoDigitos = digitos(busca);
  const linhas = (compras.data ?? [])
    .filter((c) => situacao === "todas" || c.situacao === situacao)
    .filter((c) => !termo || normalizar(c.pessoa_nome).includes(termo) || (termoDigitos.length > 0 && digitos(c.cpf).includes(termoDigitos)));
  // A query vem da mais nova para a mais antiga; a outra ordem é só inverter.
  const ordenadas = recentesPrimeiro ? linhas : [...linhas].reverse();
  // Totais sem as canceladas (é o que de fato foi comprado), a não ser que o
  // filtro peça justamente as canceladas.
  const validas = linhas.filter((c) => situacao === "cancelada" || c.situacao !== "cancelada");
  const totalValor = validas.reduce((s, c) => s + (c.valor_pago ?? 0), 0);
  const totalPeso = validas.reduce((s, c) => s + (c.peso_bruto_g ?? 0), 0);

  // Relatório em PDF: o mesmo resumo por quilate da tela, sem as %. O PDF sempre
  // mostra datas; em "Todo o período", da primeira à última compra carregada.
  const teores = useTeoresPeriodo(entidadeId, de, ate);
  const valores = useValoresPeriodo(entidadeId, de, ate);
  const [gerando, setGerando] = useState(false);
  const datas = (compras.data ?? []).map((c) => c.data).filter((d): d is string => !!d).sort();
  const relDe = de ?? datas[0];
  const relAte = ate ?? datas[datas.length - 1];
  const handleRelatorio = async () => {
    const entidade = entidades.find((e) => e.id === entidadeId);
    if (!entidade || !teores.data?.length || !valores.data || !relDe || !relAte) return;
    setGerando(true);
    try {
      const { baixarRelatorioTeores } = await import("@/client/relatorioTeores");
      await baixarRelatorioTeores({
        linhas: teores.data,
        valores: valores.data,
        empresa: rotuloEntidadeCompleto(entidade),
        logoEmpresa: marcaDaEmpresa(empresaDaMarca(entidades, entidade.id)?.documento).logo,
        de: relDe,
        ate: relAte,
      });
    } catch (e) {
      toast.error((e as Error).message);
    } finally {
      setGerando(false);
    }
  };

  return (
    <div className="space-y-4">
      <div className="flex items-center justify-between">
        <h1 className="titulo-pagina">Compras</h1>
        {!somenteLeitura && (
          <div className="flex gap-2">
            <Button variant="outline" asChild><Link to="/compras/importar">Importar NF-e</Link></Button>
            <Button asChild><Link to="/compras/nova">Nova compra</Link></Button>
          </div>
        )}
      </div>
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="flex flex-wrap items-start gap-3">
          <FiltroPeriodo />
          <Select value={situacao} onValueChange={(v) => setSituacao(v as FiltroSituacao)}>
            <SelectTrigger className="w-40" aria-label="Situação"><SelectValue /></SelectTrigger>
            <SelectContent>
              {(Object.keys(SITUACOES) as FiltroSituacao[]).map((k) => <SelectItem key={k} value={k}>{SITUACOES[k]}</SelectItem>)}
            </SelectContent>
          </Select>
          <Button variant="outline" onClick={handleRelatorio} disabled={gerando || !teores.data?.length || !valores.data || !relDe}>
            {gerando ? <Loader2 className="mr-2 h-4 w-4 animate-spin" /> : <FileDown className="mr-2 h-4 w-4" />}
            Baixar relatório
          </Button>
        </div>
        {compras.isSuccess && (
          <div className="text-sm tabular-nums text-muted-foreground" aria-live="polite">
            <b className="text-foreground">{validas.length}</b> {validas.length === 1 ? "compra" : "compras"} · <b className="text-foreground">{brl(totalValor)}</b>
            {totalPeso > 0 && <> · {num(totalPeso, 1)} g</>}
          </div>
        )}
      </div>
      <ResumoTeores entidadeId={entidadeId} de={de} ate={ate} />
      <div className="flex flex-wrap items-center gap-3">
        <div className="relative w-full sm:w-72">
          <Search className="pointer-events-none absolute left-2.5 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" aria-hidden />
          <Input value={busca} onChange={(e) => setBusca(e.target.value)} placeholder="Buscar cliente…" aria-label="Buscar cliente" className="pl-8" />
        </div>
        <Tabs value={modo} onValueChange={(v) => setModo(v as "data" | "cliente")}>
          <TabsList>
            <TabsTrigger value="data">Por data</TabsTrigger>
            <TabsTrigger value="cliente">Por cliente</TabsTrigger>
          </TabsList>
        </Tabs>
        {modo === "data" && (
          <Button variant="ghost" size="sm" onClick={() => setRecentesPrimeiro((r) => !r)} aria-label="Inverter a ordem por data">
            <ArrowDownUp className="mr-2 h-4 w-4" />
            {recentesPrimeiro ? "Mais recentes primeiro" : "Mais antigas primeiro"}
          </Button>
        )}
      </div>
      <div className="rounded-md border bg-background">
        {modo === "cliente" ? (
          compras.isLoading ? (
            <p className="p-4 text-center text-sm text-muted-foreground">Carregando…</p>
          ) : (
            <ComprasPorCliente
              compras={validas}
              entidadeId={entidadeId}
              de={de}
              ate={ate}
              vazio={termo ? `Nenhum cliente encontrado para “${busca.trim()}” ${frase}.` : `Nenhuma compra${VAZIO[situacao]} desta empresa ${frase}.`}
            />
          )
        ) : (
        <Table>
          <TableHeader>
            <TableRow>
              <TableHead>Data</TableHead>
              <TableHead>Cliente</TableHead>
              <TableHead>Forma</TableHead>
              <TableHead className="text-right">Peso</TableHead>
              <TableHead>Teor</TableHead>
              <TableHead className="text-right">Valor</TableHead>
              <TableHead>NF</TableHead>
              <TableHead>Leva</TableHead>
              <TableHead>Situação</TableHead>
              <TableHead>Enviado</TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {compras.isLoading && <TableRow><TableCell colSpan={10} className="text-center text-muted-foreground">Carregando…</TableCell></TableRow>}
            {!compras.isLoading && linhas.length === 0 && (
              <TableRow>
                <TableCell colSpan={10} className="text-center text-muted-foreground">
                  {termo ? `Nenhuma compra de “${busca.trim()}” ${frase}.` : `Nenhuma compra${VAZIO[situacao]} desta empresa ${frase}.`}
                </TableCell>
              </TableRow>
            )}
            {ordenadas.map((c) => (
              <TableRow key={c.id}>
                <TableCell>{fmtData(c.data)}</TableCell>
                <TableCell>
                  <div>{c.pessoa_nome}</div>
                  <div className="text-xs text-muted-foreground">{documento(c.cpf)}</div>
                </TableCell>
                <TableCell className="text-xs">{c.forma_pagamento?.replace("_", " + ").toUpperCase()}</TableCell>
                <TableCell className="whitespace-nowrap text-right tabular-nums">{c.peso_bruto_g != null ? `${num(c.peso_bruto_g, 1)} g` : "—"}</TableCell>
                <TableCell className="text-xs">
                  {/* vw_compra escreve "18k 3.7 g"; na tela, vírgula decimal */}
                  {c.situacao === "cancelada" ? (
                    <span className="text-muted-foreground">{composicaoBr(c.composicao) ?? "—"}</span>
                  ) : somenteLeitura ? (
                    composicaoBr(c.composicao) ?? <span className="text-muted-foreground">pendente</span>
                  ) : (
                    <button
                      type="button"
                      onClick={() => setTeorDe(c)}
                      className={c.composicao ? "text-left hover:underline" : "rounded border border-dashed px-1.5 py-0.5 text-amber-700 hover:bg-amber-50 dark:text-amber-400 dark:hover:bg-amber-950"}
                    >
                      {composicaoBr(c.composicao) ?? "Informar teor"}
                    </button>
                  )}
                </TableCell>
                <TableCell className="text-right font-medium">{brl(c.valor_pago)}</TableCell>
                <TableCell className="font-mono text-xs">
                  <div className="flex items-center gap-1">
                    {c.nf_entrada ?? "—"}
                    {/* Nota cancelada não tem DANFE para baixar. */}
                    {c.nf_entrada_chave && c.situacao !== "cancelada" && (
                      <Button
                        type="button"
                        variant="ghost"
                        size="icon"
                        className="h-6 w-6 text-muted-foreground hover:text-foreground"
                        aria-label="Baixar DANFE"
                        title="Baixar DANFE (PDF)"
                        disabled={danfeDe !== null}
                        onClick={() => handleDanfe(c.id!)}
                      >
                        {danfeDe === c.id ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <FileDown className="h-3.5 w-3.5" />}
                      </Button>
                    )}
                  </div>
                </TableCell>
                <TableCell className="text-xs text-muted-foreground">{c.numero_controle ? `#${c.numero_controle}` : "—"}</TableCell>
                <TableCell><SituacaoBadge situacao={c.situacao} /></TableCell>
                <TableCell className="text-xs">
                  {somenteLeitura ? (
                    <span className={c.enviado ? "font-medium text-emerald-700 dark:text-emerald-400" : "text-muted-foreground"}>{c.enviado ? "Sim" : "Não"}</span>
                  ) : (
                    <button
                      type="button"
                      onClick={() => enviado.mutate(c)}
                      disabled={enviado.isPending && enviado.variables?.id === c.id}
                      aria-pressed={!!c.enviado}
                      title={c.enviado ? "Marcar como não enviado" : "Marcar como enviado"}
                      className={c.enviado
                        ? "rounded border border-emerald-200 bg-emerald-50 px-2 py-0.5 font-medium text-emerald-800 hover:bg-emerald-100 dark:border-emerald-900 dark:bg-emerald-950 dark:text-emerald-300"
                        : "rounded border px-2 py-0.5 text-muted-foreground hover:bg-muted"}
                    >
                      {c.enviado ? "Sim" : "Não"}
                    </button>
                  )}
                </TableCell>
              </TableRow>
            ))}
          </TableBody>
        </Table>
        )}
      </div>
      <TeorDialog compra={teorDe} onOpenChange={(aberto) => !aberto && setTeorDe(null)} />
    </div>
  );
}
