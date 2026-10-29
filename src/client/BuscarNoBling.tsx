import { useState } from "react";
import { Link } from "react-router-dom";
import { format, startOfMonth } from "date-fns";
import { Loader2, Search } from "lucide-react";
import { hoje } from "@/lib/format";
import { useAuth } from "@/hooks/useAuth";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { listarNotas, xmlDasNotas } from "@/client/bling";

// Busca as NF-e da empresa selecionada na conta Bling dela e entrega o XML de cada
// uma para a tela de importação — a mesma que recebe arquivo. Só nota autorizada
// entra; a que já foi importada nem é baixada.

export type NotaBaixada = { chave: string; numero: string; xml?: string; erro?: string };

const LOTE = 30; // limite de XML por chamada da bling-notas (MAX_XML)
const AUTORIZADA = new Set([5, 6]); // 5 Autorizada · 6 Emitida DANFE

type Props = {
  tipo: 0 | 1;
  entidadeId: string;
  disabled?: boolean;
  jaImportadas: (chaves: string[]) => Promise<Set<string>>;
  onDocumentos: (docs: NotaBaixada[]) => void | Promise<void>;
};

export function BuscarNoBling({ tipo, entidadeId, disabled, jaImportadas, onDocumentos }: Props) {
  const { ehAdmin } = useAuth();
  const [de, setDe] = useState(() => format(startOfMonth(new Date()), "yyyy-MM-dd"));
  const [ate, setAte] = useState(hoje);
  const [progresso, setProgresso] = useState<string | null>(null);
  const [resumo, setResumo] = useState<string | null>(null);
  const [erro, setErro] = useState<{ texto: string; desconectado: boolean } | null>(null);
  const buscando = progresso != null;

  async function handleBuscar() {
    setErro(null);
    setResumo(null);
    setProgresso("Consultando o Bling…");
    try {
      const { notas, completa } = await listarNotas(entidadeId, de, ate, tipo);
      const autorizadas = notas.filter((n) => AUTORIZADA.has(n.situacao) && n.chaveAcesso);
      const ja = await jaImportadas(autorizadas.map((n) => n.chaveAcesso!));
      const baixar = autorizadas.filter((n) => !ja.has(n.chaveAcesso!));

      const docs: NotaBaixada[] = [];
      for (let i = 0; i < baixar.length; i += LOTE) {
        const lote = baixar.slice(i, i + LOTE);
        setProgresso(`Baixando XML ${Math.min(i + LOTE, baixar.length)} de ${baixar.length}…`);
        const recebidos = await xmlDasNotas(entidadeId, lote.map((n) => n.chaveAcesso!));
        for (const n of lote) {
          const d = recebidos.find((r) => r.chave === n.chaveAcesso);
          docs.push({ chave: n.chaveAcesso!, numero: n.numero, xml: d?.xml, erro: d?.erro ?? (d ? undefined : "O Bling não devolveu o XML.") });
        }
      }
      if (docs.length) await onDocumentos(docs);

      const partes = [`${notas.length} ${notas.length === 1 ? "nota" : "notas"} no período`];
      if (ja.size) partes.push(`${ja.size} já importada${ja.size > 1 ? "s" : ""}`);
      const naoAut = notas.length - autorizadas.length;
      if (naoAut) partes.push(`${naoAut} não autorizada${naoAut > 1 ? "s" : ""} (ignorada${naoAut > 1 ? "s" : ""})`);
      partes.push(docs.length ? `${docs.length} na lista abaixo` : "nada novo para importar");
      if (!completa) partes.push("o período tem mais notas do que uma busca traz: encurte as datas");
      setResumo(partes.join(" · "));
    } catch (e) {
      const texto = (e as Error).message;
      setErro({ texto, desconectado: /não conectado|autorizar|aplicativo Bling/i.test(texto) });
    } finally {
      setProgresso(null);
    }
  }

  const periodoValido = !!de && !!ate && de <= ate;

  return (
    <div className="space-y-3">
      <div className="flex flex-wrap items-end gap-3">
        <div className="flex h-10 items-center rounded-md border bg-white px-3">
          <img src="/client/logo-bling.svg" alt="Bling" className="h-5 w-auto" />
        </div>
        <div className="space-y-1">
          <Label htmlFor={`bling-de-${tipo}`} className="text-xs text-muted-foreground">Emitidas de</Label>
          <Input id={`bling-de-${tipo}`} type="date" className="w-40" value={de} max={ate} onChange={(e) => setDe(e.target.value)} />
        </div>
        <div className="space-y-1">
          <Label htmlFor={`bling-ate-${tipo}`} className="text-xs text-muted-foreground">até</Label>
          <Input id={`bling-ate-${tipo}`} type="date" className="w-40" value={ate} min={de} max={hoje()} onChange={(e) => setAte(e.target.value)} />
        </div>
        <Button onClick={handleBuscar} disabled={disabled || buscando || !entidadeId || !periodoValido}>
          {buscando ? <Loader2 className="size-4 animate-spin" aria-hidden /> : <Search className="size-4" aria-hidden />}
          {tipo === 0 ? "Buscar notas de entrada" : "Buscar notas de saída"}
        </Button>
      </div>

      <div aria-live="polite" className="min-h-5 text-sm">
        {progresso && <span className="text-muted-foreground">{progresso}</span>}
        {resumo && <span className="text-muted-foreground">{resumo}</span>}
        {erro && (
          <span className="text-rose-700">
            {erro.texto}
            {erro.desconectado && (ehAdmin
              ? <> <Link to="/cadastros?aba=integracoes" className="underline underline-offset-2">Abrir Integrações</Link></>
              : " Peça a um administrador para reconectar em Cadastros › Integrações.")}
          </span>
        )}
      </div>
    </div>
  );
}
