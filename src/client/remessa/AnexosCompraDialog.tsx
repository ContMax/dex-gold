// Arquivos de uma compra para a remessa à Aurora: um bloco por tipo, cada um
// com quantos arquivos precisar (frente e verso do documento, várias fotos da
// balança). Arrastar e soltar ou escolher; PNG, JPG ou PDF. No celular, que é de onde
// o balcão anexa, cada tipo tem "Tirar foto" (abre a câmera) e "Escolher arquivo".

import { useRef, useState, type ChangeEvent, type DragEvent } from "react";
import { AlertTriangle, Camera, CheckCircle2, FileText, Image as ImageIcon, Loader2, Paperclip, Trash2 } from "lucide-react";
import { data as fmtData } from "@/lib/format";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { useAuth } from "@/hooks/useAuth";
import {
  ACCEPT, TIPOS, abrirAnexo, useAnexar, useAnexosCompra, useRemoverAnexo,
  type Anexo, type TipoAnexo,
} from "./useRemessa";

export type CompraDoDialog = {
  id: string;
  data: string | null;
  pessoa_nome: string | null;
  nf_entrada: string | null;
  tem_chave: boolean;
};

export function AnexosCompraDialog({ compra, onOpenChange }: { compra: CompraDoDialog | null; onOpenChange: (aberto: boolean) => void }) {
  return (
    <Dialog open={compra !== null} onOpenChange={onOpenChange}>
      <DialogContent className="sm:max-w-2xl">
        {compra && (
          <>
            <DialogHeader>
              <DialogTitle>Arquivos da remessa</DialogTitle>
              <DialogDescription>
                {compra.pessoa_nome ?? "Cliente"} · {fmtData(compra.data)} · NF {compra.nf_entrada ?? "sem número"}
              </DialogDescription>
            </DialogHeader>
            <Blocos compra={compra} />
            <p className="text-xs text-muted-foreground">PNG, JPG ou PDF, até 20 MB por arquivo.</p>
          </>
        )}
      </DialogContent>
    </Dialog>
  );
}

function Blocos({ compra }: { compra: CompraDoDialog }) {
  const anexos = useAnexosCompra(compra.id);
  const anexar = useAnexar(compra.id);
  const remover = useRemoverAnexo(compra.id);
  const { userId, somenteLeitura, papel } = useAuth();
  const podeAnexar = !somenteLeitura || papel === "funcionario";
  const lista = anexos.data ?? [];

  return (
    <div className="space-y-3">
      {TIPOS.map((t) => {
        const doTipo = lista.filter((a) => a.tipo === t.tipo);
        const doBling = t.tipo === "danfe_entrada" && compra.tem_chave && doTipo.length === 0;
        const ok = doTipo.length > 0 || doBling;
        return (
          <Bloco
            key={t.tipo}
            tipo={t.tipo}
            rotulo={t.rotulo}
            dica={doBling ? "A DANFE vem do Bling no ZIP. Anexe só se quiser outra." : t.dica}
            ok={ok}
            carregando={anexos.isLoading}
            anexos={doTipo}
            enviando={anexar.isPending && anexar.variables?.tipo === t.tipo}
            podeAnexar={podeAnexar}
            podeRemover={(a) => !somenteLeitura || (papel === "funcionario" && a.enviado_por === userId)}
            removendo={remover.isPending}
            onAnexar={(arquivos) => anexar.mutate({ tipo: t.tipo, arquivos })}
            onRemover={(a) => remover.mutate(a)}
          />
        );
      })}
    </div>
  );
}

function Bloco(props: {
  tipo: TipoAnexo;
  rotulo: string;
  dica: string;
  ok: boolean;
  carregando: boolean;
  anexos: Anexo[];
  enviando: boolean;
  podeAnexar: boolean;
  podeRemover: (a: Anexo) => boolean;
  removendo: boolean;
  onAnexar: (arquivos: File[]) => void;
  onRemover: (a: Anexo) => void;
}) {
  const input = useRef<HTMLInputElement>(null);
  const camera = useRef<HTMLInputElement>(null);
  const [sobre, setSobre] = useState(false);
  // Remover pede um segundo toque: a lixeira fica ao lado do nome, e um dedo erra fácil.
  const [confirmar, setConfirmar] = useState<string | null>(null);
  const handleEscolhidos = (e: ChangeEvent<HTMLInputElement>) => {
    const arquivos = Array.from(e.target.files ?? []);
    e.target.value = "";
    if (arquivos.length) props.onAnexar(arquivos);
  };
  const handleDrop = (e: DragEvent) => {
    e.preventDefault();
    setSobre(false);
    const arquivos = Array.from(e.dataTransfer.files);
    if (arquivos.length && props.podeAnexar) props.onAnexar(arquivos);
  };
  return (
    <section
      className={`rounded-md border p-3 transition-colors ${sobre ? "border-primary bg-muted/60" : ""}`}
      onDragOver={(e) => {
        if (!props.podeAnexar) return;
        e.preventDefault();
        setSobre(true);
      }}
      onDragLeave={() => setSobre(false)}
      onDrop={handleDrop}
      aria-label={props.rotulo}
    >
      <div className="flex items-start gap-2">
        {props.carregando ? null : props.ok ? (
          <CheckCircle2 className="mt-0.5 size-4 shrink-0 text-emerald-600" aria-label="Completo" />
        ) : (
          <AlertTriangle className="mt-0.5 size-4 shrink-0 text-amber-600" aria-label="Faltando" />
        )}
        <div className="min-w-0 flex-1">
          <h3 className="text-sm font-medium">{props.rotulo}</h3>
          <p className="text-xs text-muted-foreground">{props.dica}</p>
        </div>
        {props.podeAnexar && (
          <>
            <Button size="sm" variant="outline" className="hidden sm:inline-flex" disabled={props.enviando} onClick={() => input.current?.click()}>
              {props.enviando ? <Loader2 className="mr-1.5 size-4 animate-spin" aria-hidden /> : <Paperclip className="mr-1.5 size-4" aria-hidden />}
              Anexar
            </Button>
            <input ref={input} type="file" multiple accept={ACCEPT} hidden onChange={handleEscolhidos} />
            <input ref={camera} type="file" accept="image/*" capture="environment" hidden onChange={handleEscolhidos} />
          </>
        )}
      </div>
      {props.podeAnexar && (
        <div className="mt-3 grid grid-cols-2 gap-2 sm:hidden">
          <Button variant="outline" className="h-11" disabled={props.enviando} onClick={() => camera.current?.click()}>
            {props.enviando ? <Loader2 className="animate-spin" aria-hidden /> : <Camera aria-hidden />}
            {props.enviando ? "Enviando…" : "Tirar foto"}
          </Button>
          <Button variant="outline" className="h-11" disabled={props.enviando} onClick={() => input.current?.click()}>
            <Paperclip aria-hidden />
            Escolher arquivo
          </Button>
        </div>
      )}
      {props.anexos.length > 0 && (
        <ul className="mt-2 divide-y rounded border">
          {props.anexos.map((a) => (
            <li key={a.id} className="flex flex-wrap items-center gap-2 px-2 py-2 text-sm">
              {a.mime_type === "application/pdf" ? <FileText className="size-4 shrink-0 text-muted-foreground" aria-hidden /> : <ImageIcon className="size-4 shrink-0 text-muted-foreground" aria-hidden />}
              <button type="button" className="alvo-toque min-w-0 flex-1 truncate text-left underline decoration-muted-foreground/40 underline-offset-2 hover:decoration-current" onClick={() => abrirAnexo(a)}>
                {a.nome ?? a.storage_path.split("/").pop()}
              </button>
              <span className="shrink-0 text-xs text-muted-foreground">{fmtData(a.created_at.slice(0, 10))}</span>
              {props.podeRemover(a) && confirmar !== a.id && (
                <Button size="icon" variant="ghost" className="alvo-toque h-7 w-7" aria-label={`Remover ${a.nome ?? "arquivo"}`} disabled={props.removendo} onClick={() => setConfirmar(a.id)}>
                  <Trash2 className="size-4" aria-hidden />
                </Button>
              )}
              {confirmar === a.id && (
                <span className="flex w-full items-center justify-end gap-2">
                  <span className="mr-auto text-xs text-muted-foreground">Remover este arquivo?</span>
                  <Button size="sm" variant="ghost" onClick={() => setConfirmar(null)}>Manter</Button>
                  <Button size="sm" variant="destructive" disabled={props.removendo} onClick={() => { setConfirmar(null); props.onRemover(a); }}>Remover</Button>
                </span>
              )}
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}
