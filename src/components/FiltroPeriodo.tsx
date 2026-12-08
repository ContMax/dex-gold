import { useState } from "react";
import { format, subMonths } from "date-fns";
import { CalendarDays } from "lucide-react";
import { desserializar, JANELAS, rotuloIntervalo, rotuloMes, serializar, usePeriodo } from "@/hooks/usePeriodo";
import { data as fmtData, hoje as hojeIso } from "@/lib/format";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Select, SelectContent, SelectGroup, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";

// Um Select só: datas livres, janelas de 7/30/60/90 dias e mês a mês (os 3 últimos).
// Abaixo, as datas exatas — para não haver dúvida do que está e do que não está na tela.

const MESES = 3;
const ESCOLHER = "escolher";
const Grupo = ({ children }: { children: string }) => (
  <div className="px-2 pb-1 pt-2 text-xs font-medium text-muted-foreground">{children}</div>
);

// `datasAcima`: as datas vão em cima do botão, para o botão alinhar com os outros
// filtros de uma linha alinhada por baixo (Pagar / Receber, 13/11/2026).
export function FiltroPeriodo({ datasAcima = false }: { datasAcima?: boolean } = {}) {
  const { periodo, setPeriodo, de, ate } = usePeriodo();
  const [escolhendo, setEscolhendo] = useState(false);
  const hoje = new Date();
  const meses = Array.from({ length: MESES }, (_, i) => format(subMonths(hoje, i), "yyyy-MM"));

  const handleSelecionar = (v: string) => {
    if (v === ESCOLHER) return setEscolhendo(true);
    const p = desserializar(v);
    if (p) setPeriodo(p);
  };

  const datas = (
    <span className="text-xs tabular-nums text-muted-foreground">
      {de && ate ? `${fmtData(de)} a ${fmtData(ate)}` : "Sem corte de data"}
    </span>
  );

  return (
    <div className={datasAcima ? "flex w-full flex-col items-start gap-1 sm:w-auto" : "flex w-full flex-col items-start gap-1 sm:w-auto sm:items-end"}>
      {datasAcima && datas}
      <Select value={serializar(periodo)} onValueChange={handleSelecionar}>
        <SelectTrigger className="h-10 w-full sm:h-9 sm:w-56" aria-label="Período">
          <CalendarDays className="mr-2 size-4 shrink-0 text-muted-foreground" aria-hidden />
          <SelectValue />
        </SelectTrigger>
        {/* Altura da tela, não 320px: com a janela e os títulos, 320px deixavam um ou dois meses à vista. */}
        <SelectContent className="max-h-[min(36rem,var(--radix-select-content-available-height))]">
          <SelectGroup>
            <Grupo>Datas</Grupo>
            {/* O Select precisa de um item com o valor atual para mostrá-lo no gatilho. */}
            {periodo.tipo === "intervalo" && <SelectItem value={serializar(periodo)}>{rotuloIntervalo(periodo.de, periodo.ate)}</SelectItem>}
            <SelectItem value={ESCOLHER}>Escolher datas…</SelectItem>
          </SelectGroup>
          <SelectGroup>
            <Grupo>Janela</Grupo>
            {JANELAS.map((d) => <SelectItem key={d} value={`dias:${d}`}>Últimos {d} dias</SelectItem>)}
          </SelectGroup>
          <SelectGroup>
            <Grupo>Mês</Grupo>
            {/* Mês mais antigo escolhido antes nesta aba: continua aparecendo, senão o gatilho fica em branco. */}
            {periodo.tipo === "mes" && !meses.includes(periodo.mes) && <SelectItem value={serializar(periodo)}>{rotuloMes(periodo.mes)}</SelectItem>}
            {meses.map((m, i) => (
              <SelectItem key={m} value={`mes:${m}`}>{rotuloMes(m)}{i === 0 ? " (atual)" : ""}</SelectItem>
            ))}
          </SelectGroup>
        </SelectContent>
      </Select>
      {!datasAcima && datas}
      {escolhendo && (
        <EscolherDatas
          de={de ?? format(hoje, "yyyy-MM-01")}
          ate={ate ?? hojeIso()}
          onAplicar={(d, a) => { setPeriodo({ tipo: "intervalo", de: d, ate: a }); setEscolhendo(false); }}
          onFechar={() => setEscolhendo(false)}
        />
      )}
    </div>
  );
}

function EscolherDatas({ de: deInicial, ate: ateInicial, onAplicar, onFechar }: {
  de: string; ate: string; onAplicar: (de: string, ate: string) => void; onFechar: () => void;
}) {
  const [de, setDe] = useState(deInicial);
  const [ate, setAte] = useState(ateInicial);
  const invertido = !!de && !!ate && de > ate;
  const valido = !!de && !!ate && !invertido;

  return (
    <Dialog open onOpenChange={(aberto) => !aberto && onFechar()}>
      <DialogContent className="sm:max-w-sm">
        <DialogHeader>
          <DialogTitle>Escolher datas</DialogTitle>
          <DialogDescription>As duas datas entram no período.</DialogDescription>
        </DialogHeader>
        <form
          className="space-y-4"
          onSubmit={(e) => { e.preventDefault(); if (valido) onAplicar(de, ate); }}
        >
          <div className="grid grid-cols-2 gap-3">
            <div className="space-y-1">
              <Label htmlFor="periodo-de">De</Label>
              <Input id="periodo-de" type="date" value={de} max={ate || undefined} onChange={(e) => setDe(e.target.value)} />
            </div>
            <div className="space-y-1">
              <Label htmlFor="periodo-ate">Até</Label>
              <Input id="periodo-ate" type="date" value={ate} min={de || undefined} onChange={(e) => setAte(e.target.value)} />
            </div>
          </div>
          {invertido && <p role="alert" className="text-sm text-destructive">A data inicial é depois da final.</p>}
          <DialogFooter>
            <Button type="button" variant="outline" onClick={onFechar}>Cancelar</Button>
            <Button type="submit" disabled={!valido}>Aplicar</Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
