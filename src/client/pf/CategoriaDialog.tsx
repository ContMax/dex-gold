import { useState, type FormEvent } from "react";
import { useMutation, useQuery } from "@tanstack/react-query";
import { Pencil, Trash2 } from "lucide-react";
import { toast } from "sonner";
import { supabase } from "@/integrations/supabase/client";
import { fetchAll } from "@/lib/fetchAll";
import { invalidarFinanceiro, queryClient } from "@/lib/queryClient";
import { brl, data as fmtData } from "@/lib/format";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { useCategoriasPf, type ResumoPf } from "@/client/pf/dados";

// Os movimentos de uma categoria da pessoa física no período, abertos ao clicar
// em Gastos (Painel). Quem opera troca a categoria, edita ou exclui o movimento
// aqui (fn_editar_movimento / fn_excluir_movimento, 9084).

export type Cat = ResumoPf["categorias"][number];

type Mov = {
  id: string; data: string; valor: number;
  conta: { nome: string } | null;
  conciliacao: { id: string }[] | null;
  lancamento: { id: string; descricao: string; categoria_id: string | null; automatico: boolean };
};

function atualizar() {
  queryClient.invalidateQueries({ queryKey: ["pf"] });
  queryClient.invalidateQueries({ queryKey: ["conciliacao"] });
  invalidarFinanceiro();
}

export function CategoriaDialog({ cat, entidadeId, de, ate, frase, podeMudar, onClose }: {
  cat: Cat; entidadeId: string; de: string; ate: string; frase: string; podeMudar: boolean; onClose: () => void;
}) {
  const { folhas } = useCategoriasPf();
  const [aberto, setAberto] = useState<{ id: string; modo: "editar" | "excluir" } | null>(null);

  const movs = useQuery({
    queryKey: ["pf", "categoria", entidadeId, cat.categoria_id, de, ate],
    queryFn: () => fetchAll<Mov>((f, t) => {
      let q = supabase.from("baixa")
        .select("id, data, valor, conta:conta_id(nome), conciliacao(id), lancamento:lancamento_id!inner(id, descricao, categoria_id, automatico, entidade_id, cancelado)")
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
    onSuccess: () => { toast.success("Categoria trocada."); atualizar(); },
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
            {cat.qtd} {cat.qtd === 1 ? "movimento" : "movimentos"} {frase}.
            {podeMudar && " Categoria errada, valor errado ou lançado duas vezes? Corrija aqui."}
          </DialogDescription>
        </DialogHeader>
        {movs.isError ? (
          <p role="alert" className="text-sm text-destructive">{(movs.error as Error).message}</p>
        ) : movs.isLoading ? (
          <div className="h-40 animate-pulse rounded-md bg-muted motion-reduce:animate-none" />
        ) : lista.length === 0 ? (
          <p className="py-6 text-center text-sm text-muted-foreground">Nenhum movimento nesta categoria no período.</p>
        ) : (
          <ul className="max-h-[60dvh] divide-y overflow-y-auto">
            {lista.map((m) => {
              const modo = aberto?.id === m.id ? aberto.modo : null;
              const pode = podeMudar && !m.lancamento.automatico;
              return (
                <li key={m.id} className="py-2.5">
                  <div className="flex items-start justify-between gap-3">
                    <div className="min-w-0">
                      <p className="line-clamp-2 text-sm">{m.lancamento.descricao}</p>
                      <p className="text-xs text-muted-foreground">
                        <span className="tabular-nums">{fmtData(m.data)}</span>
                        {m.conta?.nome && <> · {m.conta.nome}</>}
                      </p>
                    </div>
                    <span className="shrink-0 whitespace-nowrap text-sm font-medium tabular-nums">{brl(m.valor)}</span>
                  </div>

                  {pode && !modo && (
                    <div className="mt-2 flex flex-wrap items-center gap-2">
                      <Select value={m.lancamento.categoria_id ?? ""} disabled={mudar.isPending}
                        onValueChange={(v) => mudar.mutate({ lancamentoId: m.lancamento.id, categoriaId: v })}>
                        <SelectTrigger className="h-8 w-48" aria-label="Categoria"><SelectValue placeholder="Categoria" /></SelectTrigger>
                        <SelectContent>{opcoes.map((c) => <SelectItem key={c.id} value={c.id}>{c.nome}</SelectItem>)}</SelectContent>
                      </Select>
                      <Button type="button" size="sm" variant="ghost" className="alvo-toque h-8 gap-1.5"
                        onClick={() => setAberto({ id: m.id, modo: "editar" })}>
                        <Pencil className="size-3.5" aria-hidden /> Editar
                      </Button>
                      <Button type="button" size="sm" variant="ghost" className="alvo-toque h-8 gap-1.5 text-destructive hover:text-destructive"
                        onClick={() => setAberto({ id: m.id, modo: "excluir" })}>
                        <Trash2 className="size-3.5" aria-hidden /> Excluir
                      </Button>
                    </div>
                  )}

                  {modo === "editar" && <EditarMovimento mov={m} onFim={() => setAberto(null)} />}
                  {modo === "excluir" && <ExcluirMovimento mov={m} onFim={() => setAberto(null)} />}
                </li>
              );
            })}
          </ul>
        )}
      </DialogContent>
    </Dialog>
  );
}

function EditarMovimento({ mov, onFim }: { mov: Mov; onFim: () => void }) {
  const doExtrato = (mov.conciliacao?.length ?? 0) > 0;
  const [descricao, setDescricao] = useState(mov.lancamento.descricao);
  const [data, setData] = useState(mov.data);
  const [valor, setValor] = useState(String(mov.valor));

  const salvar = useMutation({
    mutationFn: async () => {
      const { error } = await supabase.rpc("fn_editar_movimento", {
        p_baixa_id: mov.id, p_descricao: descricao, p_data: data, p_valor: Number(valor),
      });
      if (error) throw error;
    },
    onSuccess: () => { toast.success("Movimento alterado."); atualizar(); onFim(); },
    onError: (e: Error) => toast.error(e.message),
  });

  const ok = descricao.trim() !== "" && data !== "" && Number(valor) > 0;

  function handleSubmit(e: FormEvent) {
    e.preventDefault();
    if (ok && !salvar.isPending) salvar.mutate();
  }

  return (
    <form onSubmit={handleSubmit} className="mt-2 space-y-3 rounded-md border bg-muted/40 p-3">
      <div className="space-y-1">
        <Label htmlFor={`desc-${mov.id}`}>Descrição</Label>
        <Input id={`desc-${mov.id}`} value={descricao} onChange={(e) => setDescricao(e.target.value)} />
      </div>
      <div className="grid grid-cols-2 gap-3">
        <div className="space-y-1">
          <Label htmlFor={`data-${mov.id}`}>Data</Label>
          <Input id={`data-${mov.id}`} type="date" value={data} disabled={doExtrato} onChange={(e) => setData(e.target.value)} />
        </div>
        <div className="space-y-1">
          <Label htmlFor={`valor-${mov.id}`}>Valor</Label>
          <Input id={`valor-${mov.id}`} type="number" inputMode="decimal" step="0.01" min="0.01" value={valor} disabled={doExtrato}
            onChange={(e) => setValor(e.target.value)} />
        </div>
      </div>
      {doExtrato && (
        <p className="text-xs text-muted-foreground">Veio do extrato: data e valor seguem o banco. Para mudar, exclua e classifique de novo.</p>
      )}
      <div className="flex justify-end gap-2">
        <Button type="button" variant="outline" size="sm" onClick={onFim}>Voltar</Button>
        <Button type="submit" size="sm" disabled={!ok || salvar.isPending}>Salvar</Button>
      </div>
    </form>
  );
}

function ExcluirMovimento({ mov, onFim }: { mov: Mov; onFim: () => void }) {
  const doExtrato = (mov.conciliacao?.length ?? 0) > 0;
  const [motivo, setMotivo] = useState("Lançado em duplicidade");

  const excluir = useMutation({
    mutationFn: async () => {
      const { error } = await supabase.rpc("fn_excluir_movimento", { p_baixa_id: mov.id, p_motivo: motivo });
      if (error) throw error;
    },
    onSuccess: () => { toast.success("Movimento excluído."); atualizar(); onFim(); },
    onError: (e: Error) => toast.error(e.message),
  });

  function handleSubmit(e: FormEvent) {
    e.preventDefault();
    if (!excluir.isPending) excluir.mutate();
  }

  return (
    <form onSubmit={handleSubmit} className="mt-2 space-y-3 rounded-md border border-destructive/40 bg-destructive/5 p-3">
      <p className="text-sm">
        Excluir <strong>{brl(mov.valor)}</strong> de {fmtData(mov.data)}? O pagamento sai e o lançamento fica cancelado, com o motivo.
        {doExtrato && " A linha do extrato volta para A classificar."}
      </p>
      <div className="space-y-1">
        <Label htmlFor={`motivo-${mov.id}`}>Motivo</Label>
        <Input id={`motivo-${mov.id}`} value={motivo} onChange={(e) => setMotivo(e.target.value)} />
      </div>
      <div className="flex justify-end gap-2">
        <Button type="button" variant="outline" size="sm" onClick={onFim}>Voltar</Button>
        <Button type="submit" variant="destructive" size="sm" disabled={excluir.isPending}>Excluir</Button>
      </div>
    </form>
  );
}
