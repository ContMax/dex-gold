import { useState, type FormEvent } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import { supabase } from "@/integrations/supabase/client";
import { num } from "@/lib/format";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";

// Peso à mão na aba Vendas. O peso é do item (9056); a coluna da lista mostra a
// soma. O banco deixa mudar só o peso em venda confirmada (trava da 9056).

const FRETE = "Frete e acréscimos da NF-e"; // linha da importação, sem peso

// Aceita "4,2", "4.2" e "1.234,5". Vazio é sem peso (null); undefined é inválido.
function lerPeso(texto: string): number | null | undefined {
  const t = texto.trim();
  if (!t) return null;
  const n = Math.round(Number(t.includes(",") ? t.replace(/\./g, "").replace(",", ".") : t) * 1000) / 1000;
  return n > 0 && Number.isFinite(n) ? n : undefined;
}

export function PesoVendaDialog({ venda, onClose }: { venda: { id: string; numero: number | null }; onClose: () => void }) {
  const cache = useQueryClient();
  // Só o que foi digitado; o resto mostra o que está no banco.
  const [digitado, setDigitado] = useState<Record<string, string>>({});

  const itens = useQuery({
    queryKey: ["venda-itens", venda.id],
    gcTime: 0,
    queryFn: async () => {
      const { data, error } = await supabase.from("venda_balcao_item")
        .select("id, descricao, quantidade, peso_g")
        .eq("venda_balcao_id", venda.id)
        .order("created_at").order("id");
      if (error) throw error;
      return data.filter((i) => i.descricao !== FRETE);
    },
  });

  const linhas = (itens.data ?? []).map((i) => {
    const texto = digitado[i.id] ?? (i.peso_g == null ? "" : String(i.peso_g).replace(".", ","));
    return { ...i, texto, novo: digitado[i.id] === undefined ? i.peso_g : lerPeso(texto) };
  });
  const invalido = linhas.some((l) => l.novo === undefined);
  const alteradas = linhas.filter((l) => l.novo !== undefined && l.novo !== l.peso_g);

  const salvar = useMutation({
    mutationFn: async () => {
      for (const l of alteradas) {
        const { data, error } = await supabase.from("venda_balcao_item")
          .update({ peso_g: l.novo }).eq("id", l.id).select("id");
        if (error) throw error;
        // Update barrado pelo RLS não dá erro: volta sem linha.
        if (!data.length) throw new Error("O peso não foi gravado: seu login não pode alterar esta venda.");
      }
    },
    onSuccess: () => {
      toast.success(`Peso da venda nº ${venda.numero} atualizado.`);
      onClose();
    },
    onError: (e: Error) => toast.error(e.message),
    onSettled: () => cache.invalidateQueries({ queryKey: ["vendas"] }),
  });

  function handleSubmit(e: FormEvent) {
    e.preventDefault();
    if (!invalido && alteradas.length && !salvar.isPending) salvar.mutate();
  }

  return (
    <Dialog open onOpenChange={(o) => !o && onClose()}>
      <DialogContent className="max-w-lg">
        <DialogHeader>
          <DialogTitle>Peso da venda nº {venda.numero}</DialogTitle>
          <DialogDescription>
            Gramas de cada item (o total do item, não por unidade). Deixe em branco o item sem peso.
          </DialogDescription>
        </DialogHeader>
        <form onSubmit={handleSubmit} className="space-y-4">
          <div className="max-h-[50dvh] space-y-3 overflow-y-auto p-1">
            {itens.isLoading && <p className="text-sm text-muted-foreground">Carregando…</p>}
            {itens.isError && <p className="text-sm text-destructive">{itens.error.message}</p>}
            {itens.isSuccess && linhas.length === 0 && <p className="text-sm text-muted-foreground">Esta venda não tem itens com peso.</p>}
            {linhas.map((l) => (
              <label key={l.id} className="flex items-center gap-3">
                <span className="min-w-0 flex-1 text-sm">
                  <span className="block">{l.descricao}</span>
                  <span className="block text-xs text-muted-foreground">quantidade {num(l.quantidade, l.quantidade % 1 ? 3 : 0)}</span>
                </span>
                <Input
                  className="w-28 text-right tabular-nums"
                  inputMode="decimal"
                  value={l.texto}
                  aria-invalid={l.novo === undefined}
                  onChange={(e) => setDigitado((d) => ({ ...d, [l.id]: e.target.value }))}
                />
                <span className="text-sm text-muted-foreground">g</span>
              </label>
            ))}
          </div>
          {invalido && <p role="alert" className="text-sm text-destructive">Use um peso maior que zero, como 4,2, ou deixe em branco.</p>}
          <DialogFooter>
            <Button type="button" variant="outline" onClick={onClose}>Voltar</Button>
            <Button type="submit" disabled={invalido || !alteradas.length || salvar.isPending}>Salvar peso</Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
