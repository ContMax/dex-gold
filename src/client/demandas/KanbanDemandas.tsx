import { useState } from "react";
import { cn } from "@/lib/utils";
import { data as fmtData } from "@/lib/format";
import { useMudarSituacao } from "./useDemandas";
import CheckConcluir from "./CheckConcluir";
import { atrasada, corPrioridade, rotuloPrioridade, rotuloSituacao, type Demanda, type Situacao } from "./tipos";

// Quadro Pendente · Em andamento · Concluída. Arrastar o cartão muda a
// situação (drag nativo, sem biblioteca); no toque e no teclado, o cartão abre
// a demanda, onde a situação também se muda.

const COLUNAS: Situacao[] = ["pendente", "em_andamento", "concluida"];

type Props = {
  demandas: Demanda[];
  empresa: (id: string | null) => string;
  responsavel: (id: string | null) => string;
  onAbrir: (d: Demanda) => void;
};

export default function KanbanDemandas({ demandas, empresa, responsavel, onAbrir }: Props) {
  const mudar = useMudarSituacao();
  const [sobre, setSobre] = useState<Situacao | null>(null);
  return (
    <div className="grid gap-3 md:grid-cols-3">
      {COLUNAS.map((col) => {
        const cartoes = demandas.filter((d) => d.situacao === col);
        return (
          <section
            key={col}
            aria-label={rotuloSituacao[col]}
            className={cn("flex min-h-40 flex-col gap-2 rounded-md border bg-muted/40 p-2 transition-colors", sobre === col && "border-primary bg-muted")}
            onDragOver={(e) => { e.preventDefault(); setSobre(col); }}
            onDragLeave={() => setSobre((s) => (s === col ? null : s))}
            onDrop={(e) => {
              e.preventDefault();
              setSobre(null);
              const id = e.dataTransfer.getData("text/plain");
              const d = demandas.find((x) => x.id === id);
              if (d && d.situacao !== col) mudar.mutate({ id, situacao: col });
            }}
          >
            <h2 className="flex items-center justify-between px-1 text-sm font-medium">
              {rotuloSituacao[col]}
              <span className="text-xs tabular-nums text-muted-foreground">{cartoes.length}</span>
            </h2>
            {/* Checkbox não pode morar dentro de button: o cartão é um div com a
                caixinha e um botão que abre a demanda. */}
            {cartoes.map((d) => (
              <div
                key={d.id}
                draggable
                onDragStart={(e) => e.dataTransfer.setData("text/plain", d.id)}
                className={cn(
                  "flex items-start gap-2.5 rounded-md border bg-background p-3 text-sm shadow-sm transition-shadow hover:shadow-md",
                  atrasada(d) && "border-l-4 border-l-rose-500",
                )}
              >
                <CheckConcluir demanda={d} className="mt-0.5" />
                <button
                  type="button"
                  onClick={() => onAbrir(d)}
                  className="min-w-0 flex-1 space-y-1 rounded-sm text-left focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                >
                  <div className={cn("font-medium leading-snug", d.situacao === "concluida" && "text-muted-foreground line-through")}>{d.titulo}</div>
                  <div className="text-xs text-muted-foreground">{empresa(d.entidade_id)} · {responsavel(d.responsavel_id)}</div>
                  <div className="flex items-center justify-between text-xs">
                    <span className={atrasada(d) ? "font-medium text-rose-700 dark:text-rose-400" : "text-muted-foreground"}>
                      {d.prazo ? `Prazo ${fmtData(d.prazo)}` : "Sem prazo"}
                    </span>
                    {d.prioridade !== "normal" && <span className={corPrioridade[d.prioridade]}>{rotuloPrioridade[d.prioridade]}</span>}
                  </div>
                </button>
              </div>
            ))}
          </section>
        );
      })}
    </div>
  );
}
