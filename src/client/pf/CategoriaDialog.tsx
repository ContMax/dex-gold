import { useMutation, useQuery } from "@tanstack/react-query";
import { toast } from "sonner";
import { supabase } from "@/integrations/supabase/client";
import { fetchAll } from "@/lib/fetchAll";
import { invalidarFinanceiro, queryClient } from "@/lib/queryClient";
import { brl, data as fmtData } from "@/lib/format";
import { cn } from "@/lib/utils";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { useCategoriasPf, type ResumoPf } from "@/client/pf/dados";

// Os movimentos de uma categoria da pessoa física no período, abertos ao clicar
// em Gastos (Painel). Quem opera troca a categoria de um lançamento errado aqui.

export type Cat = ResumoPf["categorias"][number];


type Mov = {
  id: string; data: string; valor: number;
  conta: { nome: string } | null;
  lancamento: { id: string; descricao: string; categoria_id: string | null; automatico: boolean };
};

export function CategoriaDialog({ cat, entidadeId, de, ate, frase, podeMudar, onClose }: {
  cat: Cat; entidadeId: string; de: string; ate: string; frase: string; podeMudar: boolean; onClose: () => void;
}) {
  const { folhas } = useCategoriasPf();

  const movs = useQuery({
    queryKey: ["pf", "categoria", entidadeId, cat.categoria_id, de, ate],
    queryFn: () => fetchAll<Mov>((f, t) => {
      let q = supabase.from("baixa")
        .select("id, data, valor, conta:conta_id(nome), lancamento:lancamento_id!inner(id, descricao, categoria_id, automatico, entidade_id, cancelado)")
        .eq("lancamento.entidade_id", entidadeId).eq("lancamento.cancelado", false)
        .gte("data", de).lte("data", ate);
      q = cat.categoria_id ? q.eq("lancamento.categoria_id", cat.categoria_id) : q.is("lancamento.categoria_id", null);
      return q.order("data").order("id").range(f, t).returns<Mov[]>();
    }),
  });

  const mudar = useMutation({
    mutationFn: async ({ lancamentoId, categoriaId }: { lancamentoId: string; categoriaId: string }) => {
      const { error } = await supabase.from("lancamento").update({ categoria_id: categoriaId }).eq("id", lancamentoId);
      if (error) throw error;
    },
    onSuccess: () => {
      toast.success("Categoria trocada.");
      queryClient.invalidateQueries({ queryKey: ["pf"] });
      invalidarFinanceiro();
    },
    onError: (e: Error) => toast.error(e.message),
  });

  const opcoes = folhas.filter((c) => c.natureza === cat.natureza);
  const lista = movs.data ?? [];

  return (
    <Dialog open onOpenChange={(o) => !o && onClose()}>
      <DialogContent className="max-w-3xl">
        <DialogHeader>
          <DialogTitle>{cat.nome ?? "Sem categoria"} · {brl(cat.total)}</DialogTitle>
          <DialogDescription>
            {cat.qtd} {cat.qtd === 1 ? "movimento" : "movimentos"} {frase}.{podeMudar && " Lançou na categoria errada? Troque aqui."}
          </DialogDescription>
        </DialogHeader>
        {movs.isError ? (
          <p role="alert" className="text-sm text-destructive">{(movs.error as Error).message}</p>
        ) : movs.isLoading ? (
          <div className="h-40 animate-pulse rounded-md bg-muted motion-reduce:animate-none" />
        ) : (
          <div className="max-h-[60dvh] overflow-y-auto">
            <table className="w-full text-sm">
              <tbody>
                {lista.map((m) => (
                  <tr key={m.id} className="border-b last:border-b-0">
                    <td className="whitespace-nowrap py-2 pr-3 tabular-nums text-muted-foreground">{fmtData(m.data)}</td>
                    <td className="px-3 py-2">
                      <span className="line-clamp-2">{m.lancamento.descricao}</span>
                      <span className="text-xs text-muted-foreground">{m.conta?.nome}</span>
                    </td>
                    <td className="whitespace-nowrap px-3 py-2 text-right font-medium tabular-nums">{brl(m.valor)}</td>
                    {podeMudar && (
                      <td className="py-2 pl-3">
                        {!m.lancamento.automatico && (
                          <Select value={m.lancamento.categoria_id ?? ""} disabled={mudar.isPending}
                            onValueChange={(v) => mudar.mutate({ lancamentoId: m.lancamento.id, categoriaId: v })}>
                            <SelectTrigger className={cn("h-8 w-48")} aria-label="Categoria"><SelectValue placeholder="Categoria" /></SelectTrigger>
                            <SelectContent>{opcoes.map((c) => <SelectItem key={c.id} value={c.id}>{c.nome}</SelectItem>)}</SelectContent>
                          </Select>
                        )}
                      </td>
                    )}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </DialogContent>
    </Dialog>
  );
}
