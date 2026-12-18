import { useEffect, useState } from "react";
import { useMutation, useQuery } from "@tanstack/react-query";
import { toast } from "sonner";
import { supabase, type Tables, type Views } from "@/integrations/supabase/client";
import { queryClient } from "@/lib/queryClient";
import { brl, num } from "@/lib/format";
import { fetchAll } from "@/lib/fetchAll";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";

// O teor da compra (9043). A NF-e traz o peso bruto, não o teor: ele vem do
// balcão, em gramas por teor, como nas colunas da PLANILHA V.O.
// Ouro puro = gramas × pureza (tabela da 9050, docs/client/calculo-ouro-puro.md).
// A prata e os outros metais somam no peso da nota, mas não no ouro puro.

type Compra = Views<"vw_compra">;

// Linha de fn_teores_periodo (9050).
export type LinhaTeor = { teor_id: number | null; metal: string | null; rotulo: string; ordem: number; gramas_brutas: number; gramas_finas: number | null; compras: number };

type Rpc<T> = (fn: string, args: object) => PromiseLike<{ data: T | null; error: Error | null }>;
const rpc = <T,>(fn: string, args: object) => (supabase.rpc as unknown as Rpc<T>).call(supabase, fn, args);

// Aceita "4,2", "4.2" e "1.234,5". Vazio é zero: o teor não entra.
export const lerGramas = (v: string) => {
  const t = v.trim();
  return Number(t.includes(",") ? t.replace(/\./g, "").replace(",", ".") : t) || 0;
};

export function useTeoresCompra() {
  return useQuery({
    queryKey: ["teores", "compra"],
    staleTime: Infinity,
    queryFn: async () => {
      const { data, error } = await supabase.from("teor").select("*").in("metal", ["ouro", "prata", "outros"]).order("ordem");
      if (error) throw error;
      return data as Tables<"teor">[];
    },
  });
}

export function TeorDialog({ compra, onOpenChange }: { compra: Compra | null; onOpenChange: (aberto: boolean) => void }) {
  const teores = useTeoresCompra();
  const [gramas, setGramas] = useState<Record<number, string>>({});
  const ouro = (teores.data ?? []).filter((t) => t.metal === "ouro");
  const naoOuro = (teores.data ?? []).filter((t) => t.metal !== "ouro");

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
  const ouroPuro = ouro.reduce((s, t) => s + lerGramas(gramas[t.id] ?? "") * t.pureza, 0);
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
          {ouro.map((t) => {
            const puro = lerGramas(gramas[t.id] ?? "") * t.pureza;
            return (
              <div key={t.id} className="space-y-1">
                <Label htmlFor={`teor-${t.id}`} className="flex items-baseline justify-between gap-2">
                  {t.rotulo}
                  <span className="text-xs font-normal tabular-nums text-muted-foreground">{num(t.pureza, 2)}</span>
                </Label>
                <Input
                  id={`teor-${t.id}`}
                  inputMode="decimal"
                  placeholder="0,0"
                  className="text-right tabular-nums"
                  value={gramas[t.id] ?? ""}
                  onChange={(e) => setGramas((g) => ({ ...g, [t.id]: e.target.value }))}
                />
                <p className="h-4 text-right text-xs tabular-nums text-muted-foreground">
                  {puro > 0 && <>{num(puro, 2)} g puro</>}
                </p>
              </div>
            );
          })}
        </div>
        {naoOuro.length > 0 && (
          <div className="grid grid-cols-2 gap-3 border-t pt-3 sm:grid-cols-4">
            {naoOuro.map((t) => (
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
        )}
        <div className="text-sm tabular-nums" aria-live="polite">
          Soma <b>{num(soma, 1)} g</b> · Ouro puro <b>{num(ouroPuro, 2)} g</b>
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

/** fn_teores_periodo no período: o resumo da tela e o relatório em PDF leem o mesmo cache. */
export function useTeoresPeriodo(entidadeId: string | null | undefined, de: string | null | undefined, ate: string | null | undefined) {
  return useQuery({
    queryKey: ["teores_periodo", entidadeId, de, ate],
    enabled: !!entidadeId,
    queryFn: async () => {
      const { data, error } = await rpc<LinhaTeor[]>("fn_teores_periodo", { p_entidade: entidadeId, p_de: de ?? undefined, p_ate: ate ?? undefined });
      if (error) throw error;
      return data ?? [];
    },
  });
}

export type ValoresPeriodo = { ouro: number; porTeor: Record<number, number> };
type ItemValor = { compra_id: string; teor_id: number; compra: { valor_pago: number } };

/**
 * Valor pago das compras confirmadas no período, para o resumo e o PDF. A nota
 * tem um valor só: compra com algum ouro conta inteira no ouro (mesmo com prata
 * junto); sem ouro, vai para o primeiro metal dela (teor.ordem). Sem teor, fora.
 */
export function useValoresPeriodo(entidadeId: string | null | undefined, de: string | null | undefined, ate: string | null | undefined) {
  const teores = useTeoresCompra();
  return useQuery({
    // Começa com "compra_item": o TeorDialog invalida ao salvar.
    queryKey: ["compra_item", "valores", entidadeId, de, ate],
    enabled: !!entidadeId && !!teores.data,
    queryFn: async (): Promise<ValoresPeriodo> => {
      const itens = await fetchAll<ItemValor>((f, t) => {
        let q = supabase
          .from("compra_item")
          .select("compra_id, teor_id, compra!inner(entidade_id, data, situacao, valor_pago)")
          .eq("compra.entidade_id", entidadeId!)
          .eq("compra.situacao", "confirmada");
        if (de && ate) q = q.gte("compra.data", de).lte("compra.data", ate);
        return q.order("compra_id").order("teor_id").range(f, t) as unknown as PromiseLike<{ data: ItemValor[] | null; error: { message: string } | null }>;
      });
      const teor = new Map((teores.data ?? []).map((x) => [x.id, x]));
      const porCompra = new Map<string, { valor: number; teores: number[] }>();
      for (const i of itens) {
        const c = porCompra.get(i.compra_id) ?? { valor: Number(i.compra.valor_pago) || 0, teores: [] };
        c.teores.push(i.teor_id);
        porCompra.set(i.compra_id, c);
      }
      const res: ValoresPeriodo = { ouro: 0, porTeor: {} };
      for (const c of porCompra.values()) {
        if (c.teores.some((id) => teor.get(id)?.metal === "ouro")) {
          res.ouro += c.valor;
        } else {
          const primeiro = [...c.teores].sort((a, b) => (teor.get(a)?.ordem ?? 999) - (teor.get(b)?.ordem ?? 999))[0];
          res.porTeor[primeiro] = (res.porTeor[primeiro] ?? 0) + c.valor;
        }
      }
      return res;
    },
  });
}

/**
 * Gramas por teor no período (só compras confirmadas, 9057): bruto e ouro puro
 * (bruto × pureza, gravado em compra_item). Prata, outros metais e compras sem
 * teor aparecem à parte, fora do ouro puro.
 */
export function ResumoTeores({ entidadeId, de, ate }: { entidadeId: string | null | undefined; de: string | null | undefined; ate: string | null | undefined }) {
  const resumo = useTeoresPeriodo(entidadeId, de, ate);
  const valores = useValoresPeriodo(entidadeId, de, ate);
  if (!resumo.data?.length) return null;
  const valor = (v: number | undefined) => (valores.data ? (v ? brl(v) : "") : "…");

  const linhas = resumo.data.filter((l) => l.metal === "ouro");
  const naoOuro = resumo.data.filter((l) => l.teor_id != null && l.metal !== "ouro");
  const semTeor = resumo.data.find((l) => l.teor_id == null);
  const totalBruto = linhas.reduce((s, l) => s + l.gramas_brutas, 0);
  const totalFino = linhas.reduce((s, l) => s + (l.gramas_finas ?? 0), 0);

  return (
    <div className="overflow-x-auto rounded-md border bg-background">
      <Table className="tabular-nums">
        <TableHeader>
          <TableRow>
            <TableHead>Quilate</TableHead>
            <TableHead className="text-right">Bruto</TableHead>
            <TableHead className="text-right">Ouro puro</TableHead>
            <TableHead className="text-right">Compras</TableHead>
            <TableHead className="text-right">Valor pago</TableHead>
          </TableRow>
        </TableHeader>
        <TableBody>
          {linhas.map((l) => (
            <TableRow key={l.teor_id}>
              <TableCell className="font-medium">{l.rotulo}</TableCell>
              <TableCell className="whitespace-nowrap text-right">{num(l.gramas_brutas, 1)} g</TableCell>
              <TableCell className="whitespace-nowrap text-right font-medium">{num(l.gramas_finas, 2)} g</TableCell>
              <TableCell className="text-right text-muted-foreground">{l.compras}</TableCell>
              <TableCell />
            </TableRow>
          ))}
          {linhas.length > 0 && (
            <TableRow className="border-t-2 font-semibold hover:bg-transparent">
              <TableCell>Total de ouro</TableCell>
              <TableCell className="whitespace-nowrap text-right">{num(totalBruto, 1)} g</TableCell>
              <TableCell className="whitespace-nowrap text-right">{num(totalFino, 2)} g</TableCell>
              <TableCell />
              <TableCell className="whitespace-nowrap text-right">{valor(valores.data?.ouro)}</TableCell>
            </TableRow>
          )}
          {naoOuro.map((l) => (
            <TableRow key={l.teor_id} className="text-muted-foreground">
              <TableCell className="font-medium text-foreground">{l.rotulo}</TableCell>
              <TableCell className="whitespace-nowrap text-right">{num(l.gramas_brutas, 1)} g</TableCell>
              <TableCell className="text-right text-xs">fora do ouro puro</TableCell>
              <TableCell className="text-right">{l.compras}</TableCell>
              <TableCell className="whitespace-nowrap text-right">{valor(valores.data?.porTeor[l.teor_id!])}</TableCell>
            </TableRow>
          ))}
          {semTeor && (
            <TableRow className="text-muted-foreground">
              <TableCell>Sem teor</TableCell>
              <TableCell className="whitespace-nowrap text-right">{num(semTeor.gramas_brutas, 1)} g</TableCell>
              <TableCell className="text-right text-xs">falta informar o teor</TableCell>
              <TableCell className="text-right">{semTeor.compras}</TableCell>
              <TableCell />
            </TableRow>
          )}
        </TableBody>
      </Table>
    </div>
  );
}
