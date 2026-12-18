// Botão "Verificar enviadas": escolhe a planilha da Aurora baixada, compara as NFs
// com TODAS as compras da empresa (não só o período na tela — a planilha é o
// histórico inteiro), mostra a prévia e só grava quando o usuário aplica.

import { useRef, useState } from "react";
import { FileSearch, Loader2 } from "lucide-react";
import { toast } from "sonner";
import { supabase, type Views } from "@/integrations/supabase/client";
import { CNPJ_AURORA } from "@/client/aurora/CompradorDialog";
import { queryClient } from "@/lib/queryClient";
import { fetchAll } from "@/lib/fetchAll";
import { data as fmtData } from "@/lib/format";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { compararEnviadas, nfsDaPlanilha, type Comparacao } from "@/client/aurora/enviadasAurora";

type Compra = Pick<Views<"vw_compra">, "id" | "nf_entrada" | "enviado" | "pessoa_nome" | "data" | "situacao" | "pessoa_id" | "valor_pago">;

const LOTE = 100;

async function gravar(ids: string[], enviado: boolean) {
  for (let i = 0; i < ids.length; i += LOTE) {
    const { error } = await supabase.from("compra").update({ enviado }).in("id", ids.slice(i, i + LOTE));
    if (error) throw error;
  }
}

function Lista({ titulo, compras }: { titulo: string; compras: Compra[] }) {
  if (!compras.length) return null;
  return (
    <details className="rounded border px-3 py-2 text-sm">
      <summary className="cursor-pointer">{titulo}</summary>
      <ul className="mt-2 max-h-40 space-y-0.5 overflow-auto text-xs tabular-nums text-muted-foreground">
        {compras.map((c) => <li key={c.id}>{fmtData(c.data)} · NF {c.nf_entrada} · {c.pessoa_nome}</li>)}
      </ul>
    </details>
  );
}

export function VerificarEnviadas({ entidadeId }: { entidadeId: string | null | undefined }) {
  const input = useRef<HTMLInputElement>(null);
  const [lendo, setLendo] = useState(false);
  const [aplicando, setAplicando] = useState(false);
  const [resultado, setResultado] = useState<(Comparacao & { arquivo: string; achouCabecalho: boolean; nfs: number; emRemessa: (Compra & { remessa: string })[] }) | null>(null);

  const handleArquivo = async (arquivo: File | undefined) => {
    if (!arquivo || !entidadeId) return;
    setLendo(true);
    try {
      const planilha = await nfsDaPlanilha(arquivo);
      if (!planilha.nfs.size) throw new Error("Não achei nenhuma NF na coluna NOTA FISCAL (COMPRA) desse arquivo.");
      const todas = await fetchAll<Compra & Pick<Views<"vw_compra">, "comprador_documento">>((f, t) =>
        supabase.from("vw_compra").select("id, nf_entrada, enviado, pessoa_nome, data, situacao, pessoa_id, valor_pago, comprador_documento")
          .eq("entidade_id", entidadeId).not("nf_entrada", "is", null)
          .order("data").order("id").range(f, t),
      );
      // Vendida a outra empresa (9077) não está na planilha da Aurora por definição: fica de fora,
      // senão voltaria para "Não".
      const compras = todas.filter((c) => !c.enviado || c.comprador_documento === CNPJ_AURORA);
      // Compra que está numa remessa não volta para "Não" (9080): fica Sim e aparece à parte.
      const naRemessa = await fetchAll<{ compra_id: string; remessa: { numero: number; tipo: string } }>((f, t) =>
        supabase.from("remessa_compra").select("compra_id, remessa:remessa_id!inner(numero, entidade_id, tipo)")
          .eq("remessa.entidade_id", entidadeId)
          .eq("ativa", true)
          .order("compra_id").order("parte").range(f, t),
      );
      const remessaDe = new Map(naRemessa.map((r) => [r.compra_id, `${r.remessa.tipo === "avulsa" ? "avulsa" : "remessa"} nº ${r.remessa.numero}`]));
      const comparacao = compararEnviadas(compras, planilha.nfs);
      setResultado({
        ...comparacao,
        paraNao: comparacao.paraNao.filter((c) => !remessaDe.has(c.id!)),
        emRemessa: comparacao.paraNao.filter((c) => remessaDe.has(c.id!)).map((c) => ({ ...c, remessa: remessaDe.get(c.id!)! })),
        arquivo: arquivo.name,
        achouCabecalho: planilha.achouCabecalho,
        nfs: planilha.nfs.size,
      });
    } catch (e) {
      toast.error((e as Error).message);
    } finally {
      setLendo(false);
      if (input.current) input.current.value = "";
    }
  };

  const handleAplicar = async () => {
    if (!resultado) return;
    setAplicando(true);
    try {
      await gravar(resultado.paraSim.map((c) => c.id!), true);
      await gravar(resultado.paraNao.map((c) => c.id!), false);
      toast.success(`Enviadas conferidas: ${resultado.paraSim.length} para Sim, ${resultado.paraNao.length} para Não.`);
      setResultado(null);
    } catch (e) {
      toast.error((e as Error).message);
    } finally {
      setAplicando(false);
      queryClient.invalidateQueries({ queryKey: ["compras"] });
    }
  };

  const mudancas = resultado ? resultado.paraSim.length + resultado.paraNao.length : 0;

  return (
    <>
      <input ref={input} type="file" accept=".csv,.xlsx" className="hidden" onChange={(e) => handleArquivo(e.target.files?.[0])} />
      <Button
        size="sm"
        variant="outline"
        onClick={() => input.current?.click()}
        disabled={lendo || !entidadeId}
        title="Escolha a planilha da Aurora baixada (CSV ou .xlsx): o que tiver a NF lá vira Enviado = Sim"
      >
        {lendo ? <Loader2 className="mr-2 h-4 w-4 animate-spin" /> : <FileSearch className="mr-2 h-4 w-4" />}
        Verificar enviadas
      </Button>
      <Dialog open={resultado !== null} onOpenChange={(aberto) => !aberto && !aplicando && setResultado(null)}>
        <DialogContent className="max-w-lg">
          <DialogHeader>
            <DialogTitle>Verificar enviadas</DialogTitle>
            <DialogDescription>
              {resultado?.nfs} NFs em <b className="text-foreground">{resultado?.arquivo}</b>, comparadas com todas as compras
              desta empresa (qualquer período). Compra cancelada nunca fica enviada.
              {resultado && !resultado.achouCabecalho && " Não achei o cabeçalho NOTA FISCAL (COMPRA); usei a coluna M."}
            </DialogDescription>
          </DialogHeader>
          {resultado && (
            <div className="space-y-2">
              <ul className="space-y-1 text-sm tabular-nums">
                <li><b>{resultado.paraSim.length}</b> passam para <b className="text-emerald-700 dark:text-emerald-400">Sim</b></li>
                <li><b>{resultado.paraNao.length}</b> voltam para <b>Não</b> (NF não está na planilha)</li>
                {resultado.emRemessa.length > 0 && (
                  <li><b>{resultado.emRemessa.length}</b> não estão na planilha, mas estão numa remessa: ficam <b>Sim</b></li>
                )}
                <li className="text-muted-foreground">{resultado.iguais} já estavam certas</li>
              </ul>
              <Lista titulo={`Ver as ${resultado.paraSim.length} que passam para Sim`} compras={resultado.paraSim} />
              <Lista titulo={`Ver as ${resultado.paraNao.length} que voltam para Não`} compras={resultado.paraNao} />
              {resultado.emRemessa.length > 0 && (
                <details className="rounded border px-3 py-2 text-sm">
                  <summary className="cursor-pointer">Ver as {resultado.emRemessa.length} que ficam Sim por estar em remessa</summary>
                  <ul className="mt-2 max-h-40 space-y-0.5 overflow-auto text-xs tabular-nums text-muted-foreground">
                    {resultado.emRemessa.map((c) => <li key={c.id}>{fmtData(c.data)} · NF {c.nf_entrada} · {c.pessoa_nome} · {c.remessa}</li>)}
                  </ul>
                </details>
              )}
              {resultado.reemitidas.length > 0 && (
                <details className="rounded border px-3 py-2 text-sm">
                  <summary className="cursor-pointer">
                    {resultado.reemitidas.length} NF{resultado.reemitidas.length === 1 ? "" : "s"} da planilha cancelada{resultado.reemitidas.length === 1 ? "" : "s"} e reemitida{resultado.reemitidas.length === 1 ? "" : "s"}: a nova conta como enviada
                  </summary>
                  <ul className="mt-2 max-h-40 space-y-0.5 overflow-auto text-xs tabular-nums text-muted-foreground">
                    {resultado.reemitidas.map((r) => (
                      <li key={r.nova.id}>
                        NF {[r.cancelada, ...r.via, r.nova].map((c) => c.nf_entrada).join(" → ")} · {r.nova.pessoa_nome}
                        {r.outroCliente && (
                          <span className="ml-1 font-medium text-amber-700 dark:text-amber-400">
                            (reemitida para outro cliente — confira; antes: {r.cancelada.pessoa_nome})
                          </span>
                        )}
                      </li>
                    ))}
                  </ul>
                </details>
              )}
              {resultado.naoEncontradas.length > 0 && (
                <details className="rounded border px-3 py-2 text-sm">
                  <summary className="cursor-pointer">
                    {resultado.naoEncontradas.length} NF{resultado.naoEncontradas.length === 1 ? "" : "s"} da planilha sem compra nesta empresa
                  </summary>
                  <p className="mt-2 max-h-32 overflow-auto text-xs tabular-nums text-muted-foreground">{resultado.naoEncontradas.join(", ")}</p>
                </details>
              )}
            </div>
          )}
          <DialogFooter>
            <Button variant="outline" onClick={() => setResultado(null)} disabled={aplicando}>Cancelar</Button>
            <Button onClick={handleAplicar} disabled={aplicando || mudancas === 0}>
              {aplicando && <Loader2 className="mr-2 h-4 w-4 animate-spin" />}
              {mudancas === 0 ? "Nada a mudar" : `Aplicar ${mudancas} ${mudancas === 1 ? "mudança" : "mudanças"}`}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </>
  );
}
