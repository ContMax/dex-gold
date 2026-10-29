import { useState } from "react";
import { Link } from "react-router-dom";
import { useQuery, useMutation } from "@tanstack/react-query";
import { toast } from "sonner";
import { ArrowRight } from "lucide-react";
import { supabase, type Tables } from "@/integrations/supabase/client";
import type { Database } from "@/integrations/supabase/types";
import { useEntidade } from "@/hooks/useEntidade";
import { useAuth } from "@/hooks/useAuth";
import { usePeriodo } from "@/hooks/usePeriodo";
import { fetchAll } from "@/lib/fetchAll";
import { invalidarFinanceiro } from "@/lib/queryClient";
import { brl, data as fmtData, hoje, num } from "@/lib/format";
import { cn } from "@/lib/utils";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Textarea } from "@/components/ui/textarea";
import { Dialog, DialogContent, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { SituacaoBadge } from "@/components/SituacaoBadge";
import { FiltroPeriodo } from "@/components/FiltroPeriodo";
import { PainelPessoaFisica } from "@/client/PainelPessoaFisica";

// O Painel é o período escolhido no filtro, e só ele. Os números vêm prontos de
// fn_painel_periodo (9033): a tela não soma saldo nem título.
// Pessoa física não compra nem vende: tem tela própria (PainelPessoaFisica).

type LinhaPainel = Database["public"]["Functions"]["fn_painel_periodo"]["Returns"][number];
type Alerta = Tables<"alerta"> & { compra: { data: string } | null };

export default function Painel() {
  const { entidades, entidadeId } = useEntidade();
  const { userId } = useAuth();
  const { de, ate, rotulo, frase } = usePeriodo();
  const [alerta, setAlerta] = useState<Alerta | null>(null);
  const [tratativa, setTratativa] = useState("");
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

  // Alerta do período: pela data da compra que o gerou, senão pela de criação — a mesma regra da função.
  const alertas = useQuery({
    queryKey: ["alertas", entidadeId, de, ate],
    enabled: !!entidadeId && !ehPF,
    queryFn: async () => {
      const todos = await fetchAll<Alerta>((f, t) =>
        supabase.from("alerta").select("*, compra:compra_id(data)").eq("entidade_id", entidadeId).is("tratado_em", null)
          .order("severidade", { ascending: false }).order("created_at", { ascending: false }).order("id").range(f, t));
      return todos.filter((a) => {
        const d = a.compra?.data ?? a.created_at.slice(0, 10);
        return (!de || d >= de) && (!ate || d <= ate);
      });
    },
  });

  const tratar = useMutation({
    mutationFn: async () => {
      if (!alerta) return;
      const { error } = await supabase
        .from("alerta")
        .update({ tratativa, tratado_em: new Date().toISOString(), tratado_por: userId })
        .eq("id", alerta.id);
      if (error) throw error;
    },
    onSuccess: () => {
      toast.success("Alerta tratado.");
      setAlerta(null);
      setTratativa("");
      invalidarFinanceiro();
    },
    onError: (e: Error) => toast.error(e.message),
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
        <div className="grid gap-4 md:grid-cols-3">
          <Numero titulo="Compras" valor={v(p?.compras_valor)}
            detalhe={p ? `${num(p.compras_qtd, 0)} ${p.compras_qtd === 1 ? "compra" : "compras"}${p.compras_peso_g > 0 ? ` · ${num(p.compras_peso_g, 1)} g` : ""}` : undefined}
            link={{ to: "/compras", rotulo: "Ver compras" }} />
          <Numero titulo="Vendas" valor={v(p?.vendas_valor)}
            detalhe={p ? `${num(p.vendas_qtd, 0)} ${p.vendas_qtd === 1 ? "venda" : "vendas"}` : undefined}
            link={{ to: "/vendas", rotulo: "Ver vendas" }} />
          <Card>
            <CardHeader className="pb-3">
              <CardDescription>Pendências</CardDescription>
            </CardHeader>
            <CardContent className="space-y-1 text-sm">
              <Pendencia rotulo="Extrato a conciliar" valor={p?.extrato_a_conciliar} singular="linha" plural="linhas" to="/conciliacao" />
              <Pendencia rotulo="Alertas de bloqueio" valor={p?.alertas_bloqueio} singular="alerta" plural="alertas" bloqueio />
              <Pendencia rotulo="Alertas de aviso" valor={p?.alertas_aviso} singular="alerta" plural="alertas" />
            </CardContent>
          </Card>
        </div>
      </section>

      <section aria-labelledby="painel-titulos" className="space-y-3">
        <div className="flex flex-wrap items-baseline justify-between gap-x-4 gap-y-1">
          <h2 id="painel-titulos" className="text-lg font-semibold">Títulos que vencem {frase}</h2>
          <span className="text-xs text-muted-foreground">Vencido: passou do vencimento e não foi quitado até hoje.</span>
        </div>
        <div className="grid gap-4 lg:grid-cols-2">
          <Titulos titulo="A receber" verbo="Recebido" carregando={carregando} previsto={p?.receber_previsto} quitado={p?.receber_quitado}
            aVencer={p?.receber_a_vencer} vencido={p?.receber_vencido} qtd={p?.receber_titulos} />
          <Titulos titulo="A pagar" verbo="Pago" carregando={carregando} previsto={p?.pagar_previsto} quitado={p?.pagar_quitado}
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

      <section aria-labelledby="painel-alertas" className="space-y-3">
        <h2 id="painel-alertas" className="text-lg font-semibold">Alertas abertos {frase}</h2>
        <Card>
          <CardContent className="space-y-2 pt-6">
            {alertas.isLoading && <p className="text-sm text-muted-foreground">Carregando…</p>}
            {alertas.isSuccess && alertas.data.length === 0 && <p className="text-sm text-muted-foreground">Nenhum alerta aberto {frase}.</p>}
            {(alertas.data ?? []).map((a) => (
              <div key={a.id} className="flex flex-wrap items-center gap-x-3 gap-y-1 rounded-md border p-3 text-sm">
                <SituacaoBadge situacao={a.severidade} />
                <span className="font-mono text-xs text-muted-foreground">{a.regra}</span>
                <span className="min-w-48 flex-1">{a.mensagem}</span>
                <span className="text-xs tabular-nums text-muted-foreground">{fmtData(a.compra?.data ?? a.created_at)}</span>
                <Button size="sm" variant="outline" onClick={() => setAlerta(a)}>Tratar</Button>
              </div>
            ))}
            <p className="pt-1 text-xs text-muted-foreground">Alerta nasce por regra e não se apaga: tratar exige escrever a tratativa.</p>
          </CardContent>
        </Card>
      </section>

      <Dialog open={!!alerta} onOpenChange={(o) => !o && setAlerta(null)}>
        <DialogContent>
          <DialogHeader><DialogTitle>Tratar alerta</DialogTitle></DialogHeader>
          <p className="text-sm">{alerta?.mensagem}</p>
          <Textarea placeholder="O que foi verificado e por quê o alerta pode ser encerrado" value={tratativa} onChange={(e) => setTratativa(e.target.value)} />
          <DialogFooter>
            <Button disabled={!tratativa.trim() || tratar.isPending} onClick={() => tratar.mutate()}>Registrar tratativa</Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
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

function Pendencia({ rotulo, valor, singular, plural, to, bloqueio }: {
  rotulo: string; valor: number | undefined; singular: string; plural: string; to?: string; bloqueio?: boolean;
}) {
  const n = valor ?? 0;
  const conteudo = (
    <>
      <span className="text-muted-foreground">{rotulo}</span>
      <span className={cn("font-semibold tabular-nums", n > 0 && (bloqueio ? "text-rose-700" : "text-amber-800"))}>
        {valor == null ? "…" : `${num(n, 0)} ${n === 1 ? singular : plural}`}
      </span>
    </>
  );
  return to && n > 0
    ? <Link to={to} className="-mx-2 flex items-center justify-between rounded-md px-2 py-1.5 hover:bg-muted">{conteudo}</Link>
    : <div className="flex items-center justify-between py-1.5">{conteudo}</div>;
}

// Previsto = quitado + a vencer + vencido. A barra mostra essa divisão; vencido é
// âmbar (estado, não falha — DESIGN.md), quitado é o verde de "quitado".
function Titulos({ titulo, verbo, carregando, previsto, quitado, aVencer, vencido, qtd }: {
  titulo: string; verbo: string; carregando: boolean;
  previsto?: number; quitado?: number; aVencer?: number; vencido?: number; qtd?: number;
}) {
  const total = previsto ?? 0;
  const pct = (x?: number) => (total > 0 ? `${((x ?? 0) / total) * 100}%` : "0%");
  const partes = [
    { rotulo: verbo, valor: quitado, cor: "bg-emerald-600", destaque: false },
    { rotulo: "A vencer", valor: aVencer, cor: "bg-slate-300", destaque: false },
    { rotulo: "Vencido", valor: vencido, cor: "bg-amber-500", destaque: (vencido ?? 0) > 0 },
  ];
  return (
    <Card>
      <CardHeader className="pb-3">
        <div className="flex items-baseline justify-between gap-2">
          <CardDescription>{titulo}</CardDescription>
          <span className="text-xs tabular-nums text-muted-foreground">{qtd == null ? "" : `${num(qtd, 0)} ${qtd === 1 ? "título" : "títulos"}`}</span>
        </div>
        <CardTitle className="text-3xl tabular-nums">{carregando ? "…" : brl(total)}</CardTitle>
      </CardHeader>
      <CardContent className="space-y-3">
        <div className="flex h-2.5 overflow-hidden rounded-full bg-muted" role="img"
          aria-label={partes.map((l) => `${l.rotulo} ${brl(l.valor ?? 0)}`).join(", ")}>
          {total > 0 && partes.map((l) => <div key={l.rotulo} className={l.cor} style={{ width: pct(l.valor) }} />)}
        </div>
        <dl className="space-y-1.5 text-sm">
          {partes.map((l) => (
            <div key={l.rotulo} className="flex items-center justify-between gap-2">
              <dt className="flex items-center gap-2 text-muted-foreground">
                <span className={cn("size-2 rounded-full", l.cor)} aria-hidden />{l.rotulo}
              </dt>
              <dd className={cn("tabular-nums", l.destaque && "font-semibold text-amber-800")}>{carregando ? "…" : brl(l.valor ?? 0)}</dd>
            </div>
          ))}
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
    <ol className="grid gap-5 sm:grid-cols-2 lg:flex lg:gap-0">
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
