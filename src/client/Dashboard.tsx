import type { CSSProperties } from "react";
import { keepPreviousData, useQuery } from "@tanstack/react-query";
import { addDays, format, parseISO } from "date-fns";
import { ptBR } from "date-fns/locale";
import { Bar, BarChart, CartesianGrid, ReferenceLine, ResponsiveContainer, Tooltip, XAxis, YAxis } from "recharts";
import { supabase, type Views } from "@/integrations/supabase/client";
import type { Database } from "@/integrations/supabase/types";
import { fetchAll } from "@/lib/fetchAll";
import { useEntidade } from "@/hooks/useEntidade";
import { usePeriodo } from "@/hooks/usePeriodo";
import { ResumoTeores } from "@/client/TeorCompra";
import { brl, data as fmtData, hoje, num } from "@/lib/format";
import { cn } from "@/lib/utils";
import { FiltroPeriodo } from "@/components/FiltroPeriodo";

// Dashboard do login operador (só leitura, 9039): uma página só, feita para o desktop.
// Primeiro compra, venda e a diferença; depois o que falta receber e o caixa — o que
// já passou e o que vem. Os números vêm prontos do banco: fn_painel_periodo (9033),
// fn_painel_diario (9037) e vw_lancamento. A tela não calcula saldo.

type Titulo = Views<"vw_lancamento">;
type Painel = Database["public"]["Functions"]["fn_painel_periodo"]["Returns"][number];
type Ponto = Database["public"]["Functions"]["fn_painel_diario"]["Returns"][number];

const compacto = new Intl.NumberFormat("pt-BR", { style: "currency", currency: "BRL", notation: "compact", maximumFractionDigits: 1 });
const pct = new Intl.NumberFormat("pt-BR", { style: "percent", minimumFractionDigits: 1, maximumFractionDigits: 1 });
const COR = { entrada: "#059669", saida: "#E11D48", grade: "#E5E7EB" } as const;
const DIAS_PREVISTO = 30;

export default function Dashboard() {
  const { entidades, entidadeId } = useEntidade();
  const { de, ate, rotulo, frase } = usePeriodo();
  const entidade = entidades.find((e) => e.id === entidadeId);
  const hojeIso = hoje();
  const limitePrevisto = format(addDays(parseISO(hojeIso), DIAS_PREVISTO), "yyyy-MM-dd");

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

  // Previsto: títulos operacionais com saldo que vencem de hoje até daqui a 30 dias.
  const previsto = useQuery({
    queryKey: ["painel", "previsto", entidadeId, hojeIso],
    enabled: !!entidadeId,
    placeholderData: keepPreviousData,
    queryFn: () => fetchAll<Titulo>((f, t) =>
      supabase.from("vw_lancamento").select("*")
        .eq("entidade_id", entidadeId).eq("cancelado", false).not("operacional", "is", false)
        .gt("saldo", 0).gte("vencimento", hojeIso).lte("vencimento", limitePrevisto)
        .order("vencimento").order("id").range(f, t)),
  });

  const p = painel.data;
  const atualizando = (painel.isFetching && painel.isPlaceholderData) || (serie.isFetching && serie.isPlaceholderData);

  return (
    <div className="space-y-6">
      <header className="flex flex-col gap-3 sm:flex-row sm:items-end sm:justify-between">
        <div>
          <h1 className="titulo-pagina">Dashboard</h1>
          <p className="mt-1 text-sm text-muted-foreground">{entidade?.nome ?? "…"} · {rotulo}</p>
        </div>
        <FiltroPeriodo />
      </header>

      {painel.isError && <p role="alert" className="text-sm text-destructive">{(painel.error as Error).message}</p>}

      <div className={cn("numeros space-y-6", atualizando && "atualizando")} aria-busy={atualizando}>
        <Resultado p={p} frase={frase} />

        <section aria-labelledby="dash-teor" className="space-y-3">
          <h2 id="dash-teor" className="text-sm font-medium text-muted-foreground">Ouro comprado por teor</h2>
          <ResumoTeores entidadeId={entidadeId} de={de} ate={ate} />
        </section>

        <div className="grid gap-6 lg:grid-cols-12">
          <Fluxo p={p} pontos={serie.data} carregando={serie.isLoading} frase={frase} className="lg:col-span-8" />
          <AReceber p={p} frase={frase} className="lg:col-span-4" />
        </div>

        <Previsto titulos={previsto.data} carregando={previsto.isLoading} erro={previsto.error as Error | null} />
      </div>
    </div>
  );
}


// ---------------------------------------------------------------- compra · venda · diferença

function Resultado({ p, frase }: { p?: Painel; frase: string }) {
  const diferenca = p ? p.vendas_valor - p.compras_valor : undefined;
  const margem = p && p.vendas_valor > 0 ? (diferenca ?? 0) / p.vendas_valor : null;
  const vazio = p && p.compras_qtd === 0 && p.vendas_qtd === 0;

  return (
    <section aria-label="Compra, venda e diferença" style={{ "--atraso": "0ms" } as CSSProperties}
      className="entrada-suave grid overflow-hidden rounded-lg border bg-background shadow-sm md:grid-cols-3">
      <Bloco rotulo="Compra" valor={p?.compras_valor}
        detalhe={p ? `${num(p.compras_qtd, 0)} ${p.compras_qtd === 1 ? "compra" : "compras"}${p.compras_peso_g > 0 ? ` · ${num(p.compras_peso_g, 1)} g` : ""}` : undefined} />
      <Bloco rotulo="Venda" valor={p?.vendas_valor} className="border-t md:border-l md:border-t-0"
        detalhe={p ? `${num(p.vendas_qtd, 0)} ${p.vendas_qtd === 1 ? "venda" : "vendas"}` : undefined} />
      <div className="flex flex-col gap-6 bg-grafite p-6 text-white">
        <div className="flex items-baseline justify-between gap-3">
          <h2 className="text-sm font-medium text-[#B8BDC0]">Diferença</h2>
          <span className="text-xs text-[#B8BDC0]">venda − compra</span>
        </div>
        <div>
          <Numero valor={diferenca} sinal />
          <p className="mt-2 text-sm tabular-nums text-[#B8BDC0]">
            {vazio ? `Nenhuma compra nem venda ${frase}.`
              : margem == null ? (p ? "Sem venda no período" : "…")
              : <><span className={cn("font-semibold", (diferenca ?? 0) < 0 ? "text-rose-300" : "text-emerald-300")}>{pct.format(margem)}</span> sobre a venda</>}
          </p>
        </div>
        <Proporcao compra={p?.compras_valor ?? 0} venda={p?.vendas_valor ?? 0} />
      </div>
    </section>
  );
}

function Bloco({ rotulo, valor, detalhe, className }: { rotulo: string; valor?: number; detalhe?: string; className?: string }) {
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
function Numero({ valor, sinal }: { valor?: number; sinal?: boolean }) {
  if (valor == null) return <span className="block text-4xl font-semibold leading-none">…</span>;
  const prefixo = sinal && valor > 0 ? "+ " : "";
  return (
    <span className="block whitespace-nowrap text-3xl font-semibold leading-none tracking-tight tabular-nums lg:text-4xl">
      <span className="sm:hidden">{prefixo}{Math.abs(valor) >= 100_000 ? compacto.format(valor) : brl(valor)}</span>
      <span className="hidden sm:inline">{prefixo}{brl(valor)}</span>
    </span>
  );
}

// Quanto da venda a compra consumiu: a barra cheia é a venda; o trecho claro, a compra.
function Proporcao({ compra, venda }: { compra: number; venda: number }) {
  const maior = Math.max(compra, venda);
  if (maior <= 0) return <div className="mt-auto h-1.5 rounded-full bg-white/10" aria-hidden />;
  return (
    <div className="mt-auto space-y-1.5" aria-hidden>
      <div className="relative h-1.5 overflow-hidden rounded-full bg-white/10">
        <div className="absolute inset-y-0 left-0 rounded-full bg-[#C2A565]" style={{ width: `${(venda / maior) * 100}%` }} />
        <div className="absolute inset-y-0 left-0 rounded-full bg-white/70" style={{ width: `${(compra / maior) * 100}%` }} />
      </div>
      <div className="flex justify-between text-[11px] text-[#B8BDC0]">
        <span className="flex items-center gap-1.5"><span className="size-2 rounded-full bg-white/70" />compra</span>
        <span className="flex items-center gap-1.5"><span className="size-2 rounded-full bg-[#C2A565]" />venda</span>
      </div>
    </div>
  );
}

// ---------------------------------------------------------------- fluxo de caixa realizado

function Fluxo({ p, pontos, carregando, frase, className }: { p?: Painel; pontos?: Ponto[]; carregando: boolean; frase: string; className?: string }) {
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

function Medida({ rotulo, valor, cor, negativo, forte }: { rotulo: string; valor: string; cor?: string; negativo?: boolean; forte?: boolean }) {
  return (
    <div className="min-w-0">
      <dt className="flex items-center gap-1.5 text-xs text-muted-foreground">
        {cor && <span className="size-2 rounded-sm" style={{ background: cor }} aria-hidden />}
        {rotulo}
      </dt>
      <dd className={cn("mt-1 truncate tabular-nums", forte ? "text-xl font-semibold" : "text-lg font-medium", negativo && "text-rose-700")}>{valor}</dd>
    </div>
  );
}

// ---------------------------------------------------------------- a receber

function AReceber({ p, frase, className }: { p?: Painel; frase: string; className?: string }) {
  const aberto = p ? p.receber_a_vencer + p.receber_vencido : 0;
  const total = p?.receber_previsto ?? 0;
  const fatia = (v: number) => (total > 0 ? `${(v / total) * 100}%` : "0%");

  return (
    <section aria-labelledby="dash-receber" style={{ "--atraso": "100ms" } as CSSProperties}
      className={cn("entrada-suave flex flex-col rounded-lg border bg-background p-6 shadow-sm", className)}>
      <div className="flex flex-wrap items-baseline justify-between gap-x-4 gap-y-1">
        <h2 id="dash-receber" className="text-lg font-semibold">A receber</h2>
        <span className="text-xs text-muted-foreground">vendido e ainda sem baixa</span>
      </div>

      <div className="mt-5">
        <span className="block whitespace-nowrap text-3xl font-semibold leading-none tracking-tight tabular-nums">{p ? brl(aberto) : "…"}</span>
        <p className="mt-2 text-sm text-muted-foreground">
          {p ? (p.receber_titulos === 0 ? `Nenhum título vencendo ${frase}.` : `em aberto, de ${brl(total)} com vencimento ${frase}`) : "…"}
        </p>
      </div>

      {total > 0 && (
        <div className="mt-5 flex h-2 overflow-hidden rounded-full bg-muted" aria-hidden>
          <div className="bg-emerald-600" style={{ width: fatia(p?.receber_quitado ?? 0) }} />
          <div className="bg-slate-400" style={{ width: fatia(p?.receber_a_vencer ?? 0) }} />
          <div className="bg-amber-500" style={{ width: fatia(p?.receber_vencido ?? 0) }} />
        </div>
      )}

      <dl className="mt-5 divide-y border-t text-sm">
        <LinhaReceber cor="bg-emerald-600" rotulo="Já recebido" valor={p?.receber_quitado} />
        <LinhaReceber cor="bg-slate-400" rotulo="A vencer" valor={p?.receber_a_vencer} />
        <LinhaReceber cor="bg-amber-500" rotulo="Vencido" valor={p?.receber_vencido} alerta={(p?.receber_vencido ?? 0) > 0} />
      </dl>
    </section>
  );
}

function LinhaReceber({ cor, rotulo, valor, alerta }: { cor: string; rotulo: string; valor?: number; alerta?: boolean }) {
  return (
    <div className="flex items-center justify-between gap-3 py-3">
      <dt className="flex items-center gap-2 text-muted-foreground">
        <span className={cn("size-2 rounded-full", cor)} aria-hidden />
        {rotulo}
      </dt>
      <dd className={cn("whitespace-nowrap font-semibold tabular-nums", alerta && "text-amber-800")}>{valor == null ? "…" : brl(valor)}</dd>
    </div>
  );
}

// ---------------------------------------------------------------- previsto

const MAX_LINHAS = 10;

function Previsto({ titulos, carregando, erro }: { titulos?: Titulo[]; carregando: boolean; erro: Error | null }) {
  const lista = titulos ?? [];
  const receber = lista.filter((t) => t.natureza === "receber").reduce((s, t) => s + (t.saldo ?? 0), 0);
  const pagar = lista.filter((t) => t.natureza === "pagar").reduce((s, t) => s + (t.saldo ?? 0), 0);
  const liquido = receber - pagar;
  const resto = lista.length - MAX_LINHAS;

  return (
    <section aria-labelledby="dash-previsto" style={{ "--atraso": "140ms" } as CSSProperties}
      className="entrada-suave rounded-lg border bg-background shadow-sm">
      <div className="flex flex-col gap-5 border-b p-6 lg:flex-row lg:items-end lg:justify-between">
        <div>
          <h2 id="dash-previsto" className="text-lg font-semibold">Previsto · próximos {DIAS_PREVISTO} dias</h2>
          <p className="mt-1 text-sm text-muted-foreground">Títulos em aberto que vencem de hoje até {fmtData(format(addDays(new Date(), DIAS_PREVISTO), "yyyy-MM-dd"))}.</p>
        </div>
        <dl className="grid gap-4 sm:grid-cols-3 sm:gap-6 lg:gap-10">
          <Medida rotulo="Entra" valor={carregando ? "…" : brl(receber)} cor={COR.entrada} />
          <Medida rotulo="Sai" valor={carregando ? "…" : brl(pagar)} cor={COR.saida} />
          <Medida rotulo="Líquido" valor={carregando ? "…" : brl(liquido)} negativo={liquido < 0} forte />
        </dl>
      </div>

      {erro ? (
        <p role="alert" className="p-6 text-sm text-destructive">{erro.message}</p>
      ) : carregando ? (
        <div className="m-6 h-40 animate-pulse rounded-md bg-muted motion-reduce:animate-none" />
      ) : lista.length === 0 ? (
        <p className="p-6 text-center text-sm text-muted-foreground">Nada a receber nem a pagar nos próximos {DIAS_PREVISTO} dias.</p>
      ) : (
        <div className="overflow-x-auto">
          <table className="w-full text-sm">
            <thead>
              <tr className="border-b text-left text-muted-foreground">
                <th scope="col" className="py-2 pl-4 pr-3 font-medium sm:px-6"><span className="sm:hidden">Vence</span><span className="hidden sm:inline">Vencimento</span></th>
                <th scope="col" className="px-3 py-2 font-medium">Descrição</th>
                <th scope="col" className="hidden px-3 py-2 font-medium md:table-cell">Categoria</th>
                <th scope="col" className="hidden px-3 py-2 font-medium sm:table-cell">Tipo</th>
                <th scope="col" className="py-2 pl-3 pr-4 text-right font-medium sm:px-6">Valor</th>
              </tr>
            </thead>
            <tbody>
              {lista.slice(0, MAX_LINHAS).map((t) => (
                <Linha key={t.id} t={t} />
              ))}
            </tbody>
          </table>
          {resto > 0 && <p className="border-t px-6 py-3 text-xs text-muted-foreground">e mais {resto} {resto === 1 ? "título" : "títulos"} no período.</p>}
        </div>
      )}
    </section>
  );
}

function Linha({ t }: { t: Titulo }) {
  const entra = t.natureza === "receber";
  const venc = t.vencimento ? parseISO(t.vencimento) : null;
  const quando = t.vencimento === hoje() ? "hoje"
    : venc ? <>{format(venc, "dd/MM")}<span className="hidden sm:inline"> · {format(venc, "EEEEEE", { locale: ptBR })}</span></> : "—";
  return (
    <tr className="border-b last:border-b-0 hover:bg-muted/60">
      <td className="whitespace-nowrap py-2 pl-4 pr-3 tabular-nums sm:px-6">{quando}</td>
      <td className="px-3 py-2" title={t.descricao ?? undefined}>
        <span className="block max-w-[7.5rem] truncate sm:max-w-[24rem]">
          {t.descricao ?? "—"}
          {t.parcela_total && t.parcela_total > 1 ? <span className="ml-1 text-muted-foreground">{t.parcela}/{t.parcela_total}</span> : null}
        </span>
      </td>
      <td className="hidden max-w-[14rem] truncate px-3 py-2 text-muted-foreground md:table-cell">{t.categoria_nome ?? "—"}</td>
      <td className="hidden whitespace-nowrap px-3 py-2 sm:table-cell"><Tipo entra={entra} /></td>
      <td className={cn("whitespace-nowrap py-2 pl-3 pr-4 text-right sm:px-6 font-medium tabular-nums", !entra && "text-rose-700")}>
        {entra ? "" : "− "}{brl(t.saldo)}
      </td>
    </tr>
  );
}

function Tipo({ entra }: { entra: boolean }) {
  return (
    <span className="flex items-center gap-1.5 text-muted-foreground">
      <span className="size-2 rounded-sm" style={{ background: entra ? COR.entrada : COR.saida }} aria-hidden />
      {entra ? "Receber" : "Pagar"}
    </span>
  );
}
