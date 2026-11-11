import { useState } from "react";
import { useMutation, useQuery } from "@tanstack/react-query";
import { toast } from "sonner";
import { supabase } from "@/integrations/supabase/client";
import type { Database } from "@/integrations/supabase/types";
import { useContas } from "@/hooks/useCadastros";
import { invalidarFinanceiro, queryClient } from "@/lib/queryClient";
import { brl } from "@/lib/format";
import { cn } from "@/lib/utils";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { useCategoriasPf } from "@/client/pf/dados";

// Contas fixas (9059): cadastra uma vez, o banco gera o título de cada mês
// (fn_gerar_lancamentos_fixos, pg_cron às 06:10) e o extrato só confirma o
// pagamento em "A classificar". Não se apaga: desativa, e os títulos futuros
// sem baixa são cancelados.

type Modelo = Database["public"]["Tables"]["lancamento_modelo"]["Row"];

export function ContasFixas({ entidadeId }: { entidadeId: string }) {
  const { folhas } = useCategoriasPf();
  const contas = useContas(entidadeId);
  const [editar, setEditar] = useState<Modelo | "novo" | null>(null);

  const modelos = useQuery({
    queryKey: ["pf", "fixas", entidadeId],
    enabled: !!entidadeId,
    queryFn: async () => {
      const { data, error } = await supabase.from("lancamento_modelo").select("*")
        .eq("entidade_id", entidadeId).order("ativo", { ascending: false }).order("dia").order("descricao");
      if (error) throw error;
      return data;
    },
  });

  const alternar = useMutation({
    mutationFn: async (m: Modelo) => {
      const { error } = await supabase.from("lancamento_modelo").update({ ativo: !m.ativo }).eq("id", m.id);
      if (error) throw error;
      return !m.ativo;
    },
    onSuccess: (ativo) => {
      toast.success(ativo ? "Conta fixa reativada." : "Conta fixa desativada. Os meses futuros sem pagamento foram cancelados.");
      queryClient.invalidateQueries({ queryKey: ["pf"] });
      invalidarFinanceiro();
    },
    onError: (e: Error) => toast.error(e.message),
  });

  const nomeCat = (id: string) => folhas.find((c) => c.id === id)?.nome ?? "—";
  const nomeConta = (id: string | null) => (id ? contas.data?.find((c) => c.id === id)?.nome ?? "—" : "qualquer conta");
  const lista = modelos.data ?? [];

  return (
    <section className="rounded-lg border bg-background shadow-sm">
      <div className="flex flex-wrap items-start justify-between gap-3 border-b px-6 py-4">
        <div>
          <h2 className="text-lg font-semibold">Contas fixas</h2>
          <p className="mt-1 max-w-2xl text-sm text-muted-foreground">
            Aluguel, condomínio, luz, funcionários: cadastre uma vez e a conta aparece todo mês como "a vencer".
            Quando o pagamento chega no extrato, ela é baixada em "A classificar". Luz e água podem variar: marque "valor muda".
          </p>
        </div>
        <Button onClick={() => setEditar("novo")}>Nova conta fixa</Button>
      </div>

      {modelos.isError ? (
        <p role="alert" className="p-6 text-sm text-destructive">{(modelos.error as Error).message}</p>
      ) : modelos.isLoading ? (
        <div className="m-6 h-24 animate-pulse rounded-md bg-muted motion-reduce:animate-none" />
      ) : lista.length === 0 ? (
        <p className="p-6 text-center text-sm text-muted-foreground">Nenhuma conta fixa cadastrada.</p>
      ) : (
        <div className="overflow-x-auto">
          <table className="w-full text-sm">
            <thead>
              <tr className="border-b text-left text-muted-foreground">
                <th className="py-2 pl-6 pr-3 font-medium">Dia</th>
                <th className="px-3 py-2 font-medium">Conta</th>
                <th className="px-3 py-2 font-medium">Categoria</th>
                <th className="hidden px-3 py-2 font-medium md:table-cell">Paga por</th>
                <th className="px-3 py-2 text-right font-medium">Valor</th>
                <th className="py-2 pl-3 pr-6" />
              </tr>
            </thead>
            <tbody>
              {lista.map((m) => (
                <tr key={m.id} className={cn("border-b last:border-b-0", !m.ativo && "text-muted-foreground")}>
                  <td className="py-2 pl-6 pr-3 tabular-nums">{m.dia}</td>
                  <td className="px-3 py-2">{m.descricao}{!m.ativo && <span className="ml-2 text-xs">(desativada)</span>}</td>
                  <td className="px-3 py-2 text-muted-foreground">{nomeCat(m.categoria_id)}</td>
                  <td className="hidden px-3 py-2 text-muted-foreground md:table-cell">{nomeConta(m.conta_id)}</td>
                  <td className="whitespace-nowrap px-3 py-2 text-right tabular-nums">
                    {m.valor_variavel && <span className="mr-1 text-xs text-muted-foreground">~</span>}{brl(m.valor_previsto)}
                  </td>
                  <td className="whitespace-nowrap py-2 pl-3 pr-6 text-right">
                    {m.ativo && <Button size="sm" variant="ghost" onClick={() => setEditar(m)}>Editar</Button>}
                    <Button size="sm" variant="ghost" className={cn(m.ativo && "text-destructive")} disabled={alternar.isPending}
                      onClick={() => alternar.mutate(m)}>{m.ativo ? "Desativar" : "Reativar"}</Button>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}

      {editar && <ModeloDialog entidadeId={entidadeId} modelo={editar === "novo" ? null : editar} onClose={() => setEditar(null)} />}
    </section>
  );
}

function ModeloDialog({ entidadeId, modelo, onClose }: { entidadeId: string; modelo: Modelo | null; onClose: () => void }) {
  const { folhas } = useCategoriasPf();
  const contas = useContas(entidadeId);
  const [descricao, setDescricao] = useState(modelo?.descricao ?? "");
  const [categoriaId, setCategoriaId] = useState(modelo?.categoria_id ?? "");
  const [valor, setValor] = useState(modelo ? String(modelo.valor_previsto) : "");
  const [variavel, setVariavel] = useState(modelo?.valor_variavel ?? false);
  const [dia, setDia] = useState(modelo ? String(modelo.dia) : "");
  const [contaId, setContaId] = useState(modelo?.conta_id ?? "qualquer");
  const [padrao, setPadrao] = useState(modelo?.padrao ?? "");

  const diaNum = Number(dia);
  const valido = descricao.trim() !== "" && !!categoriaId && Number(valor) > 0 && Number.isInteger(diaNum) && diaNum >= 1 && diaNum <= 31;

  const salvar = useMutation({
    mutationFn: async () => {
      const campos = {
        descricao: descricao.trim(), categoria_id: categoriaId, valor_previsto: Number(valor), valor_variavel: variavel,
        dia: diaNum, conta_id: contaId === "qualquer" ? null : contaId, padrao: padrao.trim() || null,
      };
      const { error } = modelo
        ? await supabase.from("lancamento_modelo").update(campos).eq("id", modelo.id)
        : await supabase.from("lancamento_modelo").insert({ ...campos, entidade_id: entidadeId });
      if (error) throw error;
    },
    onSuccess: () => {
      toast.success(modelo ? "Conta fixa atualizada (os meses futuros sem pagamento também)." : "Conta fixa criada: este mês e o próximo já aparecem.");
      queryClient.invalidateQueries({ queryKey: ["pf"] });
      invalidarFinanceiro();
      onClose();
    },
    onError: (e: Error) => toast.error(e.message),
  });

  return (
    <Dialog open onOpenChange={(o) => !o && onClose()}>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>{modelo ? "Editar conta fixa" : "Nova conta fixa"}</DialogTitle>
          <DialogDescription>Gera uma conta a pagar por mês, no dia escolhido.</DialogDescription>
        </DialogHeader>
        <div className="grid grid-cols-2 gap-3">
          <div className="col-span-2 space-y-1">
            <Label htmlFor="fx-desc">Descrição</Label>
            <Input id="fx-desc" value={descricao} onChange={(e) => setDescricao(e.target.value)} placeholder="Ex.: Condomínio" />
          </div>
          <div className="col-span-2 space-y-1">
            <Label>Categoria</Label>
            <Select value={categoriaId} onValueChange={setCategoriaId}>
              <SelectTrigger><SelectValue placeholder="Escolha a categoria" /></SelectTrigger>
              <SelectContent>{folhas.filter((c) => c.natureza === "pagar").map((c) => <SelectItem key={c.id} value={c.id}>{c.nome}</SelectItem>)}</SelectContent>
            </Select>
          </div>
          <div className="space-y-1">
            <Label htmlFor="fx-valor">Valor previsto</Label>
            <Input id="fx-valor" type="number" step="0.01" min="0.01" value={valor} onChange={(e) => setValor(e.target.value)} />
          </div>
          <div className="space-y-1">
            <Label htmlFor="fx-dia">Dia do vencimento</Label>
            <Input id="fx-dia" type="number" min="1" max="31" value={dia} onChange={(e) => setDia(e.target.value)} />
          </div>
          <label className="col-span-2 flex items-center gap-2 text-sm">
            <input type="checkbox" checked={variavel} onChange={(e) => setVariavel(e.target.checked)} />
            Valor muda todo mês (luz, água): o valor pago no extrato substitui o previsto.
          </label>
          <div className="space-y-1">
            <Label>Paga por</Label>
            <Select value={contaId} onValueChange={setContaId}>
              <SelectTrigger><SelectValue /></SelectTrigger>
              <SelectContent>
                <SelectItem value="qualquer">Qualquer conta</SelectItem>
                {(contas.data ?? []).map((c) => <SelectItem key={c.id} value={c.id}>{c.nome}</SelectItem>)}
              </SelectContent>
            </Select>
          </div>
          <div className="space-y-1">
            <Label htmlFor="fx-padrao">Como aparece no extrato</Label>
            <Input id="fx-padrao" value={padrao} onChange={(e) => setPadrao(e.target.value)} placeholder="Ex.: AUXILIADORA PREDIAL" />
          </div>
        </div>
        <p className="text-xs text-muted-foreground">
          "Como aparece no extrato" é opcional: sem ele, a conta é reconhecida pelo valor (até 30% de diferença) e pela data.
        </p>
        <DialogFooter>
          <Button variant="outline" onClick={onClose}>Cancelar</Button>
          <Button disabled={!valido || salvar.isPending} onClick={() => salvar.mutate()}>Salvar</Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
