import { format, subMonths } from "date-fns";
import { CalendarDays } from "lucide-react";
import { desserializar, rotuloMes, serializar, usePeriodo } from "@/hooks/usePeriodo";
import { data as fmtData } from "@/lib/format";
import { Select, SelectContent, SelectGroup, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";

// Um Select só: mês a mês (24 meses), janelas de 7/30/60/90 dias e "Tudo".
// Abaixo, as datas exatas — para não haver dúvida do que está e do que não está na tela.

const MESES = 24;
const Grupo = ({ children }: { children: string }) => (
  <div className="px-2 pb-1 pt-2 text-xs font-medium text-muted-foreground">{children}</div>
);

export function FiltroPeriodo() {
  const { periodo, setPeriodo, de, ate } = usePeriodo();
  const hoje = new Date();
  const meses = Array.from({ length: MESES }, (_, i) => format(subMonths(hoje, i), "yyyy-MM"));

  return (
    <div className="flex flex-col items-start gap-1 sm:items-end">
      <Select value={serializar(periodo)} onValueChange={(v) => { const p = desserializar(v); if (p) setPeriodo(p); }}>
        <SelectTrigger className="h-9 w-56" aria-label="Período">
          <CalendarDays className="mr-2 size-4 shrink-0 text-muted-foreground" aria-hidden />
          <SelectValue />
        </SelectTrigger>
        <SelectContent className="max-h-80">
          <SelectGroup>
            <Grupo>Janela</Grupo>
            {([7, 30, 60, 90] as const).map((d) => <SelectItem key={d} value={`dias:${d}`}>Últimos {d} dias</SelectItem>)}
            <SelectItem value="tudo">Todo o período</SelectItem>
          </SelectGroup>
          <SelectGroup>
            <Grupo>Mês</Grupo>
            {meses.map((m, i) => (
              <SelectItem key={m} value={`mes:${m}`}>{rotuloMes(m)}{i === 0 ? " (atual)" : ""}</SelectItem>
            ))}
          </SelectGroup>
        </SelectContent>
      </Select>
      <span className="text-xs tabular-nums text-muted-foreground">
        {de && ate ? `${fmtData(de)} a ${fmtData(ate)}` : "Sem corte de data"}
      </span>
    </div>
  );
}
