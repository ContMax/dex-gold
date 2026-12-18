import { useEffect, useRef, useState } from "react";
import { Link } from "react-router-dom";
import { useMutation, useQuery } from "@tanstack/react-query";
import { AlertTriangle, CheckCircle2, FileArchive, FileDown, FileSpreadsheet, Loader2, Search } from "lucide-react";
import { toast } from "sonner";
import { supabase, type Views } from "@/integrations/supabase/client";
import { queryClient } from "@/lib/queryClient";
import { baixarDanfe } from "@/client/bling";
import { fetchAll } from "@/lib/fetchAll";
import { useEntidade } from "@/hooks/useEntidade";
import { usePeriodo } from "@/hooks/usePeriodo";
import { FiltroPeriodo } from "@/components/FiltroPeriodo";
import { brl, data as fmtData, documento, hoje, num } from "@/lib/format";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Tabs, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { cn } from "@/lib/utils";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { SituacaoBadge } from "@/components/SituacaoBadge";
import { useAuth } from "@/hooks/useAuth";
import { ResumoTeores, TeorDialog, useTeoresPeriodo, useValoresPeriodo } from "@/client/TeorCompra";
import { ComprasPorCliente } from "@/client/ComprasPorCliente";
import { marcaDaEmpresa } from "@/client/marca";
import { empresaDaMarca, rotuloEntidadeCompleto } from "@/lib/entidade";
import { linhasAurora, temDanfe, vendeParaAurora } from "@/client/aurora/linhas";
import { VerificarEnviadas } from "@/client/aurora/VerificarEnviadas";
import { estiloEnviada, LINHA_ENVIADA, MarcaEnviada } from "@/client/aurora/enviadoVisual";
import { CompradorDialog, corDaLinha, linhaEscura, linhaPintada, vendidaAAurora } from "@/client/aurora/CompradorDialog";
import { CabecalhoOrdenavel, comparar, type Ordem } from "@/client/ordenacao";
import { AnexosCompraDialog, type CompraDoDialog } from "@/client/remessa/AnexosCompraDialog";
import { HistoricoRemessas, OrganizarRemessa } from "@/client/remessa/RemessaAurora";
import { textoFaltando, usePendencias, type Pendencia } from "@/client/remessa/useRemessa";
import { AvisoCpf25k, useMarca25k } from "@/client/AvisoCpf25k";

type Compra = Views<"vw_compra">;

// to_char(2.000, 'FM999990.999') dá "2." — o ponto solto sai ("18k 2 g").
const composicaoBr = (v: string | null) => v?.replace(/(\d)\.(?!\d)/g, "$1").replace(/(\d)\.(\d)/g, "$1,$2") ?? null;

// Rascunho não entra na aba (05/11/2026): o foco são as confirmadas.
const SITUACOES = { confirmada: "Confirmadas", cancelada: "Canceladas", todas: "Todas" } as const;
type FiltroSituacao = keyof typeof SITUACOES;
// "Enviado" = já informado à Aurora (06/11/2026); desde a 9077, vendida a alguém (a Aurora ou outra empresa).
const ENVIADO = { todas: "Enviadas ou não", nao: "Não enviadas", sim: "Enviadas", aurora: "Aurora", outra: "Outra empresa" } as const;
type FiltroEnviado = keyof typeof ENVIADO;
const SITUACOES_CAB: Record<string, string> = { confirmada: "Confirmadas", cancelada: "Canceladas", todas: "Todas" };
const ENVIADO_CAB: Record<string, string> = { todas: "Todas", sim: "Sim", aurora: "Aurora", outra: "Outra empresa", nao: "Não" };

/** Filtro no cabeçalho da coluna: o nome da coluna e, fora do padrão, o valor escolhido em destaque. */
function FiltroCabecalho({ rotulo, valor, padrao, opcoes, onChange }: {
  rotulo: string; valor: string; padrao: string; opcoes: Record<string, string>; onChange: (v: string) => void;
}) {
  const ativo = valor !== padrao;
  return (
    <Select value={valor} onValueChange={onChange}>
      <SelectTrigger
        aria-label={`Filtrar ${rotulo}`}
        className={cn("h-7 w-auto gap-1 border-0 bg-transparent px-1 text-sm font-medium shadow-none focus:ring-1 focus:ring-offset-0",
          ativo ? "text-primary" : "text-muted-foreground")}
      >
        <span>{rotulo}{ativo ? `: ${opcoes[valor]}` : ""}</span>
      </SelectTrigger>
      <SelectContent>
        {Object.entries(opcoes).map(([k, t]) => <SelectItem key={k} value={k}>{t}</SelectItem>)}
      </SelectContent>
    </Select>
  );
}

type ColunaOrdem = "data" | "cliente" | "peso";

// No celular não há cabeçalho de coluna para clicar: a ordem vem de uma lista.
const ORDENS: { valor: string; rotulo: string; ordem: Ordem<ColunaOrdem> }[] = [
  { valor: "data:desc", rotulo: "Mais recentes", ordem: { coluna: "data", asc: false } },
  { valor: "data:asc", rotulo: "Mais antigas", ordem: { coluna: "data", asc: true } },
  { valor: "cliente:asc", rotulo: "Cliente A→Z", ordem: { coluna: "cliente", asc: true } },
  { valor: "cliente:desc", rotulo: "Cliente Z→A", ordem: { coluna: "cliente", asc: false } },
  { valor: "peso:desc", rotulo: "Maior peso", ordem: { coluna: "peso", asc: false } },
  { valor: "peso:asc", rotulo: "Menor peso", ordem: { coluna: "peso", asc: true } },
];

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
  // Ordem da lista por data (14/11/2026): pelo título da coluna. "Data" é a ordem de
  // chegada — a data da nota e, no mesmo dia, a hora em que entrou no sistema.
  const [ordem, setOrdem] = useState<Ordem<ColunaOrdem>>({ coluna: "data", asc: false });
  const [filtroEnviado, setFiltroEnviado] = useState<FiltroEnviado>("todas");
  // Compras marcadas na lista por data. Trocar de empresa ou período começa do zero.
  const [selecionadas, setSelecionadas] = useState<Set<string>>(new Set());
  useEffect(() => setSelecionadas(new Set()), [entidadeId, de, ate]);
  const compras = useQuery({
    queryKey: ["compras", entidadeId, de, ate],
    enabled: !!entidadeId,
    queryFn: () => fetchAll<Compra>((f, t) => {
      let q = supabase.from("vw_compra").select("*").eq("entidade_id", entidadeId).neq("situacao", "rascunho");
      if (de && ate) q = q.gte("data", de).lte("data", ate);
      return q.order("data", { ascending: false }).order("id").range(f, t);
    }),
  });
  // "Enviado" é marcado à mão (9053) com "Vendido para" (9077); a policy compra_upd deixa só admin/operador.
  const [compradorDe, setCompradorDe] = useState<Compra | null>(null);
  const marca25k = useMarca25k(entidadeId);
  const [ver25k, setVer25k] = useState<string | null>(null);

  // O PDF vem pela bling-notas e baixa direto, sem aba nova. Enquanto isso o
  // ícone gira e nenhum outro botão de DANFE responde.
  const [danfeDe, setDanfeDe] = useState<string | null>(null);
  const handleDanfe = async (compraId: string) => {
    setDanfeDe(compraId);
    try {
      await baixarDanfe(compraId);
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
    .filter((c) => filtroEnviado === "todas"
      || (filtroEnviado === "aurora" ? vendidaAAurora(c)
        : filtroEnviado === "outra" ? !!c.enviado && !vendidaAAurora(c)
        : !!c.enviado === (filtroEnviado === "sim")))
    .filter((c) => !termo || normalizar(c.pessoa_nome).includes(termo) || (termoDigitos.length > 0 && digitos(c.cpf).includes(termoDigitos)));
  const chegada = (c: Compra) => `${c.data ?? ""} ${c.created_at ?? ""}`;
  const ordenadas = [...linhas].sort((a, b) =>
    (ordem.coluna === "cliente" ? comparar(normalizar(a.pessoa_nome), normalizar(b.pessoa_nome), ordem.asc)
      : ordem.coluna === "peso" ? comparar(a.peso_ouro_g, b.peso_ouro_g, ordem.asc)
      : comparar(chegada(a), chegada(b), ordem.asc))
    || comparar(chegada(a), chegada(b), false)
    || (a.id ?? "").localeCompare(b.id ?? ""));
  // Totais sem as canceladas (é o que de fato foi comprado), a não ser que o
  // filtro peça justamente as canceladas.
  const validas = linhas.filter((c) => situacao === "cancelada" || c.situacao !== "cancelada");
  const totalValor = validas.reduce((s, c) => s + (c.valor_pago ?? 0), 0);
  // Peso = só o ouro (vw_compra.peso_ouro_g, 9074); prata e outros metais à parte (16/11/2026).
  const totalPeso = validas.reduce((s, c) => s + (c.peso_ouro_g ?? 0), 0);
  const totalFora = validas.reduce((s, c) => s + (c.peso_outros_g ?? 0), 0);

  // Alvo das ações (relatório, Aurora, planilha, DANFEs, enviado): as marcadas
  // que continuam na lista ou, sem marcação, a lista inteira — o relatório "geral".
  const marcadas = linhas.filter((c) => selecionadas.has(c.id!));
  const alvo = marcadas.length ? marcadas : linhas;
  const alvoValidas = alvo.filter((c) => situacao === "cancelada" || c.situacao !== "cancelada");
  const alvoValor = alvoValidas.reduce((s, c) => s + (c.valor_pago ?? 0), 0);
  const alvoPeso = alvoValidas.reduce((s, c) => s + (c.peso_ouro_g ?? 0), 0);
  const alvoFora = alvoValidas.reduce((s, c) => s + (c.peso_outros_g ?? 0), 0);
  // Ouro puro declarado (só ouro), a mesma conta do resumo por quilate e da remessa.
  const alvoPuro = alvoValidas.reduce((s, c) => s + (c.gramas_finas_declaradas ?? 0), 0);
  const todasMarcadas = linhas.length > 0 && marcadas.length === linhas.length;
  const cabecalhoRef = useRef<HTMLInputElement>(null);
  useEffect(() => {
    if (cabecalhoRef.current) cabecalhoRef.current.indeterminate = marcadas.length > 0 && !todasMarcadas;
  });
  const handleMarcar = (id: string) =>
    setSelecionadas((s) => {
      const n = new Set(s);
      if (!n.delete(id)) n.add(id);
      return n;
    });
  const handleMarcarTodas = () => setSelecionadas(todasMarcadas ? new Set() : new Set(linhas.map((c) => c.id!)));

  const entidadeAtual = entidades.find((e) => e.id === entidadeId);
  const nomeEmpresa = entidadeAtual ? rotuloEntidadeCompleto(entidadeAtual) : "";
  // Copiar, .xlsx e Verificar enviadas são da Aurora: só para quem vende a ela.
  const aurora = vendeParaAurora(entidadeAtual?.documento);
  const logoEmpresa = marcaDaEmpresa(empresaDaMarca(entidades, entidadeId ?? "")?.documento).logo;
  // Arquivos da remessa (9065): o que falta em cada compra do período.
  const pendencias = usePendencias(entidadeId, de, ate, aurora);
  const pendenciaDe = new Map((pendencias.data ?? []).map((p) => [p.compra_id, p]));
  const [anexosDe, setAnexosDe] = useState<CompraDoDialog | null>(null);
  // A remessa é sempre escolhida linha a linha (14/11/2026): só as marcadas e confirmadas.
  // O comprador e o metal se escolhem no diálogo (9078), que separa o que não pode ir.
  const paraRemessa = marcadas.filter((c) => c.situacao === "confirmada").map((c) => c.id!);
  const colunas = aurora ? 12 : 11;

  const marcarEnviadas = useMutation({
    mutationFn: async (ids: string[]) => {
      const { error } = await supabase.from("compra").update({ enviado: true }).in("id", ids);
      if (error) throw error;
      return ids.length;
    },
    onSuccess: (n) => {
      toast.success(n === 1 ? "1 compra marcada como enviada." : `${n} compras marcadas como enviadas.`);
      queryClient.invalidateQueries({ queryKey: ["compras"] });
    },
    onError: (e: Error) => toast.error(e.message),
  });
  // Depois de levar as selecionadas para a Aurora, oferece marcar como enviadas.
  // Em lote, só por aqui (sempre selecionadas) ou pelo "Verificar enviadas".
  const oferecerEnviado = (compras: Compra[]) => {
    const ids = compras.filter((c) => !c.enviado && c.situacao !== "cancelada").map((c) => c.id!);
    if (somenteLeitura || !ids.length) return;
    toast(ids.length === 1 ? "Marcar esta compra como enviada à Aurora?" : `Marcar as ${ids.length} compras como enviadas à Aurora?`, {
      duration: 15000,
      action: { label: "Marcar enviadas", onClick: () => marcarEnviadas.mutate(ids) },
    });
  };

  const [acao, setAcao] = useState<"pdf" | "xlsx" | "zip" | null>(null);
  const [progressoZip, setProgressoZip] = useState<[number, number] | null>(null);
  const descricaoAlvo = `${de && ate ? `Período: ${fmtData(de)} a ${fmtData(ate)}` : "Todo o período"} · ${
    marcadas.length ? `${marcadas.length} selecionada${marcadas.length === 1 ? "" : "s"}` : "todas da lista"
  }`;

  const handleRelatorioCompras = async () => {
    setAcao("pdf");
    try {
      const { baixarRelatorioCompras } = await import("@/client/relatorioCompras");
      await baixarRelatorioCompras({ compras: alvo, empresa: nomeEmpresa, logoEmpresa, descricao: descricaoAlvo, hoje: hoje() });
    } catch (e) {
      toast.error((e as Error).message);
    } finally {
      setAcao(null);
    }
  };
  const handlePlanilha = async () => {
    setAcao("xlsx");
    try {
      const { baixarPlanilhaAurora } = await import("@/client/aurora/planilhaAurora");
      await baixarPlanilhaAurora({ linhas: linhasAurora(marcadas), empresa: nomeEmpresa, hoje: hoje() });
      oferecerEnviado(marcadas);
    } catch (e) {
      toast.error((e as Error).message);
    } finally {
      setAcao(null);
    }
  };
  const comDanfe = alvo.filter(temDanfe).length;
  const handleDanfes = async () => {
    setAcao("zip");
    try {
      const { baixarDanfesZip } = await import("@/client/aurora/danfesZip");
      const { baixadas, falhas } = await baixarDanfesZip({
        compras: alvo,
        nome: `danfes-${hoje()}`,
        onProgresso: (f, t) => setProgressoZip([f, t]),
      });
      const msg = `${baixadas} DANFE${baixadas === 1 ? "" : "s"} no zip`;
      if (falhas.length) toast.warning(`${msg}; ${falhas.length} não ${falhas.length === 1 ? "veio" : "vieram"} do Bling (lista no LEIA-ME.txt).`);
      else toast.success(`${msg}.`);
    } catch (e) {
      toast.error((e as Error).message);
    } finally {
      setAcao(null);
      setProgressoZip(null);
    }
  };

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

  // Teor, DANFE e "Vendido para" aparecem na tabela e na lista do celular: uma definição só.
  // vw_compra escreve "18k 3.7 g"; na tela, vírgula decimal.
  const celulaTeor = (c: Compra) => (
    <>
    {c.situacao === "cancelada" ? (
      <span className="text-muted-foreground">{composicaoBr(c.composicao) ?? "—"}</span>
    ) : somenteLeitura ? (
      composicaoBr(c.composicao) ?? <span className="text-muted-foreground">pendente</span>
    ) : (
      <button
        type="button"
        onClick={() => setTeorDe(c)}
        className={c.composicao
          ? "alvo-toque text-left underline decoration-dotted underline-offset-2 md:no-underline md:hover:underline"
          : linhaPintada(c)
            ? linhaEscura(c)
              ? "rounded border border-dashed border-amber-200/70 px-1.5 py-0.5 text-amber-200 hover:bg-white/10"
              : "rounded border border-dashed border-amber-800/70 px-1.5 py-0.5 text-amber-900 hover:bg-black/10"
            : "rounded border border-dashed px-1.5 py-0.5 text-amber-700 hover:bg-amber-50 dark:text-amber-400 dark:hover:bg-amber-950"}
      >
        {composicaoBr(c.composicao) ?? "Informar teor"}
      </button>
    )}
    </>
  );
  // Nota cancelada não tem DANFE para baixar.
  const botaoDanfe = (c: Compra) => (
    <>
    {c.nf_entrada_chave && c.situacao !== "cancelada" && (
      <Button
        type="button"
        variant="ghost"
        size="icon"
        className="alvo-toque h-6 w-6 text-muted-foreground hover:text-foreground"
        aria-label="Baixar DANFE"
        title="Baixar DANFE (PDF)"
        disabled={danfeDe !== null}
        onClick={() => handleDanfe(c.id!)}
      >
        {danfeDe === c.id ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <FileDown className="h-3.5 w-3.5" />}
      </Button>
    )}
    </>
  );
  // Cancelada nunca é enviada à Aurora (9062): nem marca nem botão.
  const celulaEnviado = (c: Compra) => (
    <>
    {c.situacao === "cancelada" ? (
      <span className="text-muted-foreground">—</span>
    ) : somenteLeitura ? (
      vendidaAAurora(c) ? (
        <span className="inline-flex items-center gap-1.5 font-medium" title="Enviada à Aurora (Alpha Minerals)">
          <MarcaEnviada escura={linhaEscura(c)} />
        </span>
      ) : c.enviado ? (
        <span className="font-medium" title={`Vendida para ${c.comprador}`}>{c.comprador}</span>
      ) : (
        <span className="text-muted-foreground">Não</span>
      )
    ) : (
      <button
        type="button"
        onClick={() => setCompradorDe(c)}
        aria-haspopup="dialog"
        title={vendidaAAurora(c) ? "Enviada à Aurora (Alpha Minerals) — clique para mudar"
          : c.enviado ? `Vendida para ${c.comprador} — clique para mudar` : "Marcar para quem foi vendida"}
        className={cn("alvo-toque", vendidaAAurora(c)
          ? "inline-flex items-center whitespace-nowrap rounded border border-current/40 px-1.5 py-0.5 font-medium hover:bg-black/10"
          : linhaPintada(c)
            ? "max-w-[12rem] truncate rounded border border-current/40 px-2 py-0.5 text-left font-medium hover:bg-black/10"
            : c.enviado
              ? "max-w-[12rem] truncate rounded border px-2 py-0.5 text-left font-medium hover:bg-muted"
              : "rounded border px-2 py-0.5 text-muted-foreground hover:bg-muted")}
      >
        {vendidaAAurora(c) ? <MarcaEnviada escura={linhaEscura(c)} /> : c.enviado ? c.comprador : "Não"}
      </button>
    )}
    </>
  );
  const abrirAnexos = (c: Compra, p: Pendencia | undefined) =>
    setAnexosDe({ id: c.id!, data: c.data, pessoa_nome: c.pessoa_nome, nf_entrada: c.nf_entrada, tem_chave: p?.tem_chave ?? !!c.nf_entrada_chave });
  const textoVazio = termo ? `Nenhuma compra de “${busca.trim()}” ${frase}.` : `Nenhuma compra${VAZIO[situacao]} desta empresa ${frase}.`;

  return (
    <div className="flex flex-col gap-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <h1 className="titulo-pagina">Compras</h1>
        {!somenteLeitura && (
          <div className="flex w-full gap-2 sm:w-auto">
            <Button variant="outline" asChild className="flex-1 sm:flex-none"><Link to="/compras/importar">Importar NF-e</Link></Button>
            <Button asChild className="flex-1 sm:flex-none"><Link to="/compras/nova">Nova compra</Link></Button>
          </div>
        )}
      </div>
      <AvisoCpf25k key={entidadeId} entidadeId={entidadeId} ver={ver25k} onVer={setVer25k} />
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="flex flex-wrap items-start gap-3">
          <FiltroPeriodo />
          {/* Na lista por data, Situação e Enviado são filtros no cabeçalho das colunas (13/11/2026).
              No celular não há cabeçalho de coluna: os dois ficam aqui, à vista, nos dois modos. */}
          <Select value={situacao} onValueChange={(v) => setSituacao(v as FiltroSituacao)}>
            <SelectTrigger className={cn("w-[calc(50%-0.375rem)] sm:w-40", modo === "data" && "md:hidden")} aria-label="Situação"><SelectValue /></SelectTrigger>
            <SelectContent>
              {(Object.keys(SITUACOES) as FiltroSituacao[]).map((k) => <SelectItem key={k} value={k}>{SITUACOES[k]}</SelectItem>)}
            </SelectContent>
          </Select>
          {aurora && (
            <Select value={filtroEnviado} onValueChange={(v) => setFiltroEnviado(v as FiltroEnviado)}>
              <SelectTrigger className={cn("w-[calc(50%-0.375rem)] sm:w-44", modo === "data" && "md:hidden")} aria-label="Enviado à Aurora"><SelectValue /></SelectTrigger>
              <SelectContent>
                {(Object.keys(ENVIADO) as FiltroEnviado[]).map((k) => <SelectItem key={k} value={k}>{ENVIADO[k]}</SelectItem>)}
              </SelectContent>
            </Select>
          )}
          <Button variant="outline" className="w-full sm:w-auto" onClick={handleRelatorio} disabled={gerando || !teores.data?.length || !valores.data || !relDe}>
            {gerando ? <Loader2 className="mr-2 h-4 w-4 animate-spin" /> : <FileDown className="mr-2 h-4 w-4" />}
            Baixar relatório
          </Button>
        </div>
        {compras.isSuccess && (
          <div className={cn("text-sm tabular-nums text-muted-foreground", modo === "data" && linhas.length > 0 && "max-md:hidden")} aria-live="polite">
            <b className="text-foreground">{validas.length}</b> {validas.length === 1 ? "compra" : "compras"} · <b className="text-foreground">{brl(totalValor)}</b>
            {totalPeso > 0 && <> · {num(totalPeso, 1)} g de ouro</>}
            {totalFora > 0 && <> · {num(totalFora, 1)} g de prata/outros</>}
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
          <Select
            value={`${ordem.coluna}:${ordem.asc ? "asc" : "desc"}`}
            onValueChange={(v) => { const o = ORDENS.find((x) => x.valor === v); if (o) setOrdem(o.ordem); }}
          >
            <SelectTrigger className="min-w-0 flex-1 md:hidden" aria-label="Ordenar"><SelectValue /></SelectTrigger>
            <SelectContent>
              {ORDENS.map((o) => <SelectItem key={o.valor} value={o.valor}>{o.rotulo}</SelectItem>)}
            </SelectContent>
          </Select>
        )}
      </div>
      {compras.isSuccess && linhas.length > 0 && (
        <div className={cn("flex flex-wrap items-start gap-2 rounded-md border bg-muted/40 px-3 py-2",
          // Celular com compras marcadas: a barra vai para depois da lista e fica presa logo
          // acima da navegação, com o resumo numa linha — as ações ficam no polegar.
          marcadas.length > 0 && "max-md:sticky max-md:bottom-[calc(4rem+env(safe-area-inset-bottom))] max-md:z-30 max-md:order-last max-md:bg-background max-md:shadow-[0_-4px_16px_-4px_rgb(0_0_0/0.18)]")}>
          {/* Uma informação por linha (19/11/2026), com o ouro puro. */}
          <div className="mr-auto w-full text-sm tabular-nums sm:w-auto" aria-live="polite">
            <p className="flex flex-wrap items-center gap-x-2">
              <b>{marcadas.length ? `Selecionadas (${marcadas.length})` : `Todas da lista (${linhas.length})`}</b>
              {marcadas.length > 0 && <span className="text-muted-foreground md:hidden">{brl(alvoValor)} · {num(alvoPeso, 1)} g</span>}
              {marcadas.length > 0 && (
                <button type="button" className="alvo-toque ml-auto text-xs text-muted-foreground underline underline-offset-2 md:ml-0 md:no-underline md:hover:underline" onClick={() => setSelecionadas(new Set())}>
                  limpar seleção
                </button>
              )}
            </p>
            <dl className={cn("mt-1 grid grid-cols-[auto_auto] justify-start gap-x-3 gap-y-0.5", marcadas.length > 0 && "max-md:hidden")}>
              <dt className="text-muted-foreground">Valor pago</dt>
              <dd className="text-right">{brl(alvoValor)}</dd>
              <dt className="text-muted-foreground">Ouro bruto</dt>
              <dd className="text-right">{num(alvoPeso, 1)} g</dd>
              <dt className="text-muted-foreground">Ouro puro</dt>
              <dd className="text-right">{num(alvoPuro, 2)} g</dd>
              {alvoFora > 0 && <>
                <dt className="text-muted-foreground">Prata/outros</dt>
                <dd className="text-right">{num(alvoFora, 1)} g</dd>
              </>}
            </dl>
          </div>
          <Button size="sm" variant="outline" onClick={handleRelatorioCompras} disabled={acao !== null}>
            {acao === "pdf" ? <Loader2 className="mr-2 h-4 w-4 animate-spin" /> : <FileDown className="mr-2 h-4 w-4" />}
            Relatório PDF
          </Button>
          {/* O que vai para a Aurora é sempre escolhido linha a linha. */}
          {/* "Copiar para a Aurora" fica na remessa (após confirmar e no histórico, 19/11/2026). */}
          {aurora && <>
          <Button
            size="sm"
            variant="outline"
            onClick={handlePlanilha}
            disabled={acao !== null || marcadas.length === 0}
            title={marcadas.length === 0 ? "Selecione as compras que vão para a Aurora" : undefined}
          >
            {acao === "xlsx" ? <Loader2 className="mr-2 h-4 w-4 animate-spin" /> : <FileSpreadsheet className="mr-2 h-4 w-4" />}
            Planilha .xlsx
          </Button>
          </>}
          {aurora ? (
            <>
              {!somenteLeitura && (
                <OrganizarRemessa
                  entidadeId={entidadeId}
                  compras={paraRemessa}
                  empresa={nomeEmpresa}
                  logoEmpresa={logoEmpresa}
                  disabled={acao !== null}
                  onFim={() => setSelecionadas(new Set())}
                />
              )}
              <span className={cn("contents", marcadas.length > 0 && "max-md:hidden")}>
                <HistoricoRemessas entidadeId={entidadeId} empresa={nomeEmpresa} logoEmpresa={logoEmpresa} />
              </span>
            </>
          ) : (
          <Button
            size="sm"
            variant="outline"
            onClick={handleDanfes}
            disabled={acao !== null || comDanfe === 0}
            title={comDanfe === 0 ? "Nenhuma compra com NF-e para baixar" : undefined}
          >
            {acao === "zip" ? <Loader2 className="mr-2 h-4 w-4 animate-spin" /> : <FileArchive className="mr-2 h-4 w-4" />}
            {progressoZip ? `DANFEs ${progressoZip[0]} de ${progressoZip[1]}` : "DANFEs (.zip)"}
          </Button>
          )}
          {aurora && !somenteLeitura && (
            <span className={cn("contents", marcadas.length > 0 && "max-md:hidden")}><VerificarEnviadas entidadeId={entidadeId} /></span>
          )}
          {/* No toque não existe dica de botão desabilitado: o motivo fica escrito. */}
          {aurora && marcadas.length === 0 && (
            <p className="w-full text-xs text-muted-foreground md:hidden">Marque as compras para montar a planilha ou a remessa.</p>
          )}
        </div>
      )}
      <div className="rounded-md border bg-background">
        {modo === "cliente" ? (
          compras.isLoading ? (
            <p className="p-4 text-center text-sm text-muted-foreground">Carregando…</p>
          ) : (
            <ComprasPorCliente
              compras={validas}
              aurora={aurora}
              entidadeId={entidadeId}
              de={de}
              ate={ate}
              vazio={termo ? `Nenhum cliente encontrado para “${busca.trim()}” ${frase}.` : `Nenhuma compra${VAZIO[situacao]} desta empresa ${frase}.`}
            />
          )
        ) : (
        <>
        {/* Celular: cada compra é uma linha de movimento — quem e quando à esquerda, quanto
            à direita, e embaixo o que na tabela são colunas. Mesmos dados e mesmas ações. */}
        <ul className="divide-y md:hidden">
          {compras.isLoading && <li className="p-4 text-center text-sm text-muted-foreground">Carregando…</li>}
          {!compras.isLoading && linhas.length === 0 && <li className="p-4 text-center text-sm text-muted-foreground">{textoVazio}</li>}
          {linhas.length > 0 && (
            <li className="flex items-center gap-1 bg-muted/40 py-1 pl-1 pr-3 text-sm text-muted-foreground">
              <label className="flex size-11 shrink-0 cursor-pointer items-center justify-center">
                <input
                  type="checkbox"
                  className="size-5 cursor-pointer accent-foreground"
                  checked={todasMarcadas}
                  onChange={handleMarcarTodas}
                  aria-label={todasMarcadas ? "Desmarcar todas" : "Marcar todas as compras da lista"}
                />
              </label>
              {todasMarcadas ? "Desmarcar todas" : "Marcar todas"}
            </li>
          )}
          {ordenadas.map((c) => {
            const pintada = linhaPintada(c);
            const marcada = selecionadas.has(c.id!);
            const pendencia = pendenciaDe.get(c.id!);
            const faltando = pendencia?.faltando ?? ["Documento", "Balança", "Nota Fiscal", "Comprovante"];
            return (
              <li
                key={c.id}
                data-state={marcada ? "selected" : undefined}
                className={cn("flex gap-1 py-3 pl-1 pr-3 text-sm text-foreground", pintada ? "data-[state=selected]:brightness-90" : "data-[state=selected]:bg-muted")}
                style={pintada ? estiloEnviada(corDaLinha(c)) : undefined}
              >
                <label className="flex size-11 shrink-0 cursor-pointer items-center justify-center">
                  <input
                    type="checkbox"
                    className="size-5 cursor-pointer accent-foreground"
                    checked={marcada}
                    onChange={() => handleMarcar(c.id!)}
                    aria-label={`Selecionar compra de ${c.pessoa_nome ?? "cliente"} em ${fmtData(c.data)}`}
                  />
                </label>
                <div className="min-w-0 flex-1">
                  <div className="flex items-start justify-between gap-3">
                    <div className="min-w-0">
                      <p className="break-words font-medium leading-snug">{c.pessoa_nome}</p>
                      <p className="mt-0.5 text-xs tabular-nums text-muted-foreground">{fmtData(c.data)} · <span className="whitespace-nowrap">{documento(c.cpf)}</span></p>
                    </div>
                    <div className="shrink-0 text-right">
                      <p className="text-base font-semibold tabular-nums leading-snug">{brl(c.valor_pago)}</p>
                      <p className="mt-0.5 text-xs tabular-nums text-muted-foreground">{c.peso_ouro_g != null ? `${num(c.peso_ouro_g, 1)} g de ouro` : "sem peso"}</p>
                    </div>
                  </div>
                  {(c.peso_outros_g ?? 0) > 0 && (
                    <p className="mt-0.5 text-right text-xs tabular-nums text-muted-foreground">+ {num(c.peso_outros_g!, 1)} g prata/outros, fora da remessa</p>
                  )}
                  <Selo25k marca={marca25k(c)} escuro={pintada && linhaEscura(c)} onVer={setVer25k} />
                  <dl className="mt-2.5 grid grid-cols-[auto_1fr] items-center gap-x-3 gap-y-2.5 text-xs">
                    <dt className="text-muted-foreground">Teor</dt>
                    <dd className="min-w-0">{celulaTeor(c)}</dd>
                    <dt className="text-muted-foreground">NF</dt>
                    <dd className="flex min-w-0 flex-wrap items-center gap-x-2 gap-y-1">
                      <span className="font-mono">{c.nf_entrada ?? "—"}</span>
                      {botaoDanfe(c)}
                      {c.forma_pagamento && <span className="text-muted-foreground">{c.forma_pagamento.replace("_", " + ").toUpperCase()}</span>}
                      {c.numero_controle && <span className="text-muted-foreground">leva #{c.numero_controle}</span>}
                    </dd>
                    {aurora && c.situacao === "confirmada" && <>
                      <dt className="text-muted-foreground">Documentos</dt>
                      <dd className="flex min-w-0 flex-wrap items-center gap-x-2 gap-y-1">
                        <CelulaRemessa compra={c} pendencia={pendencia} carregando={pendencias.isLoading} onAbrir={(p) => abrirAnexos(c, p)} />
                        {!pendencias.isLoading && faltando.length > 0 && <span className="text-muted-foreground">{textoFaltando(faltando)}</span>}
                      </dd>
                    </>}
                    {c.situacao === "cancelada" ? <>
                      <dt className="text-muted-foreground">Situação</dt>
                      <dd><SituacaoBadge situacao={c.situacao} /></dd>
                    </> : <>
                      <dt className="text-muted-foreground">Vendido para</dt>
                      <dd className="min-w-0">{celulaEnviado(c)}</dd>
                    </>}
                  </dl>
                </div>
              </li>
            );
          })}
        </ul>
        <div className="hidden md:block">
        <Table>
          <TableHeader>
            <TableRow>
              <TableHead className="w-10 pr-0">
                <input
                  ref={cabecalhoRef}
                  type="checkbox"
                  className="h-4 w-4 cursor-pointer align-middle accent-foreground"
                  checked={todasMarcadas}
                  onChange={handleMarcarTodas}
                  disabled={linhas.length === 0}
                  aria-label={todasMarcadas ? "Desmarcar todas" : "Marcar todas as compras da lista"}
                />
              </TableHead>
              <CabecalhoOrdenavel rotulo="Data" coluna="data" ordem={ordem} onOrdenar={setOrdem} />
              <CabecalhoOrdenavel rotulo="Cliente" coluna="cliente" ordem={ordem} onOrdenar={setOrdem} ascNatural />
              <TableHead>Forma</TableHead>
              <CabecalhoOrdenavel rotulo="Peso ouro" coluna="peso" ordem={ordem} onOrdenar={setOrdem} className="text-right" direita />
              <TableHead>Teor</TableHead>
              <TableHead className="text-right">Valor</TableHead>
              <TableHead>NF</TableHead>
              <TableHead>Leva</TableHead>
              <TableHead>
                <FiltroCabecalho rotulo="Situação" valor={situacao} padrao="confirmada" opcoes={SITUACOES_CAB} onChange={(v) => setSituacao(v as FiltroSituacao)} />
              </TableHead>
              {aurora && <TableHead>Documentos</TableHead>}
              <TableHead>
                <FiltroCabecalho rotulo="Enviado" valor={filtroEnviado} padrao="todas" opcoes={ENVIADO_CAB} onChange={(v) => setFiltroEnviado(v as FiltroEnviado)} />
              </TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {compras.isLoading && <TableRow><TableCell colSpan={colunas} className="text-center text-muted-foreground">Carregando…</TableCell></TableRow>}
            {!compras.isLoading && linhas.length === 0 && (
              <TableRow>
                <TableCell colSpan={colunas} className="text-center text-muted-foreground">
                  {textoVazio}
                </TableCell>
              </TableRow>
            )}
            {ordenadas.map((c) => (
              <TableRow
                key={c.id}
                data-state={selecionadas.has(c.id!) ? "selected" : undefined}
                className={linhaPintada(c) ? `cursor-pointer ${LINHA_ENVIADA}` : "cursor-pointer"}
                style={linhaPintada(c) ? estiloEnviada(corDaLinha(c)) : undefined}
                onClick={(e) => {
                  // Botões da linha (teor, DANFE, enviado) fazem a coisa deles, não marcam.
                  if ((e.target as HTMLElement).closest("button, a, input")) return;
                  handleMarcar(c.id!);
                }}
              >
                <TableCell className="w-10 pr-0">
                  <input
                    type="checkbox"
                    className="h-4 w-4 cursor-pointer align-middle accent-foreground"
                    checked={selecionadas.has(c.id!)}
                    onChange={() => handleMarcar(c.id!)}
                    aria-label={`Selecionar compra de ${c.pessoa_nome ?? "cliente"} em ${fmtData(c.data)}`}
                  />
                </TableCell>
                <TableCell>{fmtData(c.data)}</TableCell>
                <TableCell>
                  <div>{c.pessoa_nome}</div>
                  <div className="text-xs text-muted-foreground">{documento(c.cpf)}</div>
                  <Selo25k marca={marca25k(c)} escuro={linhaPintada(c) && linhaEscura(c)} onVer={setVer25k} />
                </TableCell>
                <TableCell className="text-xs">{c.forma_pagamento?.replace("_", " + ").toUpperCase()}</TableCell>
                <TableCell className="whitespace-nowrap text-right tabular-nums">
                  {c.peso_ouro_g != null ? `${num(c.peso_ouro_g, 1)} g` : "—"}
                  {(c.peso_outros_g ?? 0) > 0 && (
                    <div className="text-xs text-muted-foreground" title="Prata e outros metais: fora do ouro e da remessa à Aurora">
                      + {num(c.peso_outros_g!, 1)} g prata/outros
                    </div>
                  )}
                </TableCell>
                <TableCell className="text-xs">{celulaTeor(c)}</TableCell>
                <TableCell className="text-right font-medium">{brl(c.valor_pago)}</TableCell>
                <TableCell className="font-mono text-xs">
                  <div className="flex items-center gap-1">
                    {c.nf_entrada ?? "—"}
                    {botaoDanfe(c)}
                  </div>
                </TableCell>
                <TableCell className="text-xs text-muted-foreground">{c.numero_controle ? `#${c.numero_controle}` : "—"}</TableCell>
                <TableCell><SituacaoBadge situacao={c.situacao} /></TableCell>
                {aurora && (
                  <TableCell className="text-xs">
                    <CelulaRemessa
                      compra={c}
                      pendencia={pendenciaDe.get(c.id!)}
                      carregando={pendencias.isLoading}
                      onAbrir={(p) => abrirAnexos(c, p)}
                    />
                  </TableCell>
                )}
                <TableCell className="text-xs">{celulaEnviado(c)}</TableCell>
              </TableRow>
            ))}
          </TableBody>
        </Table>
        </div>
        </>
        )}
      </div>
      <TeorDialog compra={teorDe} onOpenChange={(aberto) => !aberto && setTeorDe(null)} />
      <CompradorDialog compra={compradorDe} remessa={remessaDaCompra(compradorDe && pendenciaDe.get(compradorDe.id!))}
        onOpenChange={(aberto) => !aberto && setCompradorDe(null)} />
      <AnexosCompraDialog compra={anexosDe} onOpenChange={(aberto) => !aberto && setAnexosDe(null)} />
    </div>
  );
}

// CPF que já chegou a R$ 25 mil no ano: o total do ano, não o desta compra.
function Selo25k({ marca, escuro, onVer }: {
  marca: { total: number; ano: string; cpf: string } | null;
  escuro: boolean;
  onVer: (cpf: string) => void;
}) {
  if (!marca) return null;
  return (
    <button
      type="button"
      onClick={() => onVer(marca.cpf)}
      title={`Este CPF já vendeu ${brl(marca.total)} para esta empresa em ${marca.ano} — clique para ver as compras`}
      className={cn("alvo-toque mt-1 flex w-fit items-center gap-1 whitespace-nowrap rounded border px-1.5 py-0.5 text-[11px] font-medium tabular-nums hover:underline",
        escuro ? "border-amber-200/70 text-amber-200" : "border-amber-300 bg-amber-50 text-amber-800 dark:border-amber-800 dark:bg-amber-950 dark:text-amber-300")}
    >
      <AlertTriangle className="h-3 w-3" aria-hidden />
      {brl(marca.total)} em {marca.ano}
    </button>
  );
}

// Em que remessa(s) a compra está, para travar o "Vendido para" (9080).
function remessaDaCompra(p: Pendencia | null | undefined) {
  if (!p) return null;
  // Avulsa (9087): a NF inteira está nela.
  if (p.avulsa_numero != null) return { numeros: [p.avulsa_numero], comprador: p.remessa_comprador, avulsa: true };
  const numeros = [...new Set([p.remessa_ouro, p.remessa_outros, p.ultima_remessa].filter((n): n is number => n != null))].sort((a, b) => a - b);
  return numeros.length ? { numeros, comprador: p.remessa_comprador } : null;
}

// Arquivos da remessa na linha: "4/4" completa, aviso com o que falta.
function CelulaRemessa({ compra, pendencia, carregando, onAbrir }: {
  compra: Compra;
  pendencia: Pendencia | undefined;
  carregando: boolean;
  onAbrir: (p: Pendencia | undefined) => void;
}) {
  if (compra.situacao !== "confirmada") return <span className="text-muted-foreground">—</span>;
  if (carregando) return <span className="text-muted-foreground">…</span>;
  const faltando = pendencia?.faltando ?? ["Documento", "Balança", "Nota Fiscal", "Comprovante"];
  const ok = 4 - faltando.length;
  const remessa = pendencia?.ultima_remessa;
  return (
    <span className="inline-flex flex-col items-start gap-0.5">
    <button
      type="button"
      onClick={() => onAbrir(pendencia)}
      title={`${textoFaltando(faltando)} — clique para ver ou anexar os arquivos`}
      className={cn("alvo-toque", faltando.length === 0
        ? vendidaAAurora(compra)
          ? "inline-flex items-center gap-1 whitespace-nowrap rounded border border-white/40 px-1.5 py-0.5 text-white hover:bg-white/10"
          : "inline-flex items-center gap-1 whitespace-nowrap rounded border px-1.5 py-0.5 text-emerald-700 hover:bg-muted dark:text-emerald-400"
        : vendidaAAurora(compra)
          ? "inline-flex items-center gap-1 whitespace-nowrap rounded border border-dashed border-amber-200/70 px-1.5 py-0.5 text-amber-200 hover:bg-white/10"
          : "inline-flex items-center gap-1 whitespace-nowrap rounded border border-dashed px-1.5 py-0.5 text-amber-700 hover:bg-amber-50 dark:text-amber-400 dark:hover:bg-amber-950")}
    >
      {faltando.length === 0 ? <CheckCircle2 className="h-3.5 w-3.5" aria-hidden /> : <AlertTriangle className="h-3.5 w-3.5" aria-hidden />}
      <span className="tabular-nums">{ok}/4</span>
      <span className="sr-only">{textoFaltando(faltando)}</span>
    </button>
    {/* Uma compra só pode estar em uma remessa (9072): mostra em qual está. */}
    {remessa != null && (
      <span className="whitespace-nowrap text-[11px] tabular-nums text-muted-foreground"
        title={`Está na remessa nº ${remessa}${pendencia?.remessa_comprador ? ` (${pendencia.remessa_comprador})` : ""}`}>
        remessa nº {remessa}
      </span>
    )}
    {/* Avulsa (9087): quanto da NF foi. */}
    {pendencia?.avulsa_numero != null && (
      <span className="whitespace-nowrap text-[11px] tabular-nums text-muted-foreground"
        title={`Está na avulsa nº ${pendencia.avulsa_numero}${pendencia.remessa_comprador ? ` (${pendencia.remessa_comprador})` : ""}`}>
        avulsa nº {pendencia.avulsa_numero}{pendencia.avulsa_gramas != null ? ` · ${num(Number(pendencia.avulsa_gramas), 1)} g` : ""}
      </span>
    )}
    </span>
  );
}
