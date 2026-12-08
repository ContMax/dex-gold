import type { CSSProperties } from "react";
import { format, parseISO } from "date-fns";
import { ptBR } from "date-fns/locale";
import { Bar, BarChart, CartesianGrid, ReferenceLine, ResponsiveContainer, Tooltip, XAxis, YAxis } from "recharts";
import type { Database } from "@/integrations/supabase/types";
import { brl, data as fmtData, hoje } from "@/lib/format";
import { cn } from "@/lib/utils";

// Peças comuns ao Dashboard (PJ) e ao painel da pessoa física.

export type Painel = Database["public"]["Functions"]["fn_painel_periodo"]["Returns"][number];
export type Ponto = Database["public"]["Functions"]["fn_painel_diario"]["Returns"][number];

export const compacto = new Intl.NumberFormat("pt-BR", { style: "currency", currency: "BRL", notation: "compact", maximumFractionDigits: 1 });
export const COR = { entrada: "#059669", saida: "#E11D48", grade: "#E5E7EB" } as const;

export function Bloco({ rotulo, valor, detalhe, className }: { rotulo: string; valor?: number; detalhe?: string; className?: string }) {
  return (
    <div className={cn("flex flex-col gap-6 p-6", className)}>
      <h2 className="text-sm font-medium text-muted-foreground">{rotulo}</h2>
      <div>
        <Numero valor={valor} />
        <p className="mt-2 text-sm tabular-nums text-muted-foreground">{detalhe ?? "…"}</p>
      </div>
    </div>
  );
}

// Valor exato no desktop; abaixo de sm, compacto para não estourar a largura.
// `exato`: nunca compacta (quando o número tem a linha inteira, como no painel da PF).
export function Numero({ valor, sinal, exato, className }: { valor?: number; sinal?: boolean; exato?: boolean; className?: string }) {
  if (valor == null) return <span className={cn("block text-3xl font-semibold leading-none lg:text-4xl", className)}>…</span>;
  const prefixo = sinal && valor > 0 ? "+ " : "";
  return (
    <span className={cn("block whitespace-nowrap text-3xl font-semibold leading-none tracking-tight tabular-nums lg:text-4xl", className)}>
      <span className="sm:hidden">{prefixo}{!exato && Math.abs(valor) >= 100_000 ? compacto.format(valor) : brl(valor)}</span>
      <span className="hidden sm:inline">{prefixo}{brl(valor)}</span>
    </span>
  );
}

// ---------------------------------------------------------------- fluxo de caixa realizado

export function Fluxo({ p, pontos, carregando, frase, className }: { p?: Painel; pontos?: Ponto[]; carregando: boolean; frase: string; className?: string }) {
  const lista = pontos ?? [];
  const mensal = lista.length > 1 && lista[0].dia.slice(8, 10) === "01" && lista[1].dia.slice(8, 10) === "01";
  const rotuloDia = (d: string) => format(parseISO(d), mensal ? "MMM" : "dd", { locale: ptBR });
  const temMovimento = lista.some((d) => d.entradas > 0 || d.saidas > 0);
  // Saída desce abaixo do zero: o gráfico lê como um extrato, entra em cima, sai embaixo.
  const barras = lista.map((d) => ({ dia: d.dia, entradas: d.entradas, saidas: -d.saidas }));
  const fim = p?.caixa_data_fim;

  return (
    <section aria-labelledby="dash-fluxo" style={{ "--atraso": "60ms" } as CSSProperties}
      className={cn("entrada-suave flex flex-col rounded-lg border bg-background p-6 shadow-sm", className)}>
      <div className="flex flex-wrap items-baseline justify-between gap-x-4 gap-y-1">
        <h2 id="dash-fluxo" className="text-lg font-semibold">Fluxo de caixa</h2>
        <span className="text-xs text-muted-foreground">{mensal ? "mês a mês" : "dia a dia"} · realizado</span>
      </div>

      <dl className="mt-5 grid grid-cols-2 gap-x-6 gap-y-4 border-b pb-5 sm:grid-cols-4">
        <Medida rotulo="Saldo no início" valor={p ? brl(p.saldo_inicio) : "…"} negativo={(p?.saldo_inicio ?? 0) < 0} />
        <Medida rotulo="Entrou" valor={p ? brl(p.entradas) : "…"} cor={COR.entrada} />
        <Medida rotulo="Saiu" valor={p ? brl(p.saidas) : "…"} cor={COR.saida} />
        <Medida rotulo={fim && fim !== hoje() ? `Saldo em ${fmtData(fim)}` : "Saldo hoje"} valor={p ? brl(p.saldo_fim) : "…"}
          negativo={(p?.saldo_fim ?? 0) < 0} forte />
      </dl>
      {p && p.contas_abertas !== 0 && (
        <p className="mt-2 text-xs text-muted-foreground">Inclui {brl(p.contas_abertas)} de saldo inicial de conta aberta no período.</p>
      )}

      <div className="mt-5 min-h-64 flex-1">
        {carregando ? (
          <div className="h-64 animate-pulse rounded-md bg-muted motion-reduce:animate-none" />
        ) : !temMovimento ? (
          <p className="flex h-64 items-center justify-center text-center text-sm text-muted-foreground">Nenhuma entrada nem saída {frase}.</p>
        ) : (
          <div className="h-64" role="img" aria-label={`Entradas e saídas ${mensal ? "por mês" : "por dia"} ${frase}`}>
            <ResponsiveContainer>
              <BarChart data={barras} stackOffset="sign" margin={{ top: 4, right: 0, left: 0, bottom: 0 }} barCategoryGap="18%">
                <CartesianGrid vertical={false} stroke={COR.grade} />
                <XAxis dataKey="dia" tickFormatter={rotuloDia} tickLine={false} axisLine={false} fontSize={11} minTickGap={12} />
                <YAxis tickFormatter={(v: number) => compacto.format(v).replace("R$", "").trim()} tickLine={false} axisLine={false} width={48} fontSize={11} />
                <ReferenceLine y={0} stroke="#94A3B8" />
                <Tooltip
                  cursor={{ fill: "rgba(42,46,48,0.06)" }}
                  formatter={(v, n) => [brl(Math.abs(Number(v))), n === "entradas" ? "Entrou" : "Saiu"]}
                  labelFormatter={(l) => format(parseISO(String(l)), mensal ? "MMMM 'de' yyyy" : "dd/MM/yyyy", { locale: ptBR })}
                  contentStyle={{ borderRadius: 8, border: "1px solid #E2E8F0", fontSize: 12 }}
                />
                <Bar dataKey="entradas" stackId="caixa" fill={COR.entrada} radius={[3, 3, 0, 0]} maxBarSize={22} isAnimationActive={false} />
                <Bar dataKey="saidas" stackId="caixa" fill={COR.saida} radius={[3, 3, 0, 0]} maxBarSize={22} isAnimationActive={false} />
              </BarChart>
            </ResponsiveContainer>
          </div>
        )}
      </div>
    </section>
  );
}

export function Medida({ rotulo, valor, cor, negativo, forte }: { rotulo: string; valor: string; cor?: string; negativo?: boolean; forte?: boolean }) {
  return (
    <div className="min-w-0">
      <dt className="flex items-center gap-1.5 text-xs text-muted-foreground">
        {cor && <span className="size-2 rounded-sm" style={{ background: cor }} aria-hidden />}
        {rotulo}
      </dt>
      {/* Dinheiro nunca é cortado com reticências: no celular o número diminui um passo e cabe inteiro. */}
      <dd className={cn("mt-1 whitespace-nowrap tabular-nums", forte ? "text-lg font-semibold sm:text-xl" : "text-base font-medium sm:text-lg", negativo && "text-rose-700")}>{valor}</dd>
    </div>
  );
}
