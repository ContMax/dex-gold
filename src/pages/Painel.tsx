import { Link } from "react-router-dom";
import { useQuery } from "@tanstack/react-query";
import { ArrowRight } from "lucide-react";
import { supabase } from "@/integrations/supabase/client";
import type { Database } from "@/integrations/supabase/types";
import { useEntidade } from "@/hooks/useEntidade";
import { usePeriodo } from "@/hooks/usePeriodo";
import { brl, data as fmtData, hoje, num } from "@/lib/format";
import { cn } from "@/lib/utils";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { FiltroPeriodo } from "@/components/FiltroPeriodo";
import { PainelPessoaFisica } from "@/client/PainelPessoaFisica";

// O Painel é o período escolhido no filtro, e só ele. Os números vêm prontos de
// fn_painel_periodo (9033): a tela não soma saldo nem título.
// Pessoa física não compra nem vende: tem tela própria (PainelPessoaFisica).
// 17/11/2026: Operação = Compras · Vendas · Resultado (vendas − compras); os
// títulos destacam o que falta (a vencer + vencido); alertas saíram do Painel
// (continuam no banco e em Compras).

type LinhaPainel = Database["public"]["Functions"]["fn_painel_periodo"]["Returns"][number];

export default function Painel() {
  const { entidades, entidadeId } = useEntidade();
  const { de, ate, rotulo, frase } = usePeriodo();
  const entidade = entidades.find((e) => e.id === entidadeId);
  const ehPF = entidade?.tipo === "pf";

  const painel = useQuery({
    queryKey: ["painel", "periodo", entidadeId, de, ate],
    enabled: !!entidadeId && !ehPF,
    queryFn: async () => {
      const { data, error } = await supabase
        .rpc("fn_painel_periodo", { p_entidade: entidadeId, p_de: de ?? undefined, p_ate: ate ?? undefined })
        .single();
      if (error) throw error;
      return data;
    },
  });

  if (ehPF) return <PainelPessoaFisica podeOperar />;

  const p = painel.data;
  const carregando = painel.isLoading;
  const v = (n: number | null | undefined) => (carregando ? "…" : brl(n ?? 0));

  return (
    <div className="space-y-8">
      <div className="flex flex-wrap items-start justify-between gap-4">
        <div>
          <h1 className="titulo-pagina">Painel</h1>
          <p className="text-sm text-muted-foreground">{entidade?.nome ?? "…"} · {rotulo}</p>
        </div>
        <FiltroPeriodo />
      </div>

      {painel.isError && <p className="text-sm text-destructive">{(painel.error as Error).message}</p>}

      <section aria-labelledby="painel-operacao" className="space-y-3">
        <h2 id="painel-operacao" className="text-lg font-semibold">Operação</h2>
        <div className="grid grid-cols-1 gap-4 md:grid-cols-3">
          <Numero titulo="Compras" valor={v(p?.compras_valor)}
            detalhe={p ? `${num(p.compras_qtd, 0)} ${p.compras_qtd === 1 ? "compra" : "compras"}${p.compras_peso_g > 0 ? ` · ${num(p.compras_peso_g, 1)} g` : ""}` : undefined}
            link={{ to: "/compras", rotulo: "Ver compras" }} />
          <Numero titulo="Vendas" valor={v(p?.vendas_valor)}
            detalhe={p ? `${num(p.vendas_qtd, 0)} ${p.vendas_qtd === 1 ? "venda" : "vendas"}` : undefined}
            link={{ to: "/vendas", rotulo: "Ver vendas" }} />
          <Resultado carregando={carregando} valor={p ? p.vendas_valor - p.compras_valor : undefined} />
        </div>
      </section>

      <section aria-labelledby="painel-titulos" className="space-y-3">
        <div className="flex flex-wrap items-baseline justify-between gap-x-4 gap-y-1">
          <h2 id="painel-titulos" className="text-lg font-semibold">Títulos que vencem {frase}</h2>
        </div>
        <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
          <Titulos titulo="A receber" verbo="Recebido" verboTotal="a receber" carregando={carregando} previsto={p?.receber_previsto} quitado={p?.receber_quitado}
            aVencer={p?.receber_a_vencer} vencido={p?.receber_vencido} qtd={p?.receber_titulos} />
          <Titulos titulo="A pagar" verbo="Pago" verboTotal="a pagar" carregando={carregando} previsto={p?.pagar_previsto} quitado={p?.pagar_quitado}
            aVencer={p?.pagar_a_vencer} vencido={p?.pagar_vencido} qtd={p?.pagar_titulos} />
        </div>
      </section>

      <section aria-labelledby="painel-caixa" className="space-y-3">
        <div className="flex flex-wrap items-baseline justify-between gap-x-4 gap-y-1">
          <h2 id="painel-caixa" className="text-lg font-semibold">Caixa {frase}</h2>
          <span className="text-xs text-muted-foreground">Dinheiro que entrou e saiu das contas desta empresa, transferências incluídas.</span>
        </div>
        <Card>
          <CardContent className="pt-6">
            {p ? <PonteCaixa p={p} /> : <p className="text-sm text-muted-foreground">Carregando…</p>}
          </CardContent>
        </Card>
      </section>

    </div>
  );
}

function Numero({ titulo, valor, detalhe, link }: { titulo: string; valor: string; detalhe?: string; link: { to: string; rotulo: string } }) {
  return (
    <Card className="flex flex-col">
      <CardHeader className="pb-2">
        <CardDescription>{titulo}</CardDescription>
        <CardTitle className="text-3xl tabular-nums">{valor}</CardTitle>
      </CardHeader>
      <CardContent className="mt-auto flex items-center justify-between gap-2 text-sm text-muted-foreground">
        <span className="tabular-nums">{detalhe ?? "…"}</span>
        <Link to={link.to} className="inline-flex shrink-0 items-center gap-1 text-xs text-foreground underline-offset-4 hover:underline">
          {link.rotulo} <ArrowRight className="size-3" aria-hidden />
        </Link>
      </CardContent>
    </Card>
  );
}

// Resultado da operação no período: vendas menos compras, os dois números já
// prontos de fn_painel_periodo.
function Resultado({ carregando, valor }: { carregando: boolean; valor: number | undefined }) {
  const n = valor ?? 0;
  const pronto = !carregando && valor != null;
  return (
    <Card className="flex flex-col">
      <CardHeader className="pb-2">
        <CardDescription>Resultado</CardDescription>
        <CardTitle className={cn("text-3xl tabular-nums", pronto && (n < 0 ? "text-rose-700" : "text-emerald-700"))}>
          {pronto ? brl(n) : "…"}
        </CardTitle>
      </CardHeader>
    </Card>
  );
}

// Previsto = quitado + a vencer + vencido. O número grande é o que falta (a vencer
// + vencido); a barra mostra a divisão. Cores (17/11/2026, pedido do usuário):
// recebido/pago verde, a vencer amarelo, vencido vermelho — na barra e no número.
function Titulos({ titulo, verbo, verboTotal, carregando, previsto, quitado, aVencer, vencido, qtd }: {
  titulo: string; verbo: string; verboTotal: string; carregando: boolean;
  previsto?: number; quitado?: number; aVencer?: number; vencido?: number; qtd?: number;
}) {
  const total = previsto ?? 0;
  const emAberto = (aVencer ?? 0) + (vencido ?? 0);
  const partes = [
    { rotulo: "A vencer", valor: aVencer, cor: "bg-amber-400", texto: "text-amber-700", destaque: false },
    { rotulo: "Vencido", valor: vencido, cor: "bg-rose-600", texto: "text-rose-700", destaque: (vencido ?? 0) > 0 },
    { rotulo: verbo, valor: quitado, cor: "bg-emerald-600", texto: "text-emerald-700", destaque: false },
  ];
  return (
    <Card>
      <CardHeader className="pb-3">
        <div className="flex items-baseline justify-between gap-2">
          <CardDescription>{titulo}</CardDescription>
          <span className="text-xs tabular-nums text-muted-foreground">{qtd == null ? "" : `${num(qtd, 0)} ${qtd === 1 ? "título" : "títulos"}`}</span>
        </div>
        <CardTitle className="text-3xl tabular-nums">{carregando ? "…" : brl(emAberto)}</CardTitle>
      </CardHeader>
      <CardContent className="space-y-3">
        {/* Na barra: quitado (verde), depois a vencer e vencido na ponta. Cada estado
            com valor cresce na proporção dele, mas nunca fica com menos de 8 px —
            R$ 450 a vencer contra R$ 431 mil pago ainda aparece como uma ponta. */}
        <div className="flex h-2.5 gap-0.5 overflow-hidden rounded-full bg-muted" role="img"
          aria-label={partes.map((l) => `${l.rotulo} ${brl(l.valor ?? 0)}`).join(", ")}>
          {[partes[2], partes[0], partes[1]].filter((l) => (l.valor ?? 0) > 0).map((l) => (
            <div key={l.rotulo} className={l.cor} style={{ flex: `${l.valor} 1 0`, minWidth: 8 }} />
          ))}
        </div>
        <dl className="space-y-1.5 text-sm">
          {partes.map((l) => (
            <div key={l.rotulo} className="flex items-center justify-between gap-2">
              <dt className="flex items-center gap-2 text-muted-foreground">
                <span className={cn("size-2 rounded-full", l.cor)} aria-hidden />{l.rotulo}
              </dt>
              <dd className={cn("tabular-nums font-medium", l.texto, l.destaque && "font-semibold")}>{carregando ? "…" : brl(l.valor ?? 0)}</dd>
            </div>
          ))}
          <div className="flex items-center justify-between gap-2 border-t pt-1.5">
            <dt className="text-muted-foreground">Total {verboTotal} no período</dt>
            <dd className="tabular-nums">{carregando ? "…" : brl(total)}</dd>
          </div>
        </dl>
        {total === 0 && !carregando && <p className="text-xs text-muted-foreground">Nenhum título vence neste período.</p>}
      </CardContent>
    </Card>
  );
}

// Saldo no início + entradas − saídas (+ contas abertas no período) = saldo no fim.
function PonteCaixa({ p }: { p: LinhaPainel }) {
  const semInicio = p.caixa_data_inicio == null; // "Todo o período": começa na abertura das contas
  const passos: { rotulo: string; valor: number; sinal?: "+" | "−"; fim?: boolean }[] = [
    semInicio
      ? { rotulo: "Abertura das contas", valor: p.saldo_inicio + p.contas_abertas }
      : { rotulo: `Saldo em ${fmtData(p.caixa_data_inicio)}`, valor: p.saldo_inicio },
    { rotulo: "Entradas", valor: p.entradas, sinal: "+" },
    { rotulo: "Saídas", valor: p.saidas, sinal: "−" },
    ...(!semInicio && p.contas_abertas !== 0 ? [{ rotulo: "Contas abertas no período", valor: p.contas_abertas, sinal: "+" as const }] : []),
    { rotulo: p.caixa_data_fim === hoje() ? `Saldo hoje, ${fmtData(p.caixa_data_fim)}` : `Saldo em ${fmtData(p.caixa_data_fim)}`, valor: p.saldo_fim, fim: true },
  ];
  return (
    <ol className="grid grid-cols-1 gap-5 sm:grid-cols-2 lg:flex lg:gap-0">
      {passos.map((s, i) => (
        <li key={s.rotulo} className={cn("lg:flex-1", i > 0 && "lg:border-l lg:pl-6", i < passos.length - 1 && "lg:pr-6", s.fim && "sm:col-span-2 lg:col-span-1")}>
          <div className="text-xs text-muted-foreground">{s.rotulo}</div>
          <div className={cn("mt-1 whitespace-nowrap tabular-nums", s.fim ? "text-2xl font-semibold" : "text-xl font-medium", s.fim && s.valor < 0 && "text-rose-700")}>
            {s.sinal && <span className="mr-1 font-normal text-muted-foreground">{s.sinal}</span>}
            {brl(s.valor)}
          </div>
        </li>
      ))}
    </ol>
  );
}
