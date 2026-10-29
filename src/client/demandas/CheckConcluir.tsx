import { toast } from "sonner";
import { cn } from "@/lib/utils";
import { useMudarSituacao } from "./useDemandas";
import type { Demanda } from "./tipos";

// Caixinha "feita": marcar conclui, desmarcar volta para pendente. Cancelada não
// se marca. Funcionário também pode (mudar situação é o que o trigger deixa).

export default function CheckConcluir({ demanda, className }: { demanda: Pick<Demanda, "id" | "titulo" | "situacao">; className?: string }) {
  const mudar = useMudarSituacao();
  const feita = demanda.situacao === "concluida";
  const cancelada = demanda.situacao === "cancelada";

  const handleMudar = () => {
    const anterior = demanda.situacao;
    const situacao = feita ? "pendente" : "concluida";
    mudar.mutate({ id: demanda.id, situacao }, {
      onSuccess: () => {
        if (situacao !== "concluida") return;
        toast.success(`“${demanda.titulo}” concluída.`, {
          action: { label: "Desfazer", onClick: () => mudar.mutate({ id: demanda.id, situacao: anterior }) },
        });
      },
    });
  };

  return (
    <input
      type="checkbox"
      checked={feita}
      disabled={cancelada || mudar.isPending}
      aria-label={feita ? `Reabrir “${demanda.titulo}”` : `Marcar “${demanda.titulo}” como concluída`}
      title={cancelada ? "Demanda cancelada" : feita ? "Reabrir" : "Marcar como concluída"}
      onClick={(e) => e.stopPropagation()}
      onKeyDown={(e) => e.stopPropagation()}
      onChange={handleMudar}
      className={cn(
        "size-[18px] shrink-0 cursor-pointer rounded accent-emerald-600 disabled:cursor-not-allowed disabled:opacity-40 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2",
        className,
      )}
    />
  );
}
