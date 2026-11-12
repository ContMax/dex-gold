import { Link } from "react-router-dom";
import { ArrowRight } from "lucide-react";
import { useEntidade } from "@/hooks/useEntidade";
import { usePeriodo } from "@/hooks/usePeriodo";
import { num } from "@/lib/format";
import { cn } from "@/lib/utils";
import { FiltroPeriodo } from "@/components/FiltroPeriodo";
import { useContasDoMes, useResumoPf } from "@/client/pf/dados";
import { ContasDoMes, EntrouSaiu, PorCategoria } from "@/client/pf/Pecas";

// Painel da pessoa física do sócio, no Painel (ContMax) e no Dashboard (dono).
// Objetivo: quanto entrou, quanto saiu, para onde foi e quais contas do mês
// faltam. Sem saldo de banco: o extrato é importado à mão, e um saldo que parece
// certo e não está é pior do que nenhum (9059). Números: fn_pf_resumo.

export function PainelPessoaFisica({ podeOperar }: { podeOperar: boolean }) {
  const { entidades, entidadeId } = useEntidade();
  const { de, ate, rotulo, frase } = usePeriodo();
  const entidade = entidades.find((e) => e.id === entidadeId);

  const resumo = useResumoPf(entidadeId, de, ate);
  const contas = useContasDoMes(entidadeId, de, ate);
  const r = resumo.data;
  const atualizando = resumo.isFetching && resumo.isPlaceholderData;
  const faltam = r ? r.a_classificar.entradas_qtd + r.a_classificar.saidas_qtd : 0;

  return (
    <div className="space-y-6">
      <header className="flex flex-col gap-3 sm:flex-row sm:items-end sm:justify-between">
        <div>
          <h1 className="titulo-pagina">Painel</h1>
          <p className="mt-1 text-sm text-muted-foreground">{entidade?.nome ?? "…"} · pessoa física · {rotulo}</p>
        </div>
        <FiltroPeriodo />
      </header>

      {resumo.isError && <p role="alert" className="text-sm text-destructive">{(resumo.error as Error).message}</p>}

      <div className={cn("numeros space-y-6", atualizando && "atualizando")} aria-busy={atualizando}>
        <EntrouSaiu r={r} frase={frase} ate={ate} />

        <div className="grid gap-6 lg:grid-cols-12">
          <PorCategoria r={r} natureza="pagar" titulo="Para onde foi o dinheiro" limite={6} className="lg:col-span-7"
            rodape={
              <div className="mt-auto flex flex-wrap items-center justify-between gap-2 border-t px-6 py-3 text-xs">
                {podeOperar && faltam > 0
                  ? <Link to="/lancamentos" className="font-medium text-amber-800 underline-offset-4 hover:underline">{num(faltam, 0)} linhas do extrato a classificar</Link>
                  : <span />}
                <Link to="/lancamentos" className="inline-flex items-center gap-1 underline-offset-4 hover:underline">
                  Ver em Gastos <ArrowRight className="size-3" aria-hidden />
                </Link>
              </div>
            } />
          <ContasDoMes titulos={contas.data} carregando={contas.isLoading} erro={contas.error as Error | null} frase={frase}
            className="lg:col-span-5" />
        </div>
      </div>
    </div>
  );
}
