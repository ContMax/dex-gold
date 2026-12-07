import { useState } from "react";
import { Copy } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { COR_PADRAO_ENVIADA, corValida } from "@/client/aurora/enviadoVisual";

/** Bolinha com a cor (usada na lista de clientes). */
export function BolinhaCor({ cor, className = "" }: { cor: string | null | undefined; className?: string }) {
  if (!corValida(cor)) return null;
  return (
    <span
      className={`inline-block h-3.5 w-3.5 shrink-0 rounded-full border border-black/20 align-middle ${className}`}
      style={{ backgroundColor: cor }}
      title={cor.toUpperCase()}
      aria-hidden
    />
  );
}

/**
 * Cor da empresa compradora (9082): bolinha redonda que abre o seletor do navegador,
 * hexadecimal editável (aceita colar `#2F5D6A` ou `2F5D6A`) e botão para copiar.
 */
export function SeletorCor({ valor, onChange }: { valor: string | null; onChange: (cor: string | null) => void }) {
  const [texto, setTexto] = useState<string | null>(null);
  const atual = corValida(valor) ? valor : null;
  const exibido = texto ?? (atual ?? "").toUpperCase();

  function handleTexto(v: string) {
    const limpo = v.trim().replace(/^#?/, "#").toUpperCase().slice(0, 7);
    setTexto(limpo === "#" ? "" : limpo);
    if (corValida(limpo)) onChange(limpo);
    else if (limpo === "#" || limpo === "") onChange(null);
  }

  async function handleCopiar() {
    if (!atual) return;
    try {
      await navigator.clipboard.writeText(atual.toUpperCase());
      toast.success(`Cor ${atual.toUpperCase()} copiada.`);
    } catch {
      toast.error("Não consegui copiar. Selecione o código e copie à mão.");
    }
  }

  const invalida = texto !== null && texto !== "" && !corValida(texto);

  return (
    <div className="flex items-center gap-2">
      <label
        className="relative inline-flex h-9 w-9 shrink-0 cursor-pointer overflow-hidden rounded-full border border-black/20 shadow-sm focus-within:ring-2 focus-within:ring-ring"
        style={{ backgroundColor: atual ?? "transparent" }}
        title="Escolher a cor"
      >
        {!atual && <span className="m-auto text-[10px] text-muted-foreground">cor</span>}
        <input
          type="color"
          className="absolute inset-0 h-full w-full cursor-pointer opacity-0"
          value={atual ?? COR_PADRAO_ENVIADA}
          onChange={(e) => { setTexto(null); onChange(e.target.value.toUpperCase()); }}
          aria-label="Escolher a cor da empresa"
        />
      </label>
      <Input
        className="w-28 font-mono uppercase"
        value={exibido}
        onChange={(e) => handleTexto(e.target.value)}
        onBlur={() => setTexto(null)}
        placeholder="#2F5D6A"
        aria-label="Código hexadecimal da cor"
        aria-invalid={invalida}
      />
      <Button type="button" variant="outline" size="sm" disabled={!atual} onClick={handleCopiar} className="gap-1.5">
        <Copy className="h-3.5 w-3.5" /> Copiar
      </Button>
      {atual && (
        <Button type="button" variant="ghost" size="sm" onClick={() => { setTexto(null); onChange(null); }}>
          Limpar
        </Button>
      )}
      {invalida && <span className="text-xs text-destructive">Use 6 dígitos, ex.: #2F5D6A</span>}
    </div>
  );
}
