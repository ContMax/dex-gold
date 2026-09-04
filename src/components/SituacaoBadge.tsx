import { Badge } from "@/components/ui/badge";
import { cn } from "@/lib/utils";

// Vencido é estado, não falha: âmbar, não o vermelho de erro.
const estilo: Record<string, { label: string; cls: string }> = {
  aberto: { label: "Aberto", cls: "bg-slate-100 text-slate-700 border-slate-200" },
  parcial: { label: "Parcial", cls: "bg-sky-100 text-sky-800 border-sky-200" },
  vencido: { label: "Vencido", cls: "bg-amber-100 text-amber-800 border-amber-200" },
  parcial_vencido: { label: "Parcial · vencido", cls: "bg-amber-100 text-amber-800 border-amber-200" },
  quitado: { label: "Quitado", cls: "bg-emerald-100 text-emerald-800 border-emerald-200" },
  cancelado: { label: "Cancelado", cls: "bg-slate-100 text-slate-400 border-slate-200 line-through" },
  rascunho: { label: "Rascunho", cls: "bg-slate-100 text-slate-600 border-slate-200" },
  confirmada: { label: "Confirmada", cls: "bg-emerald-100 text-emerald-800 border-emerald-200" },
  cancelada: { label: "Cancelada", cls: "bg-slate-100 text-slate-400 border-slate-200 line-through" },
  aviso: { label: "Aviso", cls: "bg-amber-100 text-amber-800 border-amber-200" },
  bloqueio: { label: "Bloqueio", cls: "bg-rose-100 text-rose-800 border-rose-200" },
};

export function SituacaoBadge({ situacao }: { situacao: string | null | undefined }) {
  const s = estilo[situacao ?? ""] ?? { label: situacao ?? "—", cls: "" };
  return <Badge variant="outline" className={cn("font-medium", s.cls)}>{s.label}</Badge>;
}
