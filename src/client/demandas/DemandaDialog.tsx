import { useRef, useState } from "react";
import { useMutation } from "@tanstack/react-query";
import { toast } from "sonner";
import { Loader2, Paperclip, Trash2 } from "lucide-react";
import { supabase } from "@/integrations/supabase/client";
import { useAuth } from "@/hooks/useAuth";
import { useEntidade } from "@/hooks/useEntidade";
import { rotuloEntidade } from "@/lib/entidade";
import { data as fmtData } from "@/lib/format";
import { cn } from "@/lib/utils";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import {
  abrirAnexo, invalidarDemandas, useAnexar, useAnexos, useComentar, useEventos, usePessoas, useRemoverAnexo,
} from "./useDemandas";
import {
  PRIORIDADES, SITUACOES, corSituacao, rotuloPrioridade, rotuloSituacao,
  type Demanda, type Evento, type Pessoa, type Prioridade, type Situacao,
} from "./tipos";

// Criar e abrir uma demanda. Abrir mostra, além dos campos, os anexos e a
// linha do tempo (eventos do trigger + comentários). O funcionário só muda a
// situação — o trigger da 9046 recusa o resto; a tela só não oferece.

const INTERNA = "__interna";
const NINGUEM = "__ninguem";

type Rascunho = Pick<Demanda, "titulo" | "descricao" | "entidade_id" | "responsavel_id" | "prioridade" | "prazo" | "situacao">;

const novo = (entidadeId: string | null): Rascunho => ({
  titulo: "", descricao: null, entidade_id: entidadeId, responsavel_id: null, prioridade: "normal", prazo: null, situacao: "pendente",
});

export default function DemandaDialog({ demanda, entidadePadrao, onClose }: { demanda: Demanda | null; entidadePadrao: string | null; onClose: () => void }) {
  const { papel, userId } = useAuth();
  const { entidades } = useEntidade();
  const pessoas = usePessoas();
  const [f, setF] = useState<Rascunho>(() => (demanda ? { ...demanda } : novo(entidadePadrao)));
  const ehContmax = papel === "admin" || papel === "operador";
  const soSituacao = papel === "funcionario";

  // Dono só cria/move demanda para empresa do alcance dele; a ContMax também cria interna.
  const minhas = pessoas.data?.find((p) => p.id === userId)?.entidades ?? [];
  const empresas = ehContmax ? entidades : entidades.filter((e) => minhas.includes(e.id));

  // Responsável: a ContMax sempre; dono/funcionário só se ligado à empresa escolhida.
  const podeReceber = (p: Pessoa) =>
    p.ativo && (p.papel === "admin" || p.papel === "operador" || (!!f.entidade_id && p.entidades.includes(f.entidade_id)));
  const responsaveis = (pessoas.data ?? []).filter((p) => podeReceber(p) || p.id === f.responsavel_id);
  const nome = (id: string | null) => (id ? pessoas.data?.find((p) => p.id === id)?.nome ?? "—" : "Sem responsável");

  const salvar = useMutation({
    mutationFn: async () => {
      const campos = soSituacao
        ? { situacao: f.situacao }
        : { titulo: f.titulo.trim(), descricao: f.descricao?.trim() || null, entidade_id: f.entidade_id, responsavel_id: f.responsavel_id, prioridade: f.prioridade, prazo: f.prazo || null, situacao: f.situacao };
      const { error } = demanda
        ? await supabase.from("demanda").update(campos).eq("id", demanda.id)
        : await supabase.from("demanda").insert(campos as Rascunho);
      if (error) throw error;
    },
    onSuccess: () => {
      toast.success(demanda ? "Demanda salva." : "Demanda criada.");
      invalidarDemandas(demanda?.id);
      onClose();
    },
    onError: (e: Error) => toast.error(e.message),
  });

  const situacoes = SITUACOES.filter((s) => !(soSituacao && s === "cancelada" && demanda?.situacao !== "cancelada"));

  return (
    <Dialog open onOpenChange={(o) => !o && onClose()}>
      <DialogContent className="max-h-[90dvh] overflow-y-auto sm:max-w-2xl">
        <DialogHeader>
          <DialogTitle>{demanda ? "Demanda" : "Nova demanda"}</DialogTitle>
          {demanda && (
            <DialogDescription>
              Criada por {nome(demanda.criado_por)} em {fmtData(demanda.created_at.slice(0, 10))}
              {demanda.concluida_em && <> · concluída em {fmtData(demanda.concluida_em.slice(0, 10))}</>}
            </DialogDescription>
          )}
        </DialogHeader>

        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
          <div className="space-y-1 sm:col-span-2">
            <Label htmlFor="dem-titulo">Título</Label>
            <Input id="dem-titulo" value={f.titulo} disabled={soSituacao} placeholder="Ex.: Conciliar extrato de outubro" onChange={(e) => setF({ ...f, titulo: e.target.value })} />
          </div>
          <div className="space-y-1 sm:col-span-2">
            <Label htmlFor="dem-descricao">Descrição</Label>
            <Textarea id="dem-descricao" rows={3} value={f.descricao ?? ""} disabled={soSituacao} onChange={(e) => setF({ ...f, descricao: e.target.value })} />
          </div>
          <div className="space-y-1">
            <Label>Empresa</Label>
            <Select
              value={f.entidade_id ?? INTERNA}
              disabled={soSituacao}
              onValueChange={(v) => {
                const entidade_id = v === INTERNA ? null : v;
                // Responsável do cliente que não é da nova empresa sai junto.
                const resp = pessoas.data?.find((p) => p.id === f.responsavel_id);
                const fica = !resp || resp.papel === "admin" || resp.papel === "operador" || (!!entidade_id && resp.entidades.includes(entidade_id));
                setF({ ...f, entidade_id, responsavel_id: fica ? f.responsavel_id : null });
              }}
            >
              <SelectTrigger><SelectValue /></SelectTrigger>
              <SelectContent>
                {ehContmax && <SelectItem value={INTERNA}>Interna (ContMax)</SelectItem>}
                {empresas.map((e) => <SelectItem key={e.id} value={e.id}>{rotuloEntidade(e)}</SelectItem>)}
              </SelectContent>
            </Select>
          </div>
          <div className="space-y-1">
            <Label>Responsável</Label>
            <Select value={f.responsavel_id ?? NINGUEM} disabled={soSituacao} onValueChange={(v) => setF({ ...f, responsavel_id: v === NINGUEM ? null : v })}>
              <SelectTrigger><SelectValue /></SelectTrigger>
              <SelectContent>
                <SelectItem value={NINGUEM}>Sem responsável</SelectItem>
                {responsaveis.map((p) => <SelectItem key={p.id} value={p.id}>{p.nome}</SelectItem>)}
              </SelectContent>
            </Select>
          </div>
          <div className="space-y-1">
            <Label htmlFor="dem-prazo">Prazo</Label>
            <Input id="dem-prazo" type="date" value={f.prazo ?? ""} disabled={soSituacao} onChange={(e) => setF({ ...f, prazo: e.target.value || null })} />
          </div>
          <div className="space-y-1">
            <Label>Prioridade</Label>
            <Select value={f.prioridade} disabled={soSituacao} onValueChange={(v) => setF({ ...f, prioridade: v as Prioridade })}>
              <SelectTrigger><SelectValue /></SelectTrigger>
              <SelectContent>{PRIORIDADES.map((p) => <SelectItem key={p} value={p}>{rotuloPrioridade[p]}</SelectItem>)}</SelectContent>
            </Select>
          </div>
          {demanda && (
            <div className="space-y-1">
              <Label>Situação</Label>
              <Select value={f.situacao} onValueChange={(v) => setF({ ...f, situacao: v as Situacao })}>
                <SelectTrigger><SelectValue /></SelectTrigger>
                <SelectContent>{situacoes.map((s) => <SelectItem key={s} value={s}>{rotuloSituacao[s]}</SelectItem>)}</SelectContent>
              </Select>
            </div>
          )}
        </div>

        <DialogFooter>
          <Button variant="outline" onClick={onClose}>Fechar</Button>
          <Button disabled={!f.titulo.trim() || salvar.isPending} onClick={() => salvar.mutate()}>
            {salvar.isPending && <Loader2 className="size-4 animate-spin" aria-hidden />}
            {demanda ? "Salvar" : "Criar demanda"}
          </Button>
        </DialogFooter>

        {demanda && (
          <div className="space-y-5 border-t pt-4">
            <Anexos demandaId={demanda.id} nome={nome} />
            <LinhaDoTempo demandaId={demanda.id} nome={nome} />
          </div>
        )}
      </DialogContent>
    </Dialog>
  );
}

function Anexos({ demandaId, nome }: { demandaId: string; nome: (id: string | null) => string }) {
  const anexos = useAnexos(demandaId);
  const anexar = useAnexar(demandaId);
  const remover = useRemoverAnexo(demandaId);
  const input = useRef<HTMLInputElement>(null);
  return (
    <section className="space-y-2">
      <div className="flex items-center justify-between">
        <h3 className="text-sm font-medium">Anexos</h3>
        <Button size="sm" variant="outline" disabled={anexar.isPending} onClick={() => input.current?.click()}>
          {anexar.isPending ? <Loader2 className="size-4 animate-spin" aria-hidden /> : <Paperclip className="size-4" aria-hidden />}
          Anexar
        </Button>
        <input
          ref={input}
          type="file"
          multiple
          hidden
          onChange={(e) => {
            const arquivos = Array.from(e.target.files ?? []);
            e.target.value = "";
            if (arquivos.length) anexar.mutate(arquivos);
          }}
        />
      </div>
      {(anexos.data ?? []).length === 0 ? (
        <p className="text-sm text-muted-foreground">Nenhum anexo. Até 20 MB por arquivo.</p>
      ) : (
        <ul className="divide-y rounded-md border">
          {(anexos.data ?? []).map((a) => (
            <li key={a.id} className="flex items-center gap-2 px-3 py-2 text-sm">
              <button type="button" className="min-w-0 flex-1 truncate text-left underline-offset-2 hover:underline" onClick={() => abrirAnexo(a)}>{a.nome}</button>
              <span className="shrink-0 text-xs text-muted-foreground">{nome(a.enviado_por)} · {fmtData(a.created_at.slice(0, 10))}</span>
              <Button size="icon" variant="ghost" aria-label={`Remover ${a.nome}`} disabled={remover.isPending} onClick={() => remover.mutate(a)}>
                <Trash2 className="size-4" aria-hidden />
              </Button>
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}

const quando = (iso: string) => new Date(iso).toLocaleString("pt-BR", { day: "2-digit", month: "2-digit", hour: "2-digit", minute: "2-digit" });

function frase(e: Evento) {
  const sit = (s: string | null) => (s ? rotuloSituacao[s as Situacao] ?? s : "—");
  switch (e.tipo) {
    case "criada": return e.para && e.para !== "ninguém" ? `criou a demanda para ${e.para}` : "criou a demanda";
    case "situacao": return <>mudou de {sit(e.de)} para <b>{sit(e.para)}</b></>;
    case "responsavel": return <>passou de {e.de} para <b>{e.para}</b></>;
    case "prazo": return <>mudou o prazo de {e.de ?? "sem prazo"} para <b>{e.para ?? "sem prazo"}</b></>;
    case "anexo": return <>{e.para === "removido" ? "removeu" : "anexou"} <b>{e.texto}</b></>;
    default: return null;
  }
}

function LinhaDoTempo({ demandaId, nome }: { demandaId: string; nome: (id: string | null) => string }) {
  const eventos = useEventos(demandaId);
  const comentar = useComentar(demandaId);
  const [texto, setTexto] = useState("");
  return (
    <section className="space-y-3">
      <h3 className="text-sm font-medium">Linha do tempo</h3>
      <ol className="space-y-3">
        {(eventos.data ?? []).map((e) => (
          <li key={e.id} className="text-sm">
            <div className="flex flex-wrap items-baseline gap-x-2">
              <span className="font-medium">{e.autor_id ? nome(e.autor_id) : "Sistema"}</span>
              {e.tipo !== "comentario" && <span className="text-muted-foreground">{frase(e)}</span>}
              <time className="text-xs text-muted-foreground" dateTime={e.created_at}>{quando(e.created_at)}</time>
            </div>
            {e.tipo === "comentario" && <p className="mt-1 whitespace-pre-wrap rounded-md bg-muted/60 px-3 py-2">{e.texto}</p>}
          </li>
        ))}
      </ol>
      <form
        className="space-y-2"
        onSubmit={(ev) => {
          ev.preventDefault();
          if (texto.trim()) comentar.mutate(texto, { onSuccess: () => setTexto("") });
        }}
      >
        <Label htmlFor="dem-comentario" className="sr-only">Comentário</Label>
        <Textarea id="dem-comentario" rows={2} placeholder="Escreva um comentário…" value={texto} onChange={(e) => setTexto(e.target.value)} />
        <div className="flex justify-end">
          <Button type="submit" size="sm" disabled={!texto.trim() || comentar.isPending}>Comentar</Button>
        </div>
      </form>
    </section>
  );
}

export function SituacaoDemanda({ situacao, className }: { situacao: Situacao; className?: string }) {
  return <span className={cn("inline-flex rounded-full px-2 py-0.5 text-xs font-medium", corSituacao[situacao], className)}>{rotuloSituacao[situacao]}</span>;
}
