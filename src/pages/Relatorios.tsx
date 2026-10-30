import { useMemo, useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { addMonths, endOfMonth, format, parseISO, subMonths } from "date-fns";
import { ptBR } from "date-fns/locale";
import { Bar, CartesianGrid, ComposedChart, Legend, Line, ResponsiveContainer, Tooltip, XAxis, YAxis } from "recharts";
import { Printer } from "lucide-react";
import { supabase, type Views } from "@/integrations/supabase/client";
import { fetchAll } from "@/lib/fetchAll";
import { useEntidade } from "@/hooks/useEntidade";
import { PeriodoProvider, usePeriodo, type Periodo } from "@/hooks/usePeriodo";
import { FiltroPeriodo } from "@/components/FiltroPeriodo";
import { brl, data as fmtData, hoje } from "@/lib/format";
import { cn } from "@/lib/utils";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { SituacaoBadge } from "@/components/SituacaoBadge";

type Dre = Views<"vw_dre">;
type Resultado = Views<"vw_resultado_mensal">;
type Fluxo = Views<"vw_fluxo_caixa">;
type Lanc = Views<"vw_lancamento">;

// Os números vêm prontos das views (vw_dre, vw_resultado_mensal, vw_fluxo_caixa).
// Aqui só se agrupa por mês para exibir — nenhum saldo é calculado no cliente.

/** "2026-09" → lista de meses de `de` até `ate`, inclusive. */
function mesesEntre(de: string, ate: string): string[] {
  if (!de || !ate || de > ate) return [];
  const out: string[] = [];
  for (let d = parseISO(`${de}-01`); format(d, "yyyy-MM") <= ate && out.length < 60; d = addMonths(d, 1)) {
    out.push(format(d, "yyyy-MM"));
  }
  return out;
}
const rotuloMes = (m: string) => format(parseISO(`${m}-01`), "MMM/yy", { locale: ptBR });
const mesAtual = () => format(new Date(), "yyyy-MM");
// Eixo do gráfico em forma curta ("R$ 12 mil"): o valor exato está no tooltip e na tabela.
// Com o formato cheio, o eixo tomava 90px — um quarto da largura num celular.
const brlEixo = new Intl.NumberFormat("pt-BR", { style: "currency", currency: "BRL", notation: "compact", maximumFractionDigits: 1 });
// Recuo dos cartões: menor no celular, onde a moldura já tira 16px de cada lado.
const recuo = "px-4 sm:px-6";
// Primeira coluna presa à esquerda: a tabela rola de lado no celular sem perder o mês.
const colunaPresa = "sticky left-0 z-10 bg-background";

// Período próprio da aba (não mexe no de Compras/Vendas), começando nos últimos 12 meses.
const ultimos12Meses = (): Periodo => ({ tipo: "intervalo", de: format(subMonths(new Date(), 11), "yyyy-MM-01"), ate: hoje() });

export default function Relatorios() {
  return (
    <PeriodoProvider chave="dexgold.periodo.relatorios" inicial={ultimos12Meses}>
      <PaginaRelatorios />
    </PeriodoProvider>
  );
}

function PaginaRelatorios() {
  const { entidadeId, entidades } = useEntidade();
  const { de, ate } = usePeriodo();

  // "Todo o período" não tem data inicial: começa na competência mais antiga da empresa.
  const primeira = useQuery({
    queryKey: ["relatorios_primeira_competencia", entidadeId],
    enabled: !!entidadeId && !de,
    queryFn: async () => {
      const { data, error } = await supabase.from("vw_lancamento").select("competencia").eq("entidade_id", entidadeId)
        .not("competencia", "is", null).order("competencia").limit(1);
      if (error) throw error;
      return data[0]?.competencia ?? null;
    },
  });

  // Competência é o mês inteiro: o período vira os meses que ele toca.
  const ateMes = ate ? ate.slice(0, 7) : mesAtual();
  const deMes = de ? de.slice(0, 7) : [(primeira.data ?? hoje()).slice(0, 7), ateMes].sort()[0];
  const meses = useMemo(() => mesesEntre(deMes, ateMes), [deMes, ateMes]);
  const mesParcial = !!de && !!ate && (!de.endsWith("-01") || ate !== format(endOfMonth(parseISO(ate)), "yyyy-MM-dd"));
  const entidadeNome = entidades.find((e) => e.id === entidadeId)?.nome ?? "";

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <h1 className="titulo-pagina">Relatórios{entidadeNome && ` — ${entidadeNome}`}</h1>
          <p className="text-sm text-muted-foreground">
            Período {meses.length ? `${rotuloMes(meses[0])} a ${rotuloMes(meses[meses.length - 1])}` : "—"} · emitido em {fmtData(hoje())}
          </p>
          {mesParcial && meses.length > 0 && (
            <p className="text-xs text-muted-foreground print:hidden">
              Meses inteiros: {rotuloMes(meses[0])} a {rotuloMes(meses[meses.length - 1])}. Os relatórios são por competência.
            </p>
          )}
        </div>
        <div className="flex w-full flex-col items-start gap-3 print:hidden sm:w-auto sm:flex-row">
          <FiltroPeriodo />
          <Button variant="outline" onClick={() => window.print()} className="w-full sm:w-auto"><Printer /> Imprimir / PDF</Button>
        </div>
      </div>

      {!meses.length ? (
        <p className="text-sm text-muted-foreground">Carregando…</p>
      ) : (
        <Tabs defaultValue="dre">
          <TabsList className="flex w-full print:hidden sm:inline-flex sm:w-auto">
            <TabsTrigger value="dre" className="flex-1 sm:flex-none">DRE</TabsTrigger>
            <TabsTrigger value="resultado" className="flex-1 sm:flex-none">Resultado mensal</TabsTrigger>
            <TabsTrigger value="fluxo" className="flex-1 sm:flex-none">Fluxo de caixa</TabsTrigger>
          </TabsList>
          <TabsContent value="dre"><DreTab entidadeId={entidadeId} meses={meses} /></TabsContent>
          <TabsContent value="resultado"><ResultadoTab entidadeId={entidadeId} meses={meses} /></TabsContent>
          <TabsContent value="fluxo"><FluxoTab entidadeId={entidadeId} meses={meses} /></TabsContent>
        </Tabs>
      )}
    </div>
  );
}

// ---------------------------------------------------------------------- DRE

type Linha = { codigo: string; nome: string; natureza: string; porMes: Record<string, number>; total: number };
type Detalhe = { codigo: string; nome: string; natureza: string; mes: string };

function DreTab({ entidadeId, meses }: { entidadeId: string; meses: string[] }) {
  const [detalhe, setDetalhe] = useState<Detalhe | null>(null);
  const de = `${meses[0]}-01`;
  const ate = `${meses[meses.length - 1]}-01`;

  const dre = useQuery({
    queryKey: ["dre", entidadeId, de, ate],
    enabled: !!entidadeId,
    queryFn: () =>
      fetchAll<Dre>((f, t) =>
        supabase.from("vw_dre").select("*").eq("entidade_id", entidadeId).gte("competencia", de).lte("competencia", ate)
          .order("competencia").order("categoria_codigo").order("natureza").range(f, t)),
  });

  const { receitas, despesas, totReceitas, totDespesas } = useMemo(() => {
    const mapa = new Map<string, Linha>();
    for (const r of dre.data ?? []) {
      const chave = `${r.natureza}|${r.categoria_codigo}`;
      const l = mapa.get(chave) ?? { codigo: r.categoria_codigo ?? "", nome: r.categoria_nome ?? "", natureza: r.natureza ?? "", porMes: {}, total: 0 };
      const mes = (r.competencia ?? "").slice(0, 7);
      l.porMes[mes] = (l.porMes[mes] ?? 0) + (r.valor ?? 0);
      l.total += r.valor ?? 0;
      mapa.set(chave, l);
    }
    const linhas = [...mapa.values()].sort((a, b) => a.codigo.localeCompare(b.codigo, "pt-BR", { numeric: true }));
    const soma = (ls: Linha[]) => {
      const porMes: Record<string, number> = {};
      for (const l of ls) for (const [m, v] of Object.entries(l.porMes)) porMes[m] = (porMes[m] ?? 0) + v;
      return { porMes, total: ls.reduce((s, l) => s + l.total, 0) };
    };
    const receitas = linhas.filter((l) => l.natureza === "receber");
    const despesas = linhas.filter((l) => l.natureza === "pagar");
    return { receitas, despesas, totReceitas: soma(receitas), totDespesas: soma(despesas) };
  }, [dre.data]);

  const resultado = (m?: string) =>
    m ? (totReceitas.porMes[m] ?? 0) - (totDespesas.porMes[m] ?? 0) : totReceitas.total - totDespesas.total;

  const celula = (key: string, v: number | undefined, onClick?: () => void) => (
    <TableCell key={key} className={cn("whitespace-nowrap text-right tabular-nums", onClick && v && "cursor-pointer hover:underline")} onClick={v ? onClick : undefined}>
      {v ? brl(v) : <span className="text-muted-foreground">—</span>}
    </TableCell>
  );

  const bloco = (titulo: string, ls: Linha[], tot: { porMes: Record<string, number>; total: number }) => (
    <>
      <TableRow className="bg-muted/50 font-medium">
        <TableCell className="sticky left-0 bg-muted/50">{titulo}</TableCell>
        {meses.map((m) => <TableCell key={m} className="whitespace-nowrap text-right tabular-nums">{brl(tot.porMes[m] ?? 0)}</TableCell>)}
        <TableCell className="whitespace-nowrap text-right tabular-nums">{brl(tot.total)}</TableCell>
      </TableRow>
      {ls.map((l) => (
        <TableRow key={`${l.natureza}${l.codigo}`}>
          {/* No celular a categoria quebra linha: presa à esquerda e sem quebra, ela sozinha ocupava a tela. */}
          <TableCell className="sticky left-0 min-w-[9rem] max-w-[11rem] bg-background pl-6 text-muted-foreground sm:max-w-none sm:whitespace-nowrap">{l.codigo} · {l.nome}</TableCell>
          {meses.map((m) => celula(m, l.porMes[m], () => setDetalhe({ codigo: l.codigo, nome: l.nome, natureza: l.natureza, mes: m })))}
          {celula("total", l.total)}
        </TableRow>
      ))}
    </>
  );

  return (
    <Card>
      <CardHeader className={recuo}>
        <CardTitle className="text-lg">DRE por competência</CardTitle>
        <CardDescription>
          Pelo mês a que o fato pertence, não pela data do pagamento. Transferências, aporte e retirada do sócio ficam fora — movem caixa, não são resultado. Clique num valor para ver os lançamentos.
        </CardDescription>
      </CardHeader>
      <CardContent className={recuo}>
        {dre.isLoading ? <p className="text-sm text-muted-foreground">Carregando…</p> : (
          <div className="overflow-x-auto rounded-md border">
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead className="sticky left-0 bg-background">Categoria</TableHead>
                  {meses.map((m) => <TableHead key={m} className="text-right capitalize">{rotuloMes(m)}</TableHead>)}
                  <TableHead className="text-right">Total</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {bloco("Receitas", receitas, totReceitas)}
                {bloco("Despesas", despesas, totDespesas)}
                <TableRow className="border-t-2 font-semibold">
                  <TableCell className="sticky left-0 bg-background">Resultado</TableCell>
                  {meses.map((m) => (
                    <TableCell key={m} className={cn("whitespace-nowrap text-right tabular-nums", resultado(m) < 0 && "text-rose-700")}>{brl(resultado(m))}</TableCell>
                  ))}
                  <TableCell className={cn("whitespace-nowrap text-right tabular-nums", resultado() < 0 && "text-rose-700")}>{brl(resultado())}</TableCell>
                </TableRow>
              </TableBody>
            </Table>
          </div>
        )}
      </CardContent>
      {detalhe && <DetalheDialog entidadeId={entidadeId} detalhe={detalhe} onClose={() => setDetalhe(null)} />}
    </Card>
  );
}

function DetalheDialog({ entidadeId, detalhe, onClose }: { entidadeId: string; detalhe: Detalhe; onClose: () => void }) {
  const lancs = useQuery({
    queryKey: ["dre_detalhe", entidadeId, detalhe],
    queryFn: () =>
      fetchAll<Lanc>((f, t) =>
        supabase.from("vw_lancamento").select("*").eq("entidade_id", entidadeId).eq("categoria_codigo", detalhe.codigo)
          .eq("natureza", detalhe.natureza as "pagar" | "receber").eq("competencia", `${detalhe.mes}-01`).eq("cancelado", false)
          .order("vencimento").order("id").range(f, t)),
  });
  const linhas = lancs.data ?? [];

  return (
    <Dialog open onOpenChange={(o) => !o && onClose()}>
      <DialogContent className="max-w-3xl">
        <DialogHeader>
          <DialogTitle>{detalhe.codigo} · {detalhe.nome} — <span className="capitalize">{rotuloMes(detalhe.mes)}</span></DialogTitle>
          <DialogDescription>{linhas.length} lançamento(s) · {brl(linhas.reduce((s, l) => s + (l.valor ?? 0), 0))}</DialogDescription>
        </DialogHeader>
        <div className="max-h-[60vh] overflow-y-auto rounded-md border">
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead>Descrição</TableHead>
                <TableHead>Vencimento</TableHead>
                <TableHead className="text-right">Valor</TableHead>
                <TableHead>Situação</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {lancs.isLoading && <TableRow><TableCell colSpan={4} className="text-center text-muted-foreground">Carregando…</TableCell></TableRow>}
              {linhas.map((l) => (
                <TableRow key={l.id}>
                  <TableCell>{l.descricao}{(l.parcela_total ?? 1) > 1 && <span className="text-xs text-muted-foreground"> · {l.parcela}/{l.parcela_total}</span>}</TableCell>
                  <TableCell>{fmtData(l.vencimento)}</TableCell>
                  <TableCell className="text-right tabular-nums">{brl(l.valor)}</TableCell>
                  <TableCell><SituacaoBadge situacao={l.situacao} /></TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
        </div>
      </DialogContent>
    </Dialog>
  );
}

// ---------------------------------------------------------- Resultado mensal

function ResultadoTab({ entidadeId, meses }: { entidadeId: string; meses: string[] }) {
  const de = `${meses[0]}-01`;
  const ate = `${meses[meses.length - 1]}-01`;

  const res = useQuery({
    queryKey: ["resultado_mensal", entidadeId, de, ate],
    enabled: !!entidadeId,
    queryFn: () =>
      fetchAll<Resultado>((f, t) =>
        supabase.from("vw_resultado_mensal").select("*").eq("entidade_id", entidadeId).gte("competencia", de).lte("competencia", ate)
          .order("competencia").range(f, t)),
  });

  // Mês sem lançamento não vem da view: entra como zero para o gráfico não pular.
  const serie = useMemo(() => {
    const porMes = new Map((res.data ?? []).map((r) => [(r.competencia ?? "").slice(0, 7), r]));
    let acumulado = 0;
    return meses.map((m) => {
      const r = porMes.get(m);
      const resultado = r?.resultado ?? 0;
      acumulado += resultado;
      return { mes: m, rotulo: rotuloMes(m), receitas: r?.receitas ?? 0, despesas: r?.despesas ?? 0, resultado, acumulado };
    });
  }, [res.data, meses]);

  const tot = serie.reduce((s, r) => ({ receitas: s.receitas + r.receitas, despesas: s.despesas + r.despesas }), { receitas: 0, despesas: 0 });

  return (
    <Card>
      <CardHeader className={recuo}>
        <CardTitle className="text-lg">Resultado mensal</CardTitle>
        <CardDescription>Receitas e despesas operacionais por competência — os mesmos números do DRE, mês a mês.</CardDescription>
      </CardHeader>
      <CardContent className={cn(recuo, "space-y-4")}>
        <div className="h-72">
          <ResponsiveContainer>
            <ComposedChart data={serie} margin={{ top: 8, right: 8, left: 0, bottom: 0 }}>
              <CartesianGrid vertical={false} stroke="#e5e7eb" />
              <XAxis dataKey="rotulo" tickLine={false} axisLine={false} fontSize={12} />
              <YAxis tickLine={false} axisLine={false} width={72} fontSize={12} tickFormatter={(v: number) => brlEixo.format(v)} />
              <Tooltip formatter={(v) => brl(Number(v))} />
              <Legend />
              <Bar dataKey="receitas" name="Receitas" fill="#059669" radius={[3, 3, 0, 0]} isAnimationActive={false} />
              <Bar dataKey="despesas" name="Despesas" fill="#e11d48" radius={[3, 3, 0, 0]} isAnimationActive={false} />
              <Line type="monotone" dataKey="resultado" name="Resultado" stroke="#1d4ed8" strokeWidth={2} dot={{ r: 3 }} isAnimationActive={false} />
            </ComposedChart>
          </ResponsiveContainer>
        </div>
        <div className="rounded-md border">
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead className={colunaPresa}>Mês</TableHead>
                <TableHead className="text-right">Receitas</TableHead>
                <TableHead className="text-right">Despesas</TableHead>
                <TableHead className="text-right">Resultado</TableHead>
                <TableHead className="text-right">Acumulado no período</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {serie.map((r) => (
                <TableRow key={r.mes}>
                  <TableCell className={cn(colunaPresa, "capitalize")}>{r.rotulo}</TableCell>
                  <TableCell className="whitespace-nowrap text-right tabular-nums">{brl(r.receitas)}</TableCell>
                  <TableCell className="whitespace-nowrap text-right tabular-nums">{brl(r.despesas)}</TableCell>
                  <TableCell className={cn("text-right font-medium tabular-nums", r.resultado < 0 && "text-rose-700")}>{brl(r.resultado)}</TableCell>
                  <TableCell className={cn("text-right tabular-nums", r.acumulado < 0 && "text-rose-700")}>{brl(r.acumulado)}</TableCell>
                </TableRow>
              ))}
              <TableRow className="border-t-2 font-semibold">
                <TableCell className={colunaPresa}>Total</TableCell>
                <TableCell className="text-right tabular-nums">{brl(tot.receitas)}</TableCell>
                <TableCell className="text-right tabular-nums">{brl(tot.despesas)}</TableCell>
                <TableCell className={cn("text-right tabular-nums", tot.receitas - tot.despesas < 0 && "text-rose-700")}>{brl(tot.receitas - tot.despesas)}</TableCell>
                <TableCell />
              </TableRow>
            </TableBody>
          </Table>
        </div>
      </CardContent>
    </Card>
  );
}

// ------------------------------------------------------------ Fluxo de caixa

type LinhaFluxo = { chave: string; rotulo: string; entradas: number; saidas: number; liquido: number; acumulado: number; atraso?: boolean };

/** Agrupa as linhas da view por mês. `valor` já vem com sinal: receber +, pagar −. */
function agrupar(linhas: Fluxo[], chaves: { chave: string; rotulo: string; atraso?: boolean }[], chaveDe: (f: Fluxo) => string): LinhaFluxo[] {
  const soma = new Map<string, { entradas: number; saidas: number }>();
  for (const f of linhas) {
    const k = chaveDe(f);
    const s = soma.get(k) ?? { entradas: 0, saidas: 0 };
    const v = f.valor ?? 0;
    if (v >= 0) s.entradas += v; else s.saidas += -v;
    soma.set(k, s);
  }
  let acumulado = 0;
  return chaves.map(({ chave, rotulo, atraso }) => {
    const s = soma.get(chave) ?? { entradas: 0, saidas: 0 };
    const liquido = s.entradas - s.saidas;
    acumulado += liquido;
    return { chave, rotulo, atraso, entradas: s.entradas, saidas: s.saidas, liquido, acumulado };
  });
}

const MESES_PREVISTO = 6;

// Categoria nula conta como operacional: só transferência e sócio ficam fora.
const filtrarOperacional = (ls: Fluxo[] | undefined, incluirNaoOperacional: boolean) =>
  (ls ?? []).filter((f) => incluirNaoOperacional || f.operacional !== false);

function FluxoTab({ entidadeId, meses }: { entidadeId: string; meses: string[] }) {
  const [comNaoOperacional, setComNaoOperacional] = useState(false);
  const de = `${meses[0]}-01`;
  const ateDia = format(addMonths(parseISO(`${meses[meses.length - 1]}-01`), 1), "yyyy-MM-dd");

  const realizado = useQuery({
    queryKey: ["fluxo_realizado", entidadeId, de, ateDia],
    enabled: !!entidadeId,
    queryFn: () =>
      fetchAll<Fluxo>((f, t) =>
        supabase.from("vw_fluxo_caixa").select("*").eq("entidade_id", entidadeId).eq("tipo", "realizado")
          .gte("data", de).lt("data", ateDia)
          .order("data").order("natureza").order("operacional").range(f, t)),
  });

  // Previsto é tudo que está em aberto: o vencido fica numa linha própria em vez
  // de se perder no mês original (é o que fn_projecao_caixa ainda não faz).
  const previsto = useQuery({
    queryKey: ["fluxo_previsto", entidadeId],
    enabled: !!entidadeId,
    queryFn: () =>
      fetchAll<Fluxo>((f, t) =>
        supabase.from("vw_fluxo_caixa").select("*").eq("entidade_id", entidadeId).eq("tipo", "previsto")
          .order("data").order("natureza").order("operacional").range(f, t)),
  });

  const linhasRealizado = useMemo(
    () => agrupar(filtrarOperacional(realizado.data, comNaoOperacional), meses.map((m) => ({ chave: m, rotulo: rotuloMes(m) })), (f) => (f.data ?? "").slice(0, 7)),
    [realizado.data, meses, comNaoOperacional],
  );

  const linhasPrevisto = useMemo(() => {
    const hojeIso = hoje();
    const inicio = mesAtual();
    const futuros = Array.from({ length: MESES_PREVISTO }, (_, i) => format(addMonths(parseISO(`${inicio}-01`), i), "yyyy-MM"));
    const ultimo = futuros[futuros.length - 1];
    const chaves = [
      { chave: "atraso", rotulo: "Em atraso", atraso: true },
      ...futuros.map((m) => ({ chave: m, rotulo: rotuloMes(m) })),
      { chave: "depois", rotulo: `Depois de ${rotuloMes(ultimo)}` },
    ];
    return agrupar(filtrarOperacional(previsto.data, comNaoOperacional), chaves, (f) => {
      const d = f.data ?? "";
      if (d < hojeIso) return "atraso";
      const m = d.slice(0, 7);
      return m > ultimo ? "depois" : m;
    });
  }, [previsto.data, comNaoOperacional]);

  const tabela = (titulo: string, descricao: string, linhas: LinhaFluxo[], carregando: boolean, rotuloAcumulado: string) => (
    <Card>
      <CardHeader className={recuo}>
        <CardTitle className="text-lg">{titulo}</CardTitle>
        <CardDescription>{descricao}</CardDescription>
      </CardHeader>
      <CardContent className={recuo}>
        {carregando ? <p className="text-sm text-muted-foreground">Carregando…</p> : (
          <div className="rounded-md border">
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead className={colunaPresa}>Mês</TableHead>
                  <TableHead className="text-right">Entradas</TableHead>
                  <TableHead className="text-right">Saídas</TableHead>
                  <TableHead className="text-right">Líquido</TableHead>
                  <TableHead className="text-right">{rotuloAcumulado}</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {linhas.map((l) => (
                  <TableRow key={l.chave} className={cn(l.atraso && (l.entradas || l.saidas) && "bg-amber-50")}>
                    <TableCell className={cn(colunaPresa, "whitespace-nowrap first-letter:uppercase", l.atraso && "font-medium text-amber-800", l.atraso && (l.entradas || l.saidas) && "bg-amber-50")}>{l.rotulo}</TableCell>
                    <TableCell className="whitespace-nowrap text-right tabular-nums text-emerald-700">{l.entradas ? brl(l.entradas) : <span className="text-muted-foreground">—</span>}</TableCell>
                    <TableCell className="whitespace-nowrap text-right tabular-nums text-rose-700">{l.saidas ? brl(l.saidas) : <span className="text-muted-foreground">—</span>}</TableCell>
                    <TableCell className={cn("text-right font-medium tabular-nums", l.liquido < 0 && "text-rose-700")}>{brl(l.liquido)}</TableCell>
                    <TableCell className={cn("text-right tabular-nums", l.acumulado < 0 && "text-rose-700")}>{brl(l.acumulado)}</TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          </div>
        )}
      </CardContent>
    </Card>
  );

  return (
    <div className="space-y-4">
      <label className="flex cursor-pointer items-start gap-2 py-1 text-sm print:hidden sm:items-center">
        <input type="checkbox" checked={comNaoOperacional} onChange={(e) => setComNaoOperacional(e.target.checked)} className="mt-0.5 size-4 shrink-0 accent-grafite sm:mt-0" />
        Incluir transferências entre contas/empresas e aporte/retirada do sócio
      </label>
      {tabela(
        "Realizado",
        "O dinheiro que efetivamente andou: as baixas de cada mês do período. O acumulado é a soma do período, não o saldo da conta — o saldo está no Painel.",
        linhasRealizado, realizado.isLoading, "Acumulado no período",
      )}
      {tabela(
        "Previsto",
        `Títulos em aberto pelo vencimento, a partir de hoje. O que já venceu e não foi pago aparece em "Em atraso", não no mês original.`,
        linhasPrevisto, previsto.isLoading, "Acumulado",
      )}
    </div>
  );
}
