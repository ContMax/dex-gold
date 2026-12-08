import { useState } from "react";
import { Loader2, Plus } from "lucide-react";
import { useEntidade } from "@/hooks/useEntidade";
import { rotuloEntidade } from "@/lib/entidade";
import { hoje } from "@/lib/format";
import { cn } from "@/lib/utils";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { useModelos, usePessoas, useSalvarModelo, type RascunhoModelo } from "./useDemandas";
import { SituacaoDemanda } from "./DemandaDialog";
import CheckConcluir from "./CheckConcluir";
import { PRIORIDADES, corPrioridade, rotuloDia, rotuloPrioridade, type Demanda, type Modelo, type Pessoa, type Prioridade } from "./tipos";

// Aba Fixas (9048), só da ContMax: os modelos e, ao lado, a demanda que cada
// um gerou neste mês. Quem gera é o banco (todo dia às 06:00 e ao criar ou
// reativar o modelo); a tela só cadastra.

const INTERNA = "__interna";
const NINGUEM = "__ninguem";

type Props = {
  demandas: Demanda[];
  empresa: (id: string | null) => string;
  responsavel: (id: string | null) => string;
  onAbrirDemanda: (d: Demanda) => void;
};

export default function DemandasFixas({ demandas, empresa, responsavel, onAbrirDemanda }: Props) {
  const modelos = useModelos(true);
  const [aberto, setAberto] = useState<Modelo | "novo" | null>(null);
  const competencia = `${hoje().slice(0, 7)}-01`;
  const doMes = (m: Modelo) => demandas.find((d) => d.modelo_id === m.id && d.competencia === competencia);
  const lista = [...(modelos.data ?? [])].sort((a, b) => Number(b.ativo) - Number(a.ativo));

  return (
    <div className="space-y-3">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <p className="text-sm text-muted-foreground">
          Cada modelo vira uma demanda por mês, criada sozinha no dia 1º. Ao criar, a deste mês já aparece.
        </p>
        <Button onClick={() => setAberto("novo")}><Plus className="size-4" aria-hidden />Nova fixa</Button>
      </div>

      {modelos.error && <p className="text-sm text-destructive">{modelos.error.message}</p>}

      <div className="rounded-md border bg-background">
        <Table>
          <TableHeader>
            <TableRow>
              <TableHead>Título</TableHead>
              <TableHead>Quando</TableHead>
              <TableHead>Empresa</TableHead>
              <TableHead>Responsável</TableHead>
              <TableHead>Prioridade</TableHead>
              <TableHead>Este mês</TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {modelos.isLoading && <TableRow><TableCell colSpan={6} className="text-center text-muted-foreground">Carregando…</TableCell></TableRow>}
            {!modelos.isLoading && lista.length === 0 && (
              <TableRow><TableCell colSpan={6} className="py-8 text-center text-muted-foreground">
                Nenhuma demanda fixa. Crie uma para tarefas que se repetem todo mês.
              </TableCell></TableRow>
            )}
            {lista.map((m) => {
              const d = doMes(m);
              return (
                <TableRow key={m.id} className={cn("cursor-pointer", !m.ativo && "text-muted-foreground")} onClick={() => setAberto(m)}>
                  <TableCell className="font-medium">
                    {m.titulo}
                    {!m.ativo && <span className="ml-2 rounded-full bg-muted px-2 py-0.5 text-xs font-normal">Desativada</span>}
                  </TableCell>
                  <TableCell className="whitespace-nowrap text-sm">{rotuloDia(m)}</TableCell>
                  <TableCell className="text-sm">{empresa(m.entidade_id)}</TableCell>
                  <TableCell className="text-sm">{responsavel(m.responsavel_id)}</TableCell>
                  <TableCell className={cn("text-sm", corPrioridade[m.prioridade])}>{rotuloPrioridade[m.prioridade]}</TableCell>
                  <TableCell>
                    {d ? (
                      <span className="flex items-center gap-2">
                      <CheckConcluir demanda={d} />
                      <button
                        type="button"
                        className="rounded-full focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                        aria-label={`Abrir a demanda deste mês de ${m.titulo}`}
                        onClick={(e) => { e.stopPropagation(); onAbrirDemanda(d); }}
                      >
                        <SituacaoDemanda situacao={d.situacao} />
                      </button>
                      </span>
                    ) :<span className="text-sm text-muted-foreground">—</span>}
                  </TableCell>
                </TableRow>
              );
            })}
          </TableBody>
        </Table>
      </div>

      {aberto && (
        <ModeloDialog key={aberto === "novo" ? "novo" : aberto.id} modelo={aberto === "novo" ? null : aberto} onClose={() => setAberto(null)} />
      )}
    </div>
  );
}

const novo = (): RascunhoModelo => ({
  titulo: "", descricao: null, entidade_id: null, responsavel_id: null, prioridade: "normal", dia: 5, dia_util: false, ativo: true,
});

function ModeloDialog({ modelo, onClose }: { modelo: Modelo | null; onClose: () => void }) {
  const { entidades } = useEntidade();
  const pessoas = usePessoas();
  const salvar = useSalvarModelo();
  const [f, setF] = useState<RascunhoModelo>(() => {
    if (!modelo) return novo();
    const { titulo, descricao, entidade_id, responsavel_id, prioridade, dia, dia_util, ativo } = modelo;
    return { titulo, descricao, entidade_id, responsavel_id, prioridade, dia, dia_util, ativo };
  });
  const maximo = f.dia_util ? 23 : 31;
  const diaValido = Number.isInteger(f.dia) && f.dia >= 1 && f.dia <= maximo;

  // Mesma regra da demanda: dono/funcionário só se ligado à empresa escolhida.
  const podeReceber = (p: Pessoa) =>
    p.ativo && (p.papel === "admin" || p.papel === "operador" || (!!f.entidade_id && p.entidades.includes(f.entidade_id)));
  const responsaveis = (pessoas.data ?? []).filter((p) => podeReceber(p) || p.id === f.responsavel_id);

  const handleSalvar = () =>
    salvar.mutate(
      { id: modelo?.id, campos: { ...f, titulo: f.titulo.trim(), descricao: f.descricao?.trim() || null } },
      { onSuccess: onClose },
    );

  return (
    <Dialog open onOpenChange={(o) => !o && onClose()}>
      <DialogContent className="max-h-[90dvh] overflow-y-auto sm:max-w-xl">
        <DialogHeader>
          <DialogTitle>{modelo ? "Demanda fixa" : "Nova demanda fixa"}</DialogTitle>
          <DialogDescription>
            A demanda de cada mês leva o título com o mês (ex.: “{f.titulo.trim() || "Conciliar extrato"} — 11/2026”).
            Mudar o modelo vale dos próximos meses em diante.
          </DialogDescription>
        </DialogHeader>

        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
          <div className="space-y-1 sm:col-span-2">
            <Label htmlFor="fixa-titulo">Título</Label>
            <Input id="fixa-titulo" value={f.titulo} placeholder="Ex.: Conciliar extrato" onChange={(e) => setF({ ...f, titulo: e.target.value })} />
          </div>
          <div className="space-y-1 sm:col-span-2">
            <Label htmlFor="fixa-descricao">Descrição</Label>
            <Textarea id="fixa-descricao" rows={3} value={f.descricao ?? ""} onChange={(e) => setF({ ...f, descricao: e.target.value })} />
          </div>
          <div className="space-y-1">
            <Label>Prazo</Label>
            <Select value={f.dia_util ? "util" : "corrido"} onValueChange={(v) => setF({ ...f, dia_util: v === "util" })}>
              <SelectTrigger><SelectValue /></SelectTrigger>
              <SelectContent>
                <SelectItem value="corrido">Dia do mês</SelectItem>
                <SelectItem value="util">Dia útil do mês</SelectItem>
              </SelectContent>
            </Select>
          </div>
          <div className="space-y-1">
            <Label htmlFor="fixa-dia">{f.dia_util ? "Qual dia útil" : "Dia"}</Label>
            <Input
              id="fixa-dia"
              type="number"
              inputMode="numeric"
              min={1}
              max={maximo}
              value={Number.isNaN(f.dia) ? "" : f.dia}
              aria-invalid={!diaValido}
              onChange={(e) => setF({ ...f, dia: e.target.valueAsNumber })}
            />
            <p className="text-xs text-muted-foreground">
              {f.dia_util ? "Conta segunda a sexta; feriado não entra." : "Mês mais curto cai no último dia."}
            </p>
          </div>
          <div className="space-y-1">
            <Label>Empresa</Label>
            <Select
              value={f.entidade_id ?? INTERNA}
              onValueChange={(v) => {
                const entidade_id = v === INTERNA ? null : v;
                const resp = pessoas.data?.find((p) => p.id === f.responsavel_id);
                const fica = !resp || resp.papel === "admin" || resp.papel === "operador" || (!!entidade_id && resp.entidades.includes(entidade_id));
                setF({ ...f, entidade_id, responsavel_id: fica ? f.responsavel_id : null });
              }}
            >
              <SelectTrigger><SelectValue /></SelectTrigger>
              <SelectContent>
                <SelectItem value={INTERNA}>Interna (ContMax)</SelectItem>
                {entidades.map((e) => <SelectItem key={e.id} value={e.id}>{rotuloEntidade(e)}</SelectItem>)}
              </SelectContent>
            </Select>
          </div>
          <div className="space-y-1">
            <Label>Responsável</Label>
            <Select value={f.responsavel_id ?? NINGUEM} onValueChange={(v) => setF({ ...f, responsavel_id: v === NINGUEM ? null : v })}>
              <SelectTrigger><SelectValue /></SelectTrigger>
              <SelectContent>
                <SelectItem value={NINGUEM}>Sem responsável</SelectItem>
                {responsaveis.map((p) => <SelectItem key={p.id} value={p.id}>{p.nome}</SelectItem>)}
              </SelectContent>
            </Select>
          </div>
          <div className="space-y-1">
            <Label>Prioridade</Label>
            <Select value={f.prioridade} onValueChange={(v) => setF({ ...f, prioridade: v as Prioridade })}>
              <SelectTrigger><SelectValue /></SelectTrigger>
              <SelectContent>{PRIORIDADES.map((p) => <SelectItem key={p} value={p}>{rotuloPrioridade[p]}</SelectItem>)}</SelectContent>
            </Select>
          </div>
          {modelo && (
            <div className="space-y-1">
              <Label>Situação</Label>
              <Select value={f.ativo ? "ativa" : "desativada"} onValueChange={(v) => setF({ ...f, ativo: v === "ativa" })}>
                <SelectTrigger><SelectValue /></SelectTrigger>
                <SelectContent>
                  <SelectItem value="ativa">Ativa</SelectItem>
                  <SelectItem value="desativada">Desativada (para de gerar)</SelectItem>
                </SelectContent>
              </Select>
            </div>
          )}
        </div>

        {!modelo && (
          <p className="text-sm text-muted-foreground">
            A demanda deste mês já é criada ao salvar — atrasada, se o dia já passou.
          </p>
        )}

        <DialogFooter>
          <Button variant="outline" onClick={onClose}>Fechar</Button>
          <Button disabled={!f.titulo.trim() || !diaValido || salvar.isPending} onClick={handleSalvar}>
            {salvar.isPending && <Loader2 className="size-4 animate-spin" aria-hidden />}
            {modelo ? "Salvar" : "Criar fixa"}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
