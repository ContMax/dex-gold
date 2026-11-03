import { useEffect, useState } from "react";
import { useMutation, useQuery } from "@tanstack/react-query";
import { toast } from "sonner";
import { supabase, type Tables, type Views } from "@/integrations/supabase/client";
import { queryClient } from "@/lib/queryClient";
import { num, pct } from "@/lib/format";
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
const lerGramas = (v: string) => {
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

/**
 * Gramas por teor no período: bruto e ouro puro (bruto × pureza, gravado em
 * compra_item), e quanto cada quilate representa do total. As % contam só o
 * ouro; prata, outros metais e compras sem teor aparecem à parte.
 */
export function ResumoTeores({ entidadeId, de, ate }: { entidadeId: string | null | undefined; de: string | null | undefined; ate: string | null | undefined }) {
  const resumo = useTeoresPeriodo(entidadeId, de, ate);
  if (!resumo.data?.length) return null;

  const linhas = resumo.data.filter((l) => l.metal === "ouro");
  const naoOuro = resumo.data.filter((l) => l.teor_id != null && l.metal !== "ouro");
  const semTeor = resumo.data.find((l) => l.teor_id == null);
  const totalBruto = linhas.reduce((s, l) => s + l.gramas_brutas, 0);
  const totalFino = linhas.reduce((s, l) => s + (l.gramas_finas ?? 0), 0);
  const fatia = (v: number, total: number) => (total > 0 ? v / total : null);

  return (
    <div className="overflow-x-auto rounded-md border bg-background">
      <Table className="tabular-nums">
        <TableHeader>
          <TableRow>
            <TableHead>Quilate</TableHead>
            <TableHead className="text-right">Bruto</TableHead>
            <TableHead className="text-right">% do bruto</TableHead>
            <TableHead className="text-right">Ouro puro</TableHead>
            <TableHead className="w-48">% do ouro puro</TableHead>
            <TableHead className="text-right">Compras</TableHead>
          </TableRow>
        </TableHeader>
        <TableBody>
          {linhas.map((l) => {
            const pFino = fatia(l.gramas_finas ?? 0, totalFino);
            return (
              <TableRow key={l.teor_id}>
                <TableCell className="font-medium">{l.rotulo}</TableCell>
                <TableCell className="whitespace-nowrap text-right">{num(l.gramas_brutas, 1)} g</TableCell>
                <TableCell className="text-right text-muted-foreground">{pct(fatia(l.gramas_brutas, totalBruto))}</TableCell>
                <TableCell className="whitespace-nowrap text-right font-medium">{num(l.gramas_finas, 2)} g</TableCell>
                <TableCell>
                  <div className="flex items-center gap-2">
                    <div className="h-1.5 flex-1 overflow-hidden rounded-full bg-muted" aria-hidden>
                      <div className="h-full rounded-full bg-[#C2A565]" style={{ width: `${(pFino ?? 0) * 100}%` }} />
                    </div>
                    <span className="w-14 text-right">{pct(pFino)}</span>
                  </div>
                </TableCell>
                <TableCell className="text-right text-muted-foreground">{l.compras}</TableCell>
              </TableRow>
            );
          })}
          {linhas.length > 0 && (
            <TableRow className="border-t-2 font-semibold hover:bg-transparent">
              <TableCell>Total de ouro</TableCell>
              <TableCell className="whitespace-nowrap text-right">{num(totalBruto, 1)} g</TableCell>
              <TableCell className="text-right">{pct(1)}</TableCell>
              <TableCell className="whitespace-nowrap text-right">{num(totalFino, 2)} g</TableCell>
              <TableCell className="text-xs font-normal text-muted-foreground">
                {totalBruto > 0 && <>pureza média {pct(totalFino / totalBruto)}</>}
              </TableCell>
              <TableCell />
            </TableRow>
          )}
          {naoOuro.map((l) => (
            <TableRow key={l.teor_id} className="text-muted-foreground">
              <TableCell className="font-medium text-foreground">{l.rotulo}</TableCell>
              <TableCell className="whitespace-nowrap text-right">{num(l.gramas_brutas, 1)} g</TableCell>
              <TableCell colSpan={3} className="text-xs">fora do ouro puro</TableCell>
              <TableCell className="text-right">{l.compras}</TableCell>
            </TableRow>
          ))}
          {semTeor && (
            <TableRow className="text-muted-foreground">
              <TableCell>Sem teor</TableCell>
              <TableCell className="whitespace-nowrap text-right">{num(semTeor.gramas_brutas, 1)} g</TableCell>
              <TableCell colSpan={3} className="text-xs">fora das %: falta informar o teor</TableCell>
              <TableCell className="text-right">{semTeor.compras}</TableCell>
            </TableRow>
          )}
        </TableBody>
      </Table>
    </div>
  );
}
