import { useState } from "react";
import { Link } from "react-router-dom";
import { ArrowRight } from "lucide-react";
import { useAuth } from "@/hooks/useAuth";
import { useEntidade } from "@/hooks/useEntidade";
import { usePeriodo } from "@/hooks/usePeriodo";
import { num } from "@/lib/format";
import { cn } from "@/lib/utils";
import { FiltroPeriodo } from "@/components/FiltroPeriodo";
import { useContasDoMes, useResumoPf } from "@/client/pf/dados";
import { ContasDoMes, EntrouSaiu, PorCategoria } from "@/client/pf/Pecas";
import { CategoriaDialog, type Cat } from "@/client/pf/CategoriaDialog";

// Painel da pessoa física do sócio, no Painel (ContMax) e no Dashboard (dono).
// Desde 17/11/2026 os gastos moram aqui (a tela "Gastos" saiu): quanto entrou,
// quanto saiu, os gastos por categoria (clicáveis), de onde veio o dinheiro e as
// contas do mês. Sem saldo de banco: o extrato é importado à mão, e um saldo que
// parece certo e não está é pior do que nenhum (9059). Números: fn_pf_resumo.
// Extrato, fatura do cartão e contas fixas ficam em Pagar / Receber.

export function PainelPessoaFisica({ podeOperar: podePorTela }: { podeOperar: boolean }) {
  const { somenteLeitura } = useAuth();
  const podeOperar = podePorTela && !somenteLeitura;
  const { entidades, entidadeId } = useEntidade();
  const { de, ate, rotulo, frase } = usePeriodo();
  const entidade = entidades.find((e) => e.id === entidadeId);
  const [aberta, setAberta] = useState<Cat | null>(null);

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
          <p className="mt-1 break-words text-sm text-muted-foreground">{entidade?.nome ?? "…"} · pessoa física · {rotulo}</p>
        </div>
        <FiltroPeriodo />
      </header>

      {resumo.isError && <p role="alert" className="text-sm text-destructive">{(resumo.error as Error).message}</p>}

      <div className={cn("numeros space-y-6", atualizando && "atualizando")} aria-busy={atualizando}>
        <EntrouSaiu r={r} frase={frase} ate={ate} />

        <div className="grid grid-cols-1 gap-6 lg:grid-cols-12">
          <PorCategoria r={r} natureza="pagar" titulo="Gastos" onAbrir={setAberta} className="lg:col-span-7"
            rodape={podeOperar && faltam > 0 ? (
              <div className="mt-auto flex flex-wrap items-center justify-between gap-2 border-t px-4 py-3 text-xs sm:px-6">
                <Link to="/lancamentos?aba=classificar" className="font-medium text-amber-800 underline-offset-4 hover:underline">
                  {num(faltam, 0)} {faltam === 1 ? "linha" : "linhas"} do extrato a classificar
                </Link>
                <Link to="/lancamentos?aba=classificar" className="inline-flex items-center gap-1 underline-offset-4 hover:underline">
                  Classificar <ArrowRight className="size-3" aria-hidden />
                </Link>
              </div>
            ) : undefined} />
          <div className="min-w-0 space-y-6 lg:col-span-5">
            <PorCategoria r={r} natureza="receber" titulo="De onde veio" onAbrir={setAberta} />
            <ContasDoMes titulos={contas.data} carregando={contas.isLoading} erro={contas.error as Error | null} frase={frase} />
          </div>
        </div>
      </div>

      {aberta && de && ate && (
        <CategoriaDialog cat={aberta} entidadeId={entidadeId} de={de} ate={ate} frase={frase} podeMudar={podeOperar} onClose={() => setAberta(null)} />
      )}
    </div>
  );
}
