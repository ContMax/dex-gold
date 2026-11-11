import { useState } from "react";
import { useMutation, useQuery } from "@tanstack/react-query";
import { toast } from "sonner";
import { supabase } from "@/integrations/supabase/client";
import { fetchAll } from "@/lib/fetchAll";
import { useAuth } from "@/hooks/useAuth";
import { useEntidade } from "@/hooks/useEntidade";
import { usePeriodo } from "@/hooks/usePeriodo";
import { invalidarFinanceiro, queryClient } from "@/lib/queryClient";
import { brl, data as fmtData } from "@/lib/format";
import { cn } from "@/lib/utils";
import { FiltroPeriodo } from "@/components/FiltroPeriodo";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { useCategoriasPf, useContasDoMes, useResumoPf, type ResumoPf } from "@/client/pf/dados";
import { ContasDoMes, EntrouSaiu, PorCategoria } from "@/client/pf/Pecas";
import { ClassificarExtrato } from "@/client/pf/ClassificarExtrato";
import { ContasFixas } from "@/client/pf/ContasFixas";

// "Pagar / Receber" da pessoa física vira "Gastos" (9059): para onde foi o
// dinheiro no período, sem aging nem saldo de banco. O que vem do extrato é
// classificado em "A classificar"; contas que se repetem, em "Contas fixas".

type Cat = ResumoPf["categorias"][number];

export function GastosPessoaFisica() {
  const { entidades, entidadeId } = useEntidade();
  const { somenteLeitura } = useAuth();
  const { de, ate, rotulo, frase } = usePeriodo();
  const entidade = entidades.find((e) => e.id === entidadeId);
  const [aba, setAba] = useState("resumo");
  const [aberta, setAberta] = useState<Cat | null>(null);

  const resumo = useResumoPf(entidadeId, de, ate);
  const contas = useContasDoMes(entidadeId, de, ate);
  const r = resumo.data;
  const faltam = r ? r.a_classificar.entradas_qtd + r.a_classificar.saidas_qtd : 0;

  return (
    <div className="space-y-6">
      <header className="flex flex-col gap-3 sm:flex-row sm:items-end sm:justify-between">
        <div>
          <h1 className="titulo-pagina">Gastos</h1>
          <p className="mt-1 text-sm text-muted-foreground">{entidade?.nome ?? "…"} · pessoa física · {rotulo}</p>
        </div>
        <FiltroPeriodo />
      </header>

      {resumo.isError && <p role="alert" className="text-sm text-destructive">{(resumo.error as Error).message}</p>}

      <EntrouSaiu r={r} frase={frase} ate={ate} />

      <Tabs value={aba} onValueChange={setAba}>
        <TabsList>
          <TabsTrigger value="resumo">Por categoria</TabsTrigger>
          {!somenteLeitura && (
            <TabsTrigger value="classificar">
              A classificar
              {faltam > 0 && <span className="ml-1.5 rounded-full bg-amber-100 px-1.5 text-[11px] font-semibold tabular-nums text-amber-900">{faltam}</span>}
            </TabsTrigger>
          )}
          {!somenteLeitura && <TabsTrigger value="fixas">Contas fixas</TabsTrigger>}
        </TabsList>

        <TabsContent value="resumo" className="mt-4">
          <div className="grid gap-6 lg:grid-cols-12">
            <PorCategoria r={r} natureza="pagar" titulo="Para onde foi" onAbrir={setAberta} className="lg:col-span-7" />
            <div className="space-y-6 lg:col-span-5">
              <PorCategoria r={r} natureza="receber" titulo="De onde veio" onAbrir={setAberta} />
              <ContasDoMes titulos={contas.data} carregando={contas.isLoading} erro={contas.error as Error | null} frase={frase} />
            </div>
          </div>
        </TabsContent>
        {!somenteLeitura && (
          <TabsContent value="classificar" className="mt-4">
            <ClassificarExtrato entidadeId={entidadeId} />
          </TabsContent>
        )}
        {!somenteLeitura && (
          <TabsContent value="fixas" className="mt-4">
            <ContasFixas entidadeId={entidadeId} />
          </TabsContent>
        )}
      </Tabs>

      {aberta && de && ate && (
        <CategoriaDialog cat={aberta} entidadeId={entidadeId} de={de} ate={ate} frase={frase} podeMudar={!somenteLeitura} onClose={() => setAberta(null)} />
      )}
    </div>
  );
}

// ---------------------------------------------------------------- o que entrou numa categoria

type Mov = {
  id: string; data: string; valor: number;
  conta: { nome: string } | null;
  lancamento: { id: string; descricao: string; categoria_id: string | null; automatico: boolean };
};

function CategoriaDialog({ cat, entidadeId, de, ate, frase, podeMudar, onClose }: {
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
          <div className="max-h-[60vh] overflow-y-auto">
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
