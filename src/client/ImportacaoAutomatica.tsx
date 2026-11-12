import { useQuery } from "@tanstack/react-query";
import { Link } from "react-router-dom";
import { formatDistanceToNow } from "date-fns";
import { ptBR } from "date-fns/locale";
import { Loader2 } from "lucide-react";
import { supabase } from "@/integrations/supabase/client";
import { cn } from "@/lib/utils";

// O que a importação automática do Bling (9042: webhook + varredura de hora em hora)
// fez com as últimas notas desta empresa. Só mostra: quem importa são as Edge Functions.

const ESTADOS: Record<string, { rotulo: string; cls: string }> = {
  importada: { rotulo: "Importada", cls: "text-emerald-700" },
  rascunho: { rotulo: "Em rascunho", cls: "text-amber-700" },
  pendente: { rotulo: "Aguardando", cls: "text-muted-foreground" },
  ignorada: { rotulo: "Ignorada", cls: "text-muted-foreground" },
  erro: { rotulo: "Erro", cls: "text-rose-700" },
  cancelada: { rotulo: "Cancelada no Bling", cls: "text-muted-foreground" }, // 9055
  excluida: { rotulo: "Excluída no Bling", cls: "text-muted-foreground" }, // 9063
};

// Linha de fn_bling_importacoes (9042). Tipada aqui até o types.ts ser regenerado
// com a 9042 aplicada (gerar exige o stack local, sem Docker por enquanto).
type LinhaImportacao = {
  bling_id: number | null; tipo: number | null; numero: string | null; origem: string | null;
  estado: string | null; mensagem: string | null; compra_id: string | null; venda_balcao_id: string | null;
  recebida_em: string | null; processada_em: string | null; ultima_varredura_em: string | null;
};

const ha = (quando: string) => formatDistanceToNow(new Date(quando), { addSuffix: true, locale: ptBR });

export function ImportacaoAutomatica({ entidadeId }: { entidadeId: string }) {
  const q = useQuery({
    queryKey: ["bling-importacoes", entidadeId],
    queryFn: async () => {
      const rpc = supabase.rpc as unknown as (fn: string, args: object) => PromiseLike<{ data: LinhaImportacao[] | null; error: Error | null }>;
      const { data, error } = await rpc.call(supabase, "fn_bling_importacoes", { p_entidade: entidadeId, p_limite: 8 });
      if (error) throw error;
      return data ?? [];
    },
    refetchInterval: 60_000,
  });

  if (q.isLoading) {
    return (
      <div className="flex items-center gap-2 text-xs text-muted-foreground">
        <Loader2 className="size-3.5 animate-spin" aria-hidden /> Carregando importação automática…
      </div>
    );
  }
  if (q.isError) return <p className="text-xs text-rose-700">{(q.error as Error).message}</p>;

  const linhas = q.data ?? [];
  const varredura = linhas[0]?.ultima_varredura_em ?? null;
  const notas = linhas.filter((l) => l.bling_id != null);

  return (
    <div className="space-y-2 rounded-md bg-muted/40 px-3 py-2.5 text-xs">
      <div className="flex flex-wrap items-baseline justify-between gap-2">
        <span className="font-medium">Importação automática</span>
        <span className="text-muted-foreground">
          {varredura ? `Última varredura ${ha(varredura)}` : "Nenhuma varredura ainda"}
        </span>
      </div>
      {notas.length === 0 ? (
        <p className="text-muted-foreground">Nenhuma nota recebida ainda. As notas emitidas no Bling entram sozinhas em Compras e Vendas.</p>
      ) : (
        <ul className="space-y-1">
          {notas.map((n) => {
            const e = ESTADOS[n.estado!] ?? { rotulo: n.estado, cls: "" };
            const destino = n.compra_id ? "/compras" : n.venda_balcao_id ? "/vendas" : null;
            return (
              <li key={n.bling_id} className="flex flex-wrap items-baseline gap-x-2">
                <span className="tabular-nums">
                  {n.tipo === 0 ? "Entrada" : n.tipo === 1 ? "Saída" : "NF-e"} nº {n.numero ?? "—"}
                </span>
                <span className={cn("font-medium", e.cls)}>
                  {destino ? <Link to={destino} className="underline-offset-2 hover:underline">{e.rotulo}</Link> : e.rotulo}
                </span>
                {n.mensagem && <span className="text-muted-foreground">{n.mensagem}</span>}
                <span className="ml-auto text-muted-foreground">{ha(n.processada_em ?? n.recebida_em!)}</span>
              </li>
            );
          })}
        </ul>
      )}
    </div>
  );
}
