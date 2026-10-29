import type { Enums, Tables } from "@/integrations/supabase/types";
import { hoje } from "@/lib/format";

// Módulo de demandas (9046). Rótulos e cores num lugar só: lista, Kanban e
// linha do tempo falam a mesma língua.

export type Demanda = Tables<"demanda">;
export type Evento = Tables<"demanda_evento">;
export type Anexo = Tables<"demanda_anexo">;
export type Modelo = Tables<"demanda_modelo">;
export type Notificacao = Tables<"notificacao">;
export type Situacao = Enums<"situacao_demanda">;
export type Prioridade = Enums<"prioridade_demanda">;
export type Pessoa = { id: string; nome: string; papel: Enums<"papel_usuario">; ativo: boolean; entidades: string[] };

export const SITUACOES: Situacao[] = ["pendente", "em_andamento", "concluida", "cancelada"];
export const ABERTAS: Situacao[] = ["pendente", "em_andamento"];

export const rotuloSituacao: Record<Situacao, string> = {
  pendente: "Pendente",
  em_andamento: "Em andamento",
  concluida: "Concluída",
  cancelada: "Cancelada",
};

export const corSituacao: Record<Situacao, string> = {
  pendente: "bg-amber-100 text-amber-900 dark:bg-amber-950 dark:text-amber-200",
  em_andamento: "bg-sky-100 text-sky-900 dark:bg-sky-950 dark:text-sky-200",
  concluida: "bg-emerald-100 text-emerald-900 dark:bg-emerald-950 dark:text-emerald-200",
  cancelada: "bg-muted text-muted-foreground line-through",
};

export const PRIORIDADES: Prioridade[] = ["normal", "alta", "urgente"];

export const rotuloPrioridade: Record<Prioridade, string> = { normal: "Normal", alta: "Alta", urgente: "Urgente" };

export const corPrioridade: Record<Prioridade, string> = {
  normal: "text-muted-foreground",
  alta: "text-amber-700 dark:text-amber-400",
  urgente: "font-semibold text-rose-700 dark:text-rose-400",
};

export const atrasada = (d: Pick<Demanda, "prazo" | "situacao">) =>
  !!d.prazo && ABERTAS.includes(d.situacao) && d.prazo < hoje();

// Prazo mais perto primeiro; sem prazo no fim; urgente antes de normal no empate.
const pesoPrioridade: Record<Prioridade, number> = { urgente: 0, alta: 1, normal: 2 };
export function ordenar(a: Demanda, b: Demanda) {
  if (a.prazo !== b.prazo) return !a.prazo ? 1 : !b.prazo ? -1 : a.prazo < b.prazo ? -1 : 1;
  return pesoPrioridade[a.prioridade] - pesoPrioridade[b.prioridade] || a.created_at.localeCompare(b.created_at);
}

// Demanda fixa (9048): "Todo dia 10" ou "5º dia útil". O banco calcula o
// prazo (fn_prazo_modelo); aqui é só o rótulo.
export const rotuloDia = (m: Pick<Modelo, "dia" | "dia_util">) =>
  m.dia_util ? `${m.dia}º dia útil` : `Todo dia ${m.dia}`;
