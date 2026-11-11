import type { CSSProperties, ReactNode } from "react";
import { format, parseISO } from "date-fns";
import { ptBR } from "date-fns/locale";
import { AlertTriangle } from "lucide-react";
import { Numero, COR } from "@/client/PainelPecas";
import { brl, data as fmtData, hoje, num } from "@/lib/format";
import { cn } from "@/lib/utils";
import type { ResumoPf, Titulo } from "@/client/pf/dados";

// Peças da pessoa física, usadas em Gastos e no Painel. Sem saldo de banco: o
// extrato é importado à mão e o saldo nunca estaria certo. No lugar, o que entrou,
// o que saiu e até quando cada conta tem extrato.

// ---------------------------------------------------------------- entrou / saiu

export function EntrouSaiu({ r, frase, ate }: { r?: ResumoPf; frase: string; ate: string | null }) {
  const diferenca = r ? r.entrou - r.saiu : undefined;
  const pend = r?.a_classificar;
  const faltam = (pend?.entradas_qtd ?? 0) + (pend?.saidas_qtd ?? 0);

  return (
    <section aria-label="Entrou e saiu" style={{ "--atraso": "0ms" } as CSSProperties}
      className="entrada-suave overflow-hidden rounded-lg border bg-background shadow-sm">
      <div className="grid md:grid-cols-3">
        <Grande rotulo="Entrou" valor={r?.entrou} cor={COR.entrada} />
        <Grande rotulo="Saiu" valor={r?.saiu} cor={COR.saida} className="border-t md:border-l md:border-t-0" />
        <div className="flex flex-col gap-6 bg-grafite p-6 text-white">
          <h2 className="text-sm font-medium text-[#B8BDC0]">Diferença</h2>
          <div>
            <Numero valor={diferenca} sinal />
            <p className="mt-2 text-sm text-[#B8BDC0]">
              {diferenca == null ? "…" : diferenca >= 0 ? `sobrou ${frase}` : `gastou mais do que entrou ${frase}`}
            </p>
          </div>
        </div>
      </div>

      <div className="space-y-1.5 border-t px-6 py-3 text-xs text-muted-foreground">
        {r && (r.entre_contas_entrou > 0 || r.entre_contas_saiu > 0) && (
          <p>Fora da conta: {brl(Math.max(r.entre_contas_entrou, r.entre_contas_saiu))} passados entre contas próprias.</p>
        )}
        {faltam > 0 && (
          <p className="flex items-center gap-1.5 text-amber-800">
            <AlertTriangle className="size-3.5 shrink-0" aria-hidden />
            Ainda sem categoria {frase}: {num(faltam, 0)} {faltam === 1 ? "linha" : "linhas"} do extrato
            ({brl(pend!.entradas)} de entrada, {brl(pend!.saidas)} de saída). Não estão nos números acima.
          </p>
        )}
        <ExtratoAte contas={r?.contas} ate={ate} />
      </div>
    </section>
  );
}

function Grande({ rotulo, valor, cor, className }: { rotulo: string; valor?: number; cor: string; className?: string }) {
  return (
    <div className={cn("flex flex-col gap-6 p-6", className)}>
      <h2 className="flex items-center gap-2 text-sm font-medium text-muted-foreground">
        <span className="size-2 rounded-sm" style={{ background: cor }} aria-hidden />{rotulo}
      </h2>
      <Numero valor={valor} />
    </div>
  );
}

// "Extrato até" é de cada conta, não do filtro: diz se o período escolhido já
// está coberto pelo que foi importado.
function ExtratoAte({ contas, ate }: { contas?: ResumoPf["contas"]; ate: string | null }) {
  if (!contas || contas.length === 0) return null;
  const fim = ate && ate > hoje() ? hoje() : ate;
  return (
    <ul className="flex flex-wrap gap-x-5 gap-y-1">
      {contas.map((c) => {
        const atrasado = !c.extrato_ate || (fim != null && c.extrato_ate < fim);
        return (
          <li key={c.conta_id} className={cn(atrasado && "text-amber-800")}>
            {c.nome}: {c.extrato_ate ? <>extrato até <span className="tabular-nums">{fmtData(c.extrato_ate)}</span></> : "nenhum extrato importado"}
            {c.extrato_ate && atrasado && " · o período ainda não está completo"}
          </li>
        );
      })}
    </ul>
  );
}

// ---------------------------------------------------------------- por categoria

export function PorCategoria({ r, natureza, titulo, limite, onAbrir, rodape, className }: {
  r?: ResumoPf; natureza: "pagar" | "receber"; titulo: string; limite?: number;
  onAbrir?: (c: ResumoPf["categorias"][number]) => void; rodape?: ReactNode; className?: string;
}) {
  const todas = (r?.categorias ?? []).filter((c) => c.natureza === natureza);
  const total = todas.reduce((s, c) => s + c.total, 0);
  const visiveis = limite && todas.length > limite ? todas.slice(0, limite) : todas;
  const demais = todas.slice(visiveis.length);
  const cor = natureza === "pagar" ? COR.saida : COR.entrada;

  return (
    <section className={cn("entrada-suave flex flex-col rounded-lg border bg-background shadow-sm", className)}
      style={{ "--atraso": "60ms" } as CSSProperties}>
      <h2 className="border-b px-6 py-4 text-lg font-semibold">{titulo}</h2>
      {!r ? (
        <div className="m-6 h-32 animate-pulse rounded-md bg-muted motion-reduce:animate-none" />
      ) : todas.length === 0 ? (
        <p className="p-6 text-center text-sm text-muted-foreground">Nada lançado no período.</p>
      ) : (
        <table className="w-full text-sm">
          <tbody>
            {visiveis.map((c) => (
              <tr key={c.categoria_id ?? "sem"} className={cn("border-b", onAbrir && "cursor-pointer hover:bg-muted/60")}
                onClick={onAbrir ? () => onAbrir(c) : undefined}>
                <td className="py-2.5 pl-6 pr-3">
                  <span className={cn(c.codigo === "7.99" && "text-amber-800")}>{c.nome ?? "Sem categoria"}</span>
                  <span className="ml-2 text-xs text-muted-foreground tabular-nums">{c.qtd}</span>
                  <div className="mt-1 h-1 rounded-full bg-muted" aria-hidden>
                    <div className="h-1 rounded-full" style={{ width: `${total > 0 ? (c.total / total) * 100 : 0}%`, background: cor }} />
                  </div>
                </td>
                <td className="w-16 px-3 py-2.5 text-right text-xs text-muted-foreground tabular-nums">
                  {total > 0 ? `${num((c.total / total) * 100, 0)}%` : ""}
                </td>
                <td className="whitespace-nowrap py-2.5 pl-3 pr-6 text-right font-medium tabular-nums">{brl(c.total)}</td>
              </tr>
            ))}
            {demais.length > 0 && (
              <tr className="border-b text-muted-foreground">
                <td className="py-2.5 pl-6 pr-3">Demais ({demais.length})</td>
                <td />
                <td className="whitespace-nowrap py-2.5 pl-3 pr-6 text-right tabular-nums">{brl(demais.reduce((s, c) => s + c.total, 0))}</td>
              </tr>
            )}
          </tbody>
          <tfoot>
            <tr>
              <th scope="row" className="py-3 pl-6 pr-3 text-left font-semibold">Total</th>
              <td />
              <td className="whitespace-nowrap py-3 pl-3 pr-6 text-right font-semibold tabular-nums">{brl(total)}</td>
            </tr>
          </tfoot>
        </table>
      )}
      {rodape}
    </section>
  );
}

// ---------------------------------------------------------------- contas do mês

type Estado = "paga" | "atrasada" | "a_vencer";

const estadoDe = (t: Titulo): Estado =>
  t.situacao === "quitado" ? "paga" : t.situacao === "vencido" || t.situacao === "parcial_vencido" ? "atrasada" : "a_vencer";

const ROTULO: Record<Estado, { texto: string; classe: string }> = {
  paga: { texto: "Paga", classe: "bg-emerald-50 text-emerald-800" },
  atrasada: { texto: "Atrasada", classe: "bg-amber-50 text-amber-800" },
  a_vencer: { texto: "A vencer", classe: "bg-slate-100 text-slate-700" },
};

export function ContasDoMes({ titulos, carregando, erro, frase, acoes, className }: {
  titulos?: Titulo[]; carregando: boolean; erro?: Error | null; frase: string; acoes?: ReactNode; className?: string;
}) {
  const lista = titulos ?? [];
  const pagas = lista.filter((t) => estadoDe(t) === "paga");
  const emAberto = lista.reduce((s, t) => s + (estadoDe(t) === "paga" ? 0 : t.saldo ?? 0), 0);

  return (
    <section className={cn("entrada-suave flex flex-col rounded-lg border bg-background shadow-sm", className)}
      style={{ "--atraso": "100ms" } as CSSProperties}>
      <div className="flex flex-wrap items-start justify-between gap-3 border-b px-6 py-4">
        <div>
          <h2 className="text-lg font-semibold">Contas {frase}</h2>
          <p className="mt-1 text-sm text-muted-foreground">
            {carregando ? "…" : lista.length === 0 ? "Nenhuma conta vence no período."
              : `${pagas.length} de ${lista.length} pagas${emAberto > 0 ? ` · falta ${brl(emAberto)}` : ""}`}
          </p>
        </div>
        {acoes}
      </div>
      {erro ? (
        <p role="alert" className="p-6 text-sm text-destructive">{erro.message}</p>
      ) : carregando ? (
        <div className="m-6 h-32 animate-pulse rounded-md bg-muted motion-reduce:animate-none" />
      ) : lista.length > 0 && (
        <ul className="divide-y text-sm">
          {lista.map((t) => {
            const e = estadoDe(t);
            return (
              <li key={t.id} className="flex items-center gap-3 px-6 py-2.5">
                <span className="w-12 shrink-0 tabular-nums text-muted-foreground">
                  {t.vencimento ? format(parseISO(t.vencimento), "dd/MM", { locale: ptBR }) : "—"}
                </span>
                <span className="min-w-0 flex-1 truncate" title={t.descricao ?? undefined}>
                  {t.descricao}
                  {t.fixa && <span className="ml-2 rounded border px-1 text-[11px] text-muted-foreground">fixa</span>}
                </span>
                <span className={cn("shrink-0 rounded px-1.5 py-0.5 text-xs font-medium", ROTULO[e].classe)}>{ROTULO[e].texto}</span>
                <span className="w-24 shrink-0 text-right font-medium tabular-nums">{brl(t.valor)}</span>
              </li>
            );
          })}
        </ul>
      )}
    </section>
  );
}
