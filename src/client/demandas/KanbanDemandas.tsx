import { useState } from "react";
import { cn } from "@/lib/utils";
import { data as fmtData } from "@/lib/format";
import { useMudarSituacao } from "./useDemandas";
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
            {cartoes.map((d) => (
              <button
                key={d.id}
                type="button"
                draggable
                onDragStart={(e) => e.dataTransfer.setData("text/plain", d.id)}
                onClick={() => onAbrir(d)}
                className={cn(
                  "space-y-1 rounded-md border bg-background p-3 text-left text-sm shadow-sm transition-shadow hover:shadow-md focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring",
                  atrasada(d) && "border-l-4 border-l-rose-500",
                )}
              >
                <div className="font-medium leading-snug">{d.titulo}</div>
                <div className="text-xs text-muted-foreground">{empresa(d.entidade_id)} · {responsavel(d.responsavel_id)}</div>
                <div className="flex items-center justify-between text-xs">
                  <span className={atrasada(d) ? "font-medium text-rose-700 dark:text-rose-400" : "text-muted-foreground"}>
                    {d.prazo ? `Prazo ${fmtData(d.prazo)}` : "Sem prazo"}
                  </span>
                  {d.prioridade !== "normal" && <span className={corPrioridade[d.prioridade]}>{rotuloPrioridade[d.prioridade]}</span>}
                </div>
              </button>
            ))}
          </section>
        );
      })}
    </div>
  );
}
