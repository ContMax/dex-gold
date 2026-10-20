import { useEffect, useState } from "react";
import { useMutation, useQuery } from "@tanstack/react-query";
import { toast } from "sonner";
import { supabase, type Tables, type Views } from "@/integrations/supabase/client";
import { queryClient } from "@/lib/queryClient";
import { num } from "@/lib/format";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";

// O teor da compra (9043). A NF-e traz o peso bruto, não o teor: ele vem do
// balcão, em gramas por teor, como nas colunas da PLANILHA V.O.

type Compra = Views<"vw_compra">;

// Linha de fn_teores_periodo (9043). Tipadas aqui até o types.ts ser regenerado.
type LinhaTeor = { teor_id: number | null; rotulo: string; ordem: number; gramas_brutas: number; gramas_finas: number | null; compras: number };

type Rpc<T> = (fn: string, args: object) => PromiseLike<{ data: T | null; error: Error | null }>;
const rpc = <T,>(fn: string, args: object) => (supabase.rpc as unknown as Rpc<T>).call(supabase, fn, args);

// Aceita "4,2", "4.2" e "1.234,5". Vazio é zero: o teor não entra.
const lerGramas = (v: string) => {
  const t = v.trim();
  return Number(t.includes(",") ? t.replace(/\./g, "").replace(",", ".") : t) || 0;
};

export function useTeoresOuro() {
  return useQuery({
    queryKey: ["teores"],
    staleTime: Infinity,
    queryFn: async () => {
      const { data, error } = await supabase.from("teor").select("*").eq("metal", "ouro").order("ordem");
      if (error) throw error;
      return data as Tables<"teor">[];
    },
  });
}

export function TeorDialog({ compra, onOpenChange }: { compra: Compra | null; onOpenChange: (aberto: boolean) => void }) {
  const teores = useTeoresOuro();
  const [gramas, setGramas] = useState<Record<number, string>>({});

  const itens = useQuery({
    queryKey: ["compra_item", compra?.id],
    enabled: !!compra?.id,
    queryFn: async () => {
      const { data, error } = await supabase.from("compra_item").select("teor_id, gramas_brutas").eq("compra_id", compra!.id!);
      if (error) throw error;
      return data;
    },
  });

  useEffect(() => {
    if (!itens.data) return;
    setGramas(Object.fromEntries(itens.data.map((i) => [i.teor_id, String(i.gramas_brutas).replace(".", ",")])));
  }, [itens.data]);

  const preenchidos = (teores.data ?? [])
    .map((t) => ({ teor_id: t.id, gramas: lerGramas(gramas[t.id] ?? "") }))
    .filter((i) => i.gramas > 0);
  // Pré-visualização do que se digita; quem confere de verdade é a função.
  const soma = preenchidos.reduce((s, i) => s + i.gramas, 0);
  const peso = compra?.peso_bruto_g ?? null;
  const falta = peso != null ? Math.round((peso - soma) * 1000) / 1000 : null;
  const fecha = falta == null || Math.abs(falta) <= 0.05;

  const salvar = useMutation({
    mutationFn: async () => {
      const { error } = await rpc<null>("fn_definir_teores_compra", { p_compra_id: compra!.id, p_itens: preenchidos });
      if (error) throw error;
    },
    onSuccess: () => {
      toast.success(preenchidos.length ? "Teor salvo." : "Teor removido.");
      for (const k of ["compras", "compra_item", "teores_periodo"]) queryClient.invalidateQueries({ queryKey: [k] });
      onOpenChange(false);
    },
    onError: (e: Error) => toast.error(e.message),
  });

  return (
    <Dialog open={!!compra} onOpenChange={onOpenChange}>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>Teor da compra</DialogTitle>
          <DialogDescription>
            {compra?.pessoa_nome} · NF {compra?.nf_entrada ?? "s/n"}
            {peso != null && <> · nota com <b className="text-foreground">{num(peso, 1)} g</b></>}
          </DialogDescription>
        </DialogHeader>
        <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
          {(teores.data ?? []).map((t) => (
            <div key={t.id} className="space-y-1">
              <Label htmlFor={`teor-${t.id}`}>{t.rotulo}</Label>
              <Input
                id={`teor-${t.id}`}
                inputMode="decimal"
                placeholder="0,0"
                className="text-right tabular-nums"
                value={gramas[t.id] ?? ""}
                onChange={(e) => setGramas((g) => ({ ...g, [t.id]: e.target.value }))}
              />
            </div>
          ))}
        </div>
        <div className="text-sm tabular-nums" aria-live="polite">
          Soma <b>{num(soma, 1)} g</b>
          {falta != null && !fecha && (
            <span className="text-destructive"> · {falta > 0 ? `faltam ${num(falta, 1)} g` : `sobram ${num(-falta, 1)} g`} para fechar a nota</span>
          )}
          {falta != null && fecha && preenchidos.length > 0 && <span className="text-muted-foreground"> · fecha com a nota</span>}
        </div>
        <DialogFooter>
          <Button variant="outline" onClick={() => onOpenChange(false)}>Cancelar</Button>
          <Button onClick={() => salvar.mutate()} disabled={!fecha || salvar.isPending || itens.isLoading}>
            {salvar.isPending ? "Salvando…" : "Salvar"}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

/** Gramas por teor no período, e o peso das compras que ainda estão sem teor. */
export function ResumoTeores({ entidadeId, de, ate }: { entidadeId: string | null | undefined; de: string | null | undefined; ate: string | null | undefined }) {
  const resumo = useQuery({
    queryKey: ["teores_periodo", entidadeId, de, ate],
    enabled: !!entidadeId,
    queryFn: async () => {
      const { data, error } = await rpc<LinhaTeor[]>("fn_teores_periodo", { p_entidade: entidadeId, p_de: de ?? undefined, p_ate: ate ?? undefined });
      if (error) throw error;
      return data ?? [];
    },
  });
  if (!resumo.data?.length) return null;
  return (
    <div className="flex flex-wrap gap-2 text-sm tabular-nums">
      {resumo.data.map((l) => (
        <div
          key={l.teor_id ?? "sem"}
          className={l.teor_id == null ? "rounded-md border border-dashed px-3 py-1.5 text-muted-foreground" : "rounded-md border bg-background px-3 py-1.5"}
          title={`${l.compras} ${l.compras === 1 ? "compra" : "compras"}`}
        >
          <span className={l.teor_id == null ? "" : "text-muted-foreground"}>{l.rotulo}</span>{" "}
          <b className={l.teor_id == null ? "font-medium" : "text-foreground"}>{num(l.gramas_brutas, 1)} g</b>
          {l.teor_id == null && <> · {l.compras} {l.compras === 1 ? "compra" : "compras"}</>}
        </div>
      ))}
    </div>
  );
}
