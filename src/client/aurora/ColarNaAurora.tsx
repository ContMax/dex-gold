// Diálogo "Copiar para a Aurora": três botões de copiar, um por bloco de colunas
// de entrada (B–G, K, M). A planilha da Aurora tem fórmula em I, J, L, O e P; colar
// a linha inteira as apagaria, então cada colagem só encosta em colunas digitadas.

import { useEffect, useState } from "react";
import { Check, Copy } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { blocosAurora, tsv, type LinhaAurora } from "@/client/aurora/linhas";

export function ColarNaAurora({ linhas, aberto, onOpenChange, onCopiouTudo }: {
  linhas: LinhaAurora[];
  aberto: boolean;
  onOpenChange: (aberto: boolean) => void;
  /** Chamado uma vez, quando os três blocos já foram copiados. */
  onCopiouTudo?: () => void;
}) {
  const blocos = blocosAurora(linhas);
  const [copiados, setCopiados] = useState<Set<string>>(new Set());
  useEffect(() => {
    if (aberto) setCopiados(new Set());
  }, [aberto]);

  const handleCopiar = async (id: string) => {
    const bloco = blocos.find((b) => b.id === id)!;
    try {
      await navigator.clipboard.writeText(tsv(bloco));
    } catch {
      toast.error("O navegador não deixou copiar. Tente de novo clicando no botão.");
      return;
    }
    const proximos = new Set(copiados).add(id);
    setCopiados(proximos);
    toast.success(`Coluna ${bloco.colunas} copiada — ${linhas.length} ${linhas.length === 1 ? "linha" : "linhas"}.`);
    if (proximos.size === blocos.length && copiados.size < blocos.length) onCopiouTudo?.();
  };

  const canceladas = linhas.filter((l) => l.cancelada).length;

  return (
    <Dialog open={aberto} onOpenChange={onOpenChange}>
      <DialogContent className="max-h-[90dvh] max-w-3xl overflow-y-auto">
        <DialogHeader>
          <DialogTitle>Copiar para a planilha da Aurora</DialogTitle>
          <DialogDescription>
            {linhas.length} {linhas.length === 1 ? "compra" : "compras"}, da mais antiga para a mais nova
            {canceladas > 0 && <> ({canceladas} {canceladas === 1 ? "cancelada sai" : "canceladas saem"} como “OPERAÇÃO CANCELADA”, só com a NF)</>}.
            Cole em três vezes para não apagar as fórmulas da Aurora (PESO NF, VALOR UNITÁRIO, DOCUMENTAÇÃO, ACUMULADO e QTD).
          </DialogDescription>
        </DialogHeader>

        <ol className="space-y-3">
          {blocos.map((b, i) => (
            <li key={b.id} className="rounded-md border p-3">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="text-sm">
                  <span className="font-medium">{i + 1}. Coluna{b.colunas.length > 1 ? "s" : ""} {b.colunas}</span>
                  <span className="text-muted-foreground"> — clique na célula <b className="text-foreground">{b.inicio}</b> da primeira linha vazia e Ctrl+V</span>
                </div>
                <Button size="sm" variant={copiados.has(b.id) ? "outline" : "default"} onClick={() => handleCopiar(b.id)}>
                  {copiados.has(b.id) ? <Check className="mr-2 h-4 w-4" /> : <Copy className="mr-2 h-4 w-4" />}
                  {copiados.has(b.id) ? "Copiado" : "Copiar"}
                </Button>
              </div>
              <div className="mt-2 max-h-40 overflow-auto rounded border bg-muted/30">
                <table className="w-full text-xs tabular-nums">
                  <thead className="sticky top-0 bg-muted">
                    <tr>{b.cabecalho.map((c) => <th key={c} className="whitespace-nowrap px-2 py-1 text-left font-medium">{c}</th>)}</tr>
                  </thead>
                  <tbody>
                    {b.linhas.map((l, j) => (
                      <tr key={j} className="border-t">
                        {l.map((v, k) => <td key={k} className="whitespace-nowrap px-2 py-1">{v || <span className="text-muted-foreground">·</span>}</td>)}
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </li>
          ))}
        </ol>
        <p className="text-xs text-muted-foreground">
          DESCRIÇÃO DA JOIA (H) e Nº CONTROLE EMBALAGEM (N) continuam sendo digitados na planilha.
        </p>
      </DialogContent>
    </Dialog>
  );
}
