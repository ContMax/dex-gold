import { useEffect, useState } from "react";
import { useMutation, useQuery } from "@tanstack/react-query";
import { toast } from "sonner";
import { supabase, type Views } from "@/integrations/supabase/client";
import { queryClient } from "@/lib/queryClient";
import { brl, data as fmtData } from "@/lib/format";
import { corEhEscura, corValida } from "@/client/aurora/enviadoVisual";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";

type Compra = Pick<Views<"vw_compra">, "id" | "data" | "pessoa_nome" | "nf_entrada" | "valor_pago" | "enviado" | "comprador_id" | "comprador_nome">;

// CNPJ da AURORA MINERALS (Alpha Minerals): o comprador de sempre (9077).
export const CNPJ_AURORA = "52285473000186";
/** A compra foi vendida à Aurora (cor e logo da Alpha na linha). */
export const vendidaAAurora = (c: Pick<Views<"vw_compra">, "enviado" | "comprador_documento">) =>
  !!c.enviado && c.comprador_documento === CNPJ_AURORA;

type CompraCor = Pick<Views<"vw_compra">, "enviado" | "comprador_documento" | "comprador_cor">;
/** A linha é pintada: enviada à Aurora ou a uma empresa com cor cadastrada (9082). */
export const linhaPintada = (c: CompraCor) => !!c.enviado && (c.comprador_documento === CNPJ_AURORA || corValida(c.comprador_cor));
/** Cor da linha pintada (fundo); `null` cai no padrão da Alpha. */
export const corDaLinha = (c: CompraCor) => c.comprador_cor ?? null;
/** Fundo escuro? (texto branco e logo clara) */
export const linhaEscura = (c: CompraCor) => corEhEscura(corDaLinha(c));

const OUTRA = "__outra__";

/** Empresas que compram o nosso ouro: clientes ativos com "Compra nosso ouro" (9077). */
export function useCompradores() {
  return useQuery({
    queryKey: ["compradores_ouro"],
    // Marcada em Cadastros → Clientes em outra tela: busca de novo ao abrir.
    staleTime: 0,
    queryFn: async () => {
      const { data, error } = await supabase.from("cliente").select("id, nome, documento").eq("compra_ouro", true).eq("ativo", true).order("nome");
      if (error) throw error;
      return data;
    },
  });
}

/** "Aurora (Alpha Minerals)" para a Aurora; o nome do cadastro para as outras. */
export const rotuloComprador = (c: { nome: string | null; documento: string | null }) =>
  c.documento === CNPJ_AURORA ? "Aurora (Alpha Minerals)" : (c.nome ?? "");

/**
 * "Vendido para" (18/11/2026, 9077): um cliente marcado como "Compra nosso ouro"
 * em Cadastros → Clientes (hoje a Aurora) ou um nome digitado, que fica só na
 * compra. Empresa nova se cadastra em Clientes, não aqui.
 */
export function CompradorDialog({ compra, remessa, onOpenChange }: {
  compra: Compra | null;
  /** A compra já está numa remessa: não volta para "Não" nem troca de comprador (9080). */
  remessa?: { numeros: number[]; comprador: string | null; avulsa?: boolean } | null;
  onOpenChange: (aberto: boolean) => void;
}) {
  const [escolha, setEscolha] = useState("");
  const [nome, setNome] = useState("");

  const compradores = useCompradores();
  // Nomes já digitados antes, como sugestão.
  const sugestoes = useQuery({
    queryKey: ["compradores_digitados"],
    enabled: compra !== null,
    queryFn: async () => {
      const { data, error } = await supabase.from("compra").select("comprador_nome").not("comprador_nome", "is", null).limit(500);
      if (error) throw error;
      return [...new Set(data.map((d) => d.comprador_nome!))].sort();
    },
  });

  // Ao abrir: o que já está gravado, ou a Aurora.
  useEffect(() => {
    if (!compra) return;
    const lista = compradores.data ?? [];
    if (compra.comprador_nome) {
      setEscolha(OUTRA);
      setNome(compra.comprador_nome);
    } else {
      setEscolha(compra.comprador_id ?? lista.find((c) => c.documento === CNPJ_AURORA)?.id ?? lista[0]?.id ?? OUTRA);
      setNome("");
    }
  }, [compra, compradores.data]);

  const salvar = useMutation({
    mutationFn: async (vendida: boolean) => {
      const { error } = await supabase.from("compra").update(
        !vendida ? { enviado: false, comprador_id: null, comprador_nome: null }
          : escolha === OUTRA ? { enviado: true, comprador_id: null, comprador_nome: nome.trim() }
          : { enviado: true, comprador_id: escolha, comprador_nome: null },
      ).eq("id", compra!.id!);
      if (error) throw error;
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["compras"] });
      queryClient.invalidateQueries({ queryKey: ["compradores_digitados"] });
      onOpenChange(false);
    },
    onError: (e: Error) => toast.error(e.message),
  });

  const valido = escolha !== "" && (escolha !== OUTRA || nome.trim() !== "");
  const travada = !!compra?.enviado && !!remessa?.numeros.length;

  return (
    <Dialog open={compra !== null} onOpenChange={onOpenChange}>
      <DialogContent className="sm:max-w-md">
        <DialogHeader>
          <DialogTitle>Vendido para</DialogTitle>
          <DialogDescription>
            {compra && `${compra.pessoa_nome ?? "Compra"} · ${fmtData(compra.data)} · NF ${compra.nf_entrada ?? "—"} · ${brl(compra.valor_pago)}`}
          </DialogDescription>
        </DialogHeader>
        <form
          className="space-y-2"
          onSubmit={(e) => {
            e.preventDefault();
            if (valido) salvar.mutate(true);
          }}
        >
          {travada && (
            <p role="alert" className="rounded-md border border-amber-300 bg-amber-50 px-3 py-2 text-sm text-amber-900 dark:border-amber-800 dark:bg-amber-950 dark:text-amber-200">
              Essa compra já está na {remessa!.avulsa ? "avulsa" : "remessa"} nº {remessa!.numeros.join(", ")}
              {remessa!.comprador ? ` (${remessa!.comprador})` : ""}. Para mudar, exclua a remessa no histórico de remessas.
            </p>
          )}
          <fieldset className="space-y-1.5" disabled={salvar.isPending || travada}>
            <legend className="sr-only">Comprador</legend>
            {(compradores.data ?? []).map((c) => (
              <label key={c.id} className="flex cursor-pointer items-center gap-2 rounded-md border px-3 py-2 text-sm has-[:checked]:border-primary has-[:checked]:bg-muted">
                <input type="radio" name="comprador" value={c.id} checked={escolha === c.id} onChange={() => setEscolha(c.id)} className="accent-foreground" />
                <span>{rotuloComprador(c)}</span>
              </label>
            ))}
            <label className="flex cursor-pointer items-center gap-2 rounded-md border px-3 py-2 text-sm has-[:checked]:border-primary has-[:checked]:bg-muted">
              <input type="radio" name="comprador" value={OUTRA} checked={escolha === OUTRA} onChange={() => setEscolha(OUTRA)} className="accent-foreground" />
              <span>Outra empresa</span>
            </label>
            {escolha === OUTRA && (
              <>
                <Input
                  autoFocus
                  list="compradores-digitados"
                  value={nome}
                  onChange={(e) => setNome(e.target.value)}
                  placeholder="Nome de quem comprou"
                  aria-label="Nome de quem comprou"
                />
                <datalist id="compradores-digitados">
                  {(sugestoes.data ?? []).map((n) => <option key={n} value={n} />)}
                </datalist>
                <p className="text-xs text-muted-foreground">
                  O nome fica só nesta compra. Para a empresa aparecer na lista, cadastre-a em Cadastros → Clientes e marque "Compra nosso ouro".
                </p>
              </>
            )}
          </fieldset>
          <DialogFooter className="gap-2 pt-2 sm:justify-between">
            {compra?.enviado && !travada ? (
              <Button type="button" variant="ghost" onClick={() => salvar.mutate(false)} disabled={salvar.isPending}>
                Não foi vendida
              </Button>
            ) : <span />}
            {travada ? (
              <Button type="button" variant="outline" onClick={() => onOpenChange(false)}>Fechar</Button>
            ) : (
              <Button type="submit" disabled={!valido || salvar.isPending}>Salvar</Button>
            )}
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
