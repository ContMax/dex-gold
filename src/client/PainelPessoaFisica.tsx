import { Fragment, type CSSProperties, type ReactNode } from "react";
import { Link } from "react-router-dom";
import { keepPreviousData, useQuery } from "@tanstack/react-query";
import { addDays, endOfMonth, format, parseISO } from "date-fns";
import { ptBR } from "date-fns/locale";
import { ArrowRight } from "lucide-react";
import { supabase, type Views } from "@/integrations/supabase/client";
import { fetchAll } from "@/lib/fetchAll";
import { useAuth } from "@/hooks/useAuth";
import { useEntidade } from "@/hooks/useEntidade";
import { usePeriodo } from "@/hooks/usePeriodo";
import { Bloco, Fluxo, Medida, Numero } from "@/client/PainelPecas";
import { brl, data as fmtData, hoje, num } from "@/lib/format";
import { cn } from "@/lib/utils";
import { FiltroPeriodo } from "@/components/FiltroPeriodo";

// Painel da pessoa física do sócio: não há compra nem venda, só o que entra, o que sai,
// o saldo e o que tem a pagar. Vale no Painel (ContMax) e no Dashboard (dono).
// O período vale para o caixa e para "a pagar no período"; o vencido e a lista de contas
// em aberto não dependem do filtro — dívida vencida não some ao trocar o período.
// Números do banco: fn_painel_periodo (9033), fn_painel_diario (9037) e vw_lancamento.

type Titulo = Views<"vw_lancamento">;
type Grupo = "vencido" | "semana" | "mes" | "depois";

const GRUPOS: { chave: Grupo; rotulo: string; cor: string }[] = [
  { chave: "vencido", rotulo: "Vencido", cor: "bg-amber-500" },
  { chave: "semana", rotulo: "Próximos 7 dias", cor: "bg-slate-500" },
  { chave: "mes", rotulo: "Até o fim do mês", cor: "bg-slate-400" },
  { chave: "depois", rotulo: "Depois", cor: "bg-slate-200" },
];
const MAX_LINHAS = 30;

export function PainelPessoaFisica({ podeOperar }: { podeOperar: boolean }) {
  const { entidades, entidadeId } = useEntidade();
  const { ehAdmin } = useAuth();
  const { de, ate, rotulo, frase } = usePeriodo();
  const entidade = entidades.find((e) => e.id === entidadeId);
  const hojeIso = hoje();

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

  // Tudo o que está em aberto a pagar, de qualquer data.
  const abertos = useQuery({
    queryKey: ["painel", "pf-a-pagar", entidadeId],
    enabled: !!entidadeId,
    queryFn: () => fetchAll<Titulo>((f, t) =>
      supabase.from("vw_lancamento").select("*")
        .eq("entidade_id", entidadeId).eq("natureza", "pagar").eq("cancelado", false).not("operacional", "is", false)
        .gt("saldo", 0).order("vencimento").order("id").range(f, t)),
  });

  // Sem conta não há baixa: saldo, entradas e saídas ficam zerados até alguém cadastrar uma.
  const contas = useQuery({
    queryKey: ["saldo_conta", "qtd", entidadeId],
    enabled: !!entidadeId,
    queryFn: async () => {
      const { count, error } = await supabase.from("conta").select("id", { count: "exact", head: true }).eq("entidade_id", entidadeId);
      if (error) throw error;
      return count ?? 0;
    },
  });

  const p = painel.data;
  const atualizando = (painel.isFetching && painel.isPlaceholderData) || (serie.isFetching && serie.isPlaceholderData);
  const semConta = contas.data === 0;

  const limiteSemana = format(addDays(parseISO(hojeIso), 7), "yyyy-MM-dd");
  const fimMes = format(endOfMonth(parseISO(hojeIso)), "yyyy-MM-dd");
  const grupoDe = (t: Titulo): Grupo =>
    !t.vencimento ? "depois"
      : t.vencimento < hojeIso ? "vencido"
      : t.vencimento <= limiteSemana ? "semana"
      : t.vencimento <= fimMes ? "mes"
      : "depois";
  const lista = abertos.data ?? [];
  const resumo = GRUPOS.map((g) => {
    const titulos = lista.filter((t) => grupoDe(t) === g.chave);
    return { ...g, titulos, total: titulos.reduce((s, t) => s + (t.saldo ?? 0), 0) };
  });
  const vencido = resumo[0];

  return (
    <div className="space-y-6">
      <header className="flex flex-col gap-3 sm:flex-row sm:items-end sm:justify-between">
        <div>
          <h1 className="titulo-pagina">Painel</h1>
          <p className="mt-1 text-sm text-muted-foreground">{entidade?.nome ?? "…"} · pessoa física · {rotulo}</p>
        </div>
        <FiltroPeriodo />
      </header>

      {painel.isError && <p role="alert" className="text-sm text-destructive">{(painel.error as Error).message}</p>}

      <div className={cn("numeros space-y-6", atualizando && "atualizando")} aria-busy={atualizando}>
        <section aria-label="Saldo, a pagar e vencido" style={{ "--atraso": "0ms" } as CSSProperties}
          className="entrada-suave grid overflow-hidden rounded-lg border bg-background shadow-sm md:grid-cols-3">
          {semConta ? (
            <div className="flex flex-col gap-6 p-6">
              <h2 className="text-sm font-medium text-muted-foreground">Saldo nas contas</h2>
              <div>
                <p className="text-lg font-semibold">Nenhuma conta cadastrada</p>
                <p className="mt-2 text-sm text-muted-foreground">
                  Saldo, entradas e baixas aparecem quando houver conta.
                  {ehAdmin && <> <Link to="/cadastros" className="text-foreground underline underline-offset-4">Cadastrar conta</Link></>}
                </p>
              </div>
            </div>
          ) : (
            <Bloco rotulo="Saldo nas contas" valor={p?.saldo_fim}
              detalhe={p ? (p.caixa_data_fim && p.caixa_data_fim !== hojeIso ? `em ${fmtData(p.caixa_data_fim)}` : "hoje") : undefined} />
          )}
          <Bloco rotulo={`A pagar ${frase}`} valor={p ? p.pagar_a_vencer + p.pagar_vencido : undefined} className="border-t md:border-l md:border-t-0"
            detalhe={p ? (p.pagar_titulos === 0 ? `Nenhuma conta vence ${frase}.`
              : `de ${brl(p.pagar_previsto)} · ${brl(p.pagar_quitado)} pago · ${num(p.pagar_titulos, 0)} ${p.pagar_titulos === 1 ? "conta" : "contas"}`) : undefined} />
          <div className="flex flex-col gap-6 bg-grafite p-6 text-white">
            <div className="flex items-baseline justify-between gap-3">
              <h2 className="text-sm font-medium text-[#B8BDC0]">Vencido</h2>
              <span className="text-xs text-[#B8BDC0]">em aberto, qualquer data</span>
            </div>
            <div>
              <Numero valor={abertos.data ? vencido.total : undefined} />
              <p className="mt-2 text-sm tabular-nums text-[#B8BDC0]">
                {!abertos.data ? "…"
                  : vencido.titulos.length === 0 ? "Nada vencido."
                  : <><span className="font-semibold text-amber-300">{vencido.titulos.length} {vencido.titulos.length === 1 ? "conta" : "contas"}</span>, a mais antiga de {fmtData(vencido.titulos[0].vencimento)}</>}
              </p>
            </div>
          </div>
        </section>

        <div className="grid gap-6 lg:grid-cols-12">
          <Fluxo p={p} pontos={serie.data} carregando={serie.isLoading} frase={frase} className="lg:col-span-8" />
          <PorVencimento resumo={resumo} carregando={abertos.isLoading} className="lg:col-span-4">
            {p && p.receber_titulos > 0 && (
              <div className="mt-5 border-t pt-4">
                <Medida rotulo={`A receber ${frase}`} valor={brl(p.receber_a_vencer + p.receber_vencido)} />
                <p className="mt-1 text-xs text-muted-foreground">{brl(p.receber_quitado)} já recebido</p>
              </div>
            )}
            {podeOperar && p && (
              <Link to="/conciliacao" className="-mx-2 mt-4 flex items-center justify-between rounded-md px-2 py-1.5 text-sm hover:bg-muted">
                <span className="text-muted-foreground">Extrato a conciliar</span>
                <span className={cn("font-semibold tabular-nums", p.extrato_a_conciliar > 0 && "text-amber-800")}>
                  {num(p.extrato_a_conciliar, 0)} {p.extrato_a_conciliar === 1 ? "linha" : "linhas"}
                </span>
              </Link>
            )}
          </PorVencimento>
        </div>

        <APagar resumo={resumo} total={lista.length} carregando={abertos.isLoading} erro={abertos.error as Error | null} />
      </div>
    </div>
  );
}

type Resumo = (typeof GRUPOS)[number] & { titulos: Titulo[]; total: number };

// ---------------------------------------------------------------- resumo por vencimento

function PorVencimento({ resumo, carregando, className, children }: {
  resumo: Resumo[]; carregando: boolean; className?: string; children?: ReactNode;
}) {
  const total = resumo.reduce((s, g) => s + g.total, 0);
  const fatia = (v: number) => (total > 0 ? `${(v / total) * 100}%` : "0%");
  return (
    <section aria-labelledby="pf-vencimento" style={{ "--atraso": "100ms" } as CSSProperties}
      className={cn("entrada-suave flex flex-col rounded-lg border bg-background p-6 shadow-sm", className)}>
      <div className="flex flex-wrap items-baseline justify-between gap-x-4 gap-y-1">
        <h2 id="pf-vencimento" className="text-lg font-semibold">Tem a pagar</h2>
        <span className="text-xs text-muted-foreground">em aberto, por vencimento</span>
      </div>

      <div className="mt-5">
        <span className="block whitespace-nowrap text-3xl font-semibold leading-none tracking-tight tabular-nums">{carregando ? "…" : brl(total)}</span>
        <p className="mt-2 text-sm text-muted-foreground">
          {carregando ? "…" : total === 0 ? "Nada a pagar em aberto." : `em ${resumo.reduce((s, g) => s + g.titulos.length, 0)} contas`}
        </p>
      </div>

      {total > 0 && (
        <div className="mt-5 flex h-2 overflow-hidden rounded-full bg-muted" aria-hidden>
          {resumo.map((g) => <div key={g.chave} className={g.cor} style={{ width: fatia(g.total) }} />)}
        </div>
      )}

      <dl className="mt-5 divide-y border-t text-sm">
        {resumo.map((g) => (
          <div key={g.chave} className="flex items-center justify-between gap-3 py-3">
            <dt className="flex items-center gap-2 text-muted-foreground">
              <span className={cn("size-2 rounded-full", g.cor)} aria-hidden />
              {g.rotulo}
              {g.titulos.length > 0 && <span className="text-xs tabular-nums">· {g.titulos.length}</span>}
            </dt>
            <dd className={cn("whitespace-nowrap font-semibold tabular-nums", g.chave === "vencido" && g.total > 0 && "text-amber-800")}>
              {carregando ? "…" : brl(g.total)}
            </dd>
          </div>
        ))}
      </dl>
      {children}
    </section>
  );
}

// ---------------------------------------------------------------- lista do que tem a pagar

function APagar({ resumo, total, carregando, erro }: { resumo: Resumo[]; total: number; carregando: boolean; erro: Error | null }) {
  // Corta em MAX_LINHAS, mantendo a ordem dos grupos.
  let restam = MAX_LINHAS;
  const visiveis = resumo.map((g) => {
    const titulos = g.titulos.slice(0, Math.max(restam, 0));
    restam -= titulos.length;
    return { ...g, titulos };
  }).filter((g) => g.titulos.length > 0);
  const escondidos = total - MAX_LINHAS;

  return (
    <section aria-labelledby="pf-apagar" style={{ "--atraso": "140ms" } as CSSProperties}
      className="entrada-suave rounded-lg border bg-background shadow-sm">
      <div className="flex flex-wrap items-end justify-between gap-3 border-b p-6">
        <div>
          <h2 id="pf-apagar" className="text-lg font-semibold">O que tem a pagar</h2>
          <p className="mt-1 text-sm text-muted-foreground">Contas em aberto, da mais antiga para a mais nova.</p>
        </div>
        <Link to="/lancamentos" className="inline-flex items-center gap-1 text-xs underline-offset-4 hover:underline">
          Ver em Pagar / Receber <ArrowRight className="size-3" aria-hidden />
        </Link>
      </div>

      {erro ? (
        <p role="alert" className="p-6 text-sm text-destructive">{erro.message}</p>
      ) : carregando ? (
        <div className="m-6 h-40 animate-pulse rounded-md bg-muted motion-reduce:animate-none" />
      ) : total === 0 ? (
        <p className="p-6 text-center text-sm text-muted-foreground">Nenhuma conta a pagar em aberto.</p>
      ) : (
        <div className="overflow-x-auto">
          <table className="w-full text-sm">
            <thead>
              <tr className="border-b text-left text-muted-foreground">
                <th scope="col" className="py-2 pl-4 pr-3 font-medium sm:px-6"><span className="sm:hidden">Vence</span><span className="hidden sm:inline">Vencimento</span></th>
                <th scope="col" className="px-3 py-2 font-medium">Descrição</th>
                <th scope="col" className="hidden px-3 py-2 font-medium md:table-cell">Categoria</th>
                <th scope="col" className="py-2 pl-3 pr-4 text-right font-medium sm:px-6">Valor</th>
              </tr>
            </thead>
            <tbody>
              {visiveis.map((g) => (
                <Fragment key={g.chave}>
                  <tr className="border-b bg-muted/40">
                    <th scope="colgroup" colSpan={2} className="py-2 pl-4 pr-3 text-left text-xs font-medium sm:px-6">
                      <span className="flex items-center gap-2">
                        <span className={cn("size-2 rounded-full", g.cor)} aria-hidden />{g.rotulo}
                      </span>
                    </th>
                    <td className="hidden md:table-cell" />
                    <td className={cn("py-2 pl-3 pr-4 text-right text-xs font-semibold tabular-nums sm:px-6", g.chave === "vencido" && "text-amber-800")}>
                      {brl(resumo.find((r) => r.chave === g.chave)?.total)}
                    </td>
                  </tr>
                  {g.titulos.map((t) => <Linha key={t.id} t={t} vencido={g.chave === "vencido"} />)}
                </Fragment>
              ))}
            </tbody>
          </table>
          {escondidos > 0 && (
            <p className="border-t px-6 py-3 text-xs text-muted-foreground">
              e mais {escondidos} {escondidos === 1 ? "conta" : "contas"} — <Link to="/lancamentos" className="underline underline-offset-4">ver todas</Link>.
            </p>
          )}
        </div>
      )}
    </section>
  );
}

function Linha({ t, vencido }: { t: Titulo; vencido: boolean }) {
  const venc = t.vencimento ? parseISO(t.vencimento) : null;
  const quando = t.vencimento === hoje() ? "hoje"
    : venc ? <>{format(venc, "dd/MM")}<span className="hidden sm:inline"> · {format(venc, "EEEEEE", { locale: ptBR })}</span></> : "—";
  return (
    <tr className="border-b last:border-b-0 hover:bg-muted/60">
      <td className={cn("whitespace-nowrap py-2 pl-4 pr-3 tabular-nums sm:px-6", vencido && "font-medium text-amber-800")}>{quando}</td>
      <td className="px-3 py-2" title={t.descricao ?? undefined}>
        <span className="block max-w-[9rem] truncate sm:max-w-[28rem]">
          {t.descricao ?? "—"}
          {t.parcela_total && t.parcela_total > 1 ? <span className="ml-1 text-muted-foreground">{t.parcela}/{t.parcela_total}</span> : null}
        </span>
      </td>
      <td className="hidden max-w-[14rem] truncate px-3 py-2 text-muted-foreground md:table-cell">{t.categoria_nome ?? "—"}</td>
      <td className="whitespace-nowrap py-2 pl-3 pr-4 text-right font-medium tabular-nums sm:px-6">{brl(t.saldo)}</td>
    </tr>
  );
}
