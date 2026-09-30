import type { CSSProperties, ReactNode } from "react";
import { Link } from "react-router-dom";
import { keepPreviousData, useQuery } from "@tanstack/react-query";
import { format, parseISO } from "date-fns";
import { ptBR } from "date-fns/locale";
import { ChevronRight } from "lucide-react";
import { Bar, BarChart, CartesianGrid, ResponsiveContainer, Tooltip, XAxis, YAxis } from "recharts";
import { supabase } from "@/integrations/supabase/client";
import { useEntidade } from "@/hooks/useEntidade";
import { usePeriodo } from "@/hooks/usePeriodo";
import { brl, data as fmtData, hoje, num } from "@/lib/format";
import { cn } from "@/lib/utils";
import { FiltroPeriodo } from "@/components/FiltroPeriodo";

// Início do login de consulta (9037): o dono abre no celular e entende em segundos
// quanto vendeu e quanto entrou no período. Os números vêm prontos do banco —
// fn_painel_periodo (9033) e fn_painel_diario (9037); a tela não soma nada.

const compacto = new Intl.NumberFormat("pt-BR", { style: "currency", currency: "BRL", notation: "compact", maximumFractionDigits: 1 });
// Até R$ 100 mil o valor inteiro cabe; acima, "R$ 460,5 mil" lê de relance e o exato vai embaixo.
const grande = (v: number) => (Math.abs(v) >= 100_000 ? compacto.format(v) : brl(v));

const COR = { vendas: "#2A2E30", entradas: "#059669" } as const;

export default function InicioDono() {
  const { entidades, entidadeId } = useEntidade();
  const { de, ate, rotulo, frase } = usePeriodo();
  const entidade = entidades.find((e) => e.id === entidadeId);

  const painel = useQuery({
    queryKey: ["painel", "periodo", entidadeId, de, ate],
    enabled: !!entidadeId,
    placeholderData: keepPreviousData,
    queryFn: async () => {
      const { data, error } = await supabase
        .rpc("fn_painel_periodo", { p_entidade: entidadeId, p_de: de ?? undefined, p_ate: ate ?? undefined })
        .single();
      if (error) throw error;
      return data;
    },
  });

  const serie = useQuery({
    queryKey: ["painel", "diario", entidadeId, de, ate],
    enabled: !!entidadeId,
    placeholderData: keepPreviousData,
    queryFn: async () => {
      const { data, error } = await supabase.rpc("fn_painel_diario", { p_entidade: entidadeId, p_de: de ?? undefined, p_ate: ate ?? undefined });
      if (error) throw error;
      return data;
    },
  });

  const p = painel.data;
  const atualizando = (painel.isFetching && painel.isPlaceholderData) || (serie.isFetching && serie.isPlaceholderData);
  const pontos = serie.data ?? [];
  const mensal = pontos.length > 1 && pontos[1].dia.slice(8, 10) === "01" && pontos[0].dia.slice(8, 10) === "01";
  const rotuloDia = (d: string) => format(parseISO(d), mensal ? "MMM" : "dd", { locale: ptBR });
  const temMovimento = pontos.some((d) => d.vendas > 0 || d.entradas > 0);
  const aReceberAberto = p ? p.receber_a_vencer + p.receber_vencido : 0;
  const saldoData = p?.caixa_data_fim;

  return (
    <div className="mx-auto max-w-3xl space-y-6">
      <header className="flex flex-col gap-3 sm:flex-row sm:items-start sm:justify-between">
        <div>
          <h1 className="titulo-pagina">Início</h1>
          <p className="text-sm text-muted-foreground">{entidade?.nome ?? "…"} · {rotulo}</p>
        </div>
        <FiltroPeriodo />
      </header>

      {painel.isError && <p className="text-sm text-destructive">{(painel.error as Error).message}</p>}

      <div className={cn("numeros space-y-6", atualizando && "atualizando")} aria-busy={atualizando}>
        {/* As duas perguntas do dono */}
        <section aria-label="Resumo do período" className="grid grid-cols-2 gap-3">
          <Destaque atraso={0} rotulo="Vendeu" valor={p?.vendas_valor} exato={p ? brl(p.vendas_valor) : undefined}
            detalhe={p ? `${num(p.vendas_qtd, 0)} ${p.vendas_qtd === 1 ? "venda" : "vendas"}` : undefined} to="/vendas" escuro />
          <Destaque atraso={40} rotulo="Entrou" valor={p?.entradas} exato={p ? brl(p.entradas) : undefined}
            detalhe="no caixa" to="/lancamentos" />
        </section>

        {/* O resto, em lista de leitura rápida */}
        <section aria-label="Situação" className="entrada-suave overflow-hidden rounded-lg border bg-background" style={{ "--atraso": "80ms" } as CSSProperties}>
          <Linha rotulo="A receber" valor={p ? brl(aReceberAberto) : "…"} to="/lancamentos"
            abaixo={p && p.receber_vencido > 0
              ? <span className="font-medium text-amber-800">{brl(p.receber_vencido)} vencido</span>
              : p ? <span>nada vencido</span> : null} />
          <Linha rotulo="Compras" valor={p ? brl(p.compras_valor) : "…"}
            abaixo={p ? <span>{num(p.compras_qtd, 0)} {p.compras_qtd === 1 ? "compra" : "compras"}{p.compras_peso_g > 0 ? ` · ${num(p.compras_peso_g, 1)} g` : ""}</span> : null} />
          <Linha rotulo="Saldo em conta" valor={p ? brl(p.saldo_fim) : "…"} negativo={(p?.saldo_fim ?? 0) < 0}
            abaixo={saldoData ? <span>{saldoData === hoje() ? "hoje" : `em ${fmtData(saldoData)}`}</span> : null} />
        </section>

        {/* Dia a dia */}
        <section aria-labelledby="inicio-grafico" className="entrada-suave rounded-lg border bg-background p-4" style={{ "--atraso": "120ms" } as CSSProperties}>
          <div className="mb-3 flex flex-wrap items-baseline justify-between gap-x-4 gap-y-1">
            <h2 id="inicio-grafico" className="font-semibold">{mensal ? "Mês a mês" : "Dia a dia"}</h2>
            <div className="flex gap-4 text-xs text-muted-foreground">
              <Legenda cor={COR.vendas}>Vendeu</Legenda>
              <Legenda cor={COR.entradas}>Entrou</Legenda>
            </div>
          </div>
          {serie.isLoading ? (
            <div className="h-56 animate-pulse rounded-md bg-muted motion-reduce:animate-none" />
          ) : !temMovimento ? (
            <p className="flex h-40 items-center justify-center text-center text-sm text-muted-foreground">Nenhuma venda nem entrada {frase}.</p>
          ) : (
            <div className="h-56" role="img" aria-label={`Vendas e entradas ${mensal ? "por mês" : "por dia"} ${frase}`}>
              <ResponsiveContainer>
                <BarChart data={pontos} margin={{ top: 4, right: 0, left: 0, bottom: 0 }} barGap={1} barCategoryGap="12%">
                  <CartesianGrid vertical={false} stroke="#E5E7EB" />
                  <XAxis dataKey="dia" tickFormatter={rotuloDia} tickLine={false} axisLine={false} fontSize={11} minTickGap={12} />
                  <YAxis tickFormatter={(v: number) => compacto.format(v).replace("R$", "").trim()} tickLine={false} axisLine={false} width={44} fontSize={11} />
                  <Tooltip
                    cursor={{ fill: "rgba(42,46,48,0.06)" }}
                    formatter={(v, n) => [brl(Number(v)), n === "vendas" ? "Vendeu" : "Entrou"]}
                    labelFormatter={(l) => format(parseISO(String(l)), mensal ? "MMMM 'de' yyyy" : "dd/MM/yyyy", { locale: ptBR })}
                    contentStyle={{ borderRadius: 8, border: "1px solid #E2E8F0", fontSize: 12 }}
                  />
                  <Bar dataKey="vendas" fill={COR.vendas} radius={[3, 3, 0, 0]} maxBarSize={18} isAnimationActive={false} />
                  <Bar dataKey="entradas" fill={COR.entradas} radius={[3, 3, 0, 0]} maxBarSize={18} isAnimationActive={false} />
                </BarChart>
              </ResponsiveContainer>
            </div>
          )}
        </section>
      </div>

      <nav aria-label="Ver detalhes" className="entrada-suave grid grid-cols-3 gap-2 text-center text-sm" style={{ "--atraso": "160ms" } as CSSProperties}>
        {[{ to: "/vendas", l: "Vendas" }, { to: "/lancamentos", l: "Pagar / Receber" }, { to: "/relatorios", l: "Relatórios" }].map((x) => (
          <Link key={x.to} to={x.to} className="pressionavel flex min-h-11 items-center justify-center rounded-md border bg-background px-2 font-medium">{x.l}</Link>
        ))}
      </nav>
    </div>
  );
}

function Destaque({ rotulo, valor, exato, detalhe, to, escuro, atraso }: {
  rotulo: string; valor?: number; exato?: string; detalhe?: string; to: string; escuro?: boolean; atraso: number;
}) {
  return (
    <Link to={to} style={{ "--atraso": `${atraso}ms` } as CSSProperties}
      className={cn("entrada-suave pressionavel group flex min-h-32 flex-col justify-between rounded-lg border p-4",
        escuro ? "border-grafite bg-grafite text-white" : "bg-background")}>
      <span className={cn("flex items-center justify-between text-sm", escuro ? "text-[#B8BDC0]" : "text-muted-foreground")}>
        {rotulo}
        <ChevronRight className="size-4 opacity-60" aria-hidden />
      </span>
      <span>
        <span className="block whitespace-nowrap text-2xl font-semibold leading-tight tracking-tight tabular-nums sm:text-4xl">
          {valor == null ? "…" : grande(valor)}
        </span>
        <span className={cn("mt-1 block truncate text-xs tabular-nums", escuro ? "text-[#B8BDC0]" : "text-muted-foreground")}>
          {valor != null && Math.abs(valor) >= 100_000 ? `${exato} · ` : ""}{detalhe ?? ""}
        </span>
      </span>
    </Link>
  );
}

function Linha({ rotulo, valor, abaixo, to, negativo }: { rotulo: string; valor: string; abaixo?: ReactNode; to?: string; negativo?: boolean }) {
  const corpo = (
    <>
      <span className="min-w-0">
        <span className="block text-sm text-muted-foreground">{rotulo}</span>
        <span className="block text-xs text-muted-foreground">{abaixo}</span>
      </span>
      <span className="flex items-center gap-1">
        <span className={cn("whitespace-nowrap text-lg font-semibold tabular-nums", negativo && "text-rose-700")}>{valor}</span>
        {to && <ChevronRight className="size-4 text-muted-foreground" aria-hidden />}
      </span>
    </>
  );
  const cls = "flex min-h-16 items-center justify-between gap-3 border-b px-4 py-3 last:border-b-0";
  return to
    ? <Link to={to} className={cn(cls, "pressionavel [@media(hover:hover)]:hover:bg-muted/60")}>{corpo}</Link>
    : <div className={cls}>{corpo}</div>;
}

function Legenda({ cor, children }: { cor: string; children: ReactNode }) {
  return (
    <span className="flex items-center gap-1.5">
      <span className="size-2.5 rounded-sm" style={{ background: cor }} aria-hidden />
      {children}
    </span>
  );
}
