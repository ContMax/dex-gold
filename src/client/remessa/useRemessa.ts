// Arquivos da compra para a remessa à Aurora (9065): documento do cliente, foto
// da balança, Nota Fiscal e comprovante de pagamento. Ficam na tabela
// `documento` e no bucket privado `remessa`, em "{compra_id}/{uuid}-{nome}".
// Quem anexa: ContMax e o funcionário da empresa da compra; quem decide é o banco.

import { useMutation, useQuery } from "@tanstack/react-query";
import { toast } from "sonner";
import { supabase, type Tables } from "@/integrations/supabase/client";
import { fetchAll } from "@/lib/fetchAll";
import { queryClient } from "@/lib/queryClient";
import { useAuth } from "@/hooks/useAuth";

export const BUCKET = "remessa";

export type Anexo = Tables<"documento">;
export type TipoAnexo = "identidade" | "foto_balanca" | "danfe_entrada" | "comprovante_pagamento";

export const TIPOS: { tipo: TipoAnexo; rotulo: string; dica: string; arquivo: string; falta: string }[] = [
  { tipo: "identidade", rotulo: "Documento do cliente", dica: "RG ou CNH, frente e verso (pode ser mais de um arquivo)", arquivo: "Documento", falta: "Documento" },
  { tipo: "foto_balanca", rotulo: "Foto da balança", dica: "Confirmação do peso da joia", arquivo: "Balanca", falta: "Balança" },
  { tipo: "danfe_entrada", rotulo: "Nota Fiscal", dica: "Só se a DANFE não vier do Bling", arquivo: "NF", falta: "Nota Fiscal" },
  { tipo: "comprovante_pagamento", rotulo: "Comprovante de pagamento", dica: "PIX, TED ou recibo", arquivo: "Comprovante", falta: "Comprovante" },
];

// O bucket recusa o resto; conferir antes poupa o upload e dá mensagem clara.
export const ACEITOS = ["image/png", "image/jpeg", "application/pdf"];
export const ACCEPT = ".png,.jpg,.jpeg,.pdf,image/png,image/jpeg,application/pdf";
export const LIMITE = 20 * 1024 * 1024;

const tipoDoArquivo = (f: File) => {
  if (ACEITOS.includes(f.type)) return f.type;
  const ext = f.name.toLowerCase().split(".").pop();
  return ext === "png" ? "image/png" : ext === "jpg" || ext === "jpeg" ? "image/jpeg" : ext === "pdf" ? "application/pdf" : null;
};

/** Linha de fn_remessa_pendencias: a compra e o que falta, sem valor. */
export type Pendencia = {
  compra_id: string;
  data: string;
  pessoa_nome: string | null;
  nf_entrada: string | null;
  tem_chave: boolean;
  enviado: boolean;
  documentos: number;
  balanca: number;
  notas: number;
  comprovantes: number;
  faltando: string[];
  ultima_remessa: number | null;
  /** Nº da remessa em que foi cada parte da compra (9078): o ouro e a prata/outros. */
  remessa_ouro: number | null;
  remessa_outros: number | null;
  /** Comprador(es) das remessas em que a compra está. */
  remessa_comprador: string | null;
  /** "Vendido para" da compra (9077). */
  comprador_id: string | null;
  comprador_nome: string | null;
  /** Nº da avulsa em que a NF está e quantos gramas foram (9087). A NF inteira trava. */
  avulsa_numero: number | null;
  avulsa_gramas: number | null;
};

export function invalidarRemessa(compraId?: string) {
  queryClient.invalidateQueries({ queryKey: ["remessa_pendencias"] });
  queryClient.invalidateQueries({ queryKey: ["remessas"] });
  if (compraId) queryClient.invalidateQueries({ queryKey: ["remessa_anexos", compraId] });
}

export async function buscarPendencias(entidadeId: string, filtro: { de?: string | null; ate?: string | null; compras?: string[] }) {
  return fetchAll<Pendencia>((f, t) =>
    supabase
      .rpc("fn_remessa_pendencias", {
        p_entidade: entidadeId,
        p_de: filtro.de ?? undefined,
        p_ate: filtro.ate ?? undefined,
        p_compras: filtro.compras,
      })
      .order("data", { ascending: false })
      .order("compra_id")
      .range(f, t) as unknown as PromiseLike<{ data: Pendencia[] | null; error: { message: string } | null }>,
  );
}

export function usePendencias(entidadeId: string | undefined, de: string | null | undefined, ate: string | null | undefined, ativo = true) {
  return useQuery({
    queryKey: ["remessa_pendencias", entidadeId, de, ate],
    enabled: !!entidadeId && ativo,
    queryFn: () => buscarPendencias(entidadeId!, { de, ate }),
  });
}

export function useAnexosCompra(compraId: string | undefined) {
  return useQuery({
    queryKey: ["remessa_anexos", compraId],
    enabled: !!compraId,
    queryFn: async () => {
      const { data, error } = await supabase.from("documento").select("*").eq("compra_id", compraId!).order("created_at").order("id");
      if (error) throw error;
      return data;
    },
  });
}

// Nome do arquivo no caminho: só o que o storage aceita sem surpresa.
const nomeSeguro = (n: string) => n.normalize("NFD").replace(/[̀-ͯ]/g, "").replace(/[^\w.-]+/g, "_").slice(-80);

const avisar = (e: Error) => toast.error(e.message);

export function useAnexar(compraId: string) {
  const { userId } = useAuth();
  return useMutation({
    mutationFn: async ({ tipo, arquivos }: { tipo: TipoAnexo; arquivos: File[] }) => {
      const recusados = arquivos.filter((f) => !tipoDoArquivo(f) || f.size > LIMITE);
      if (recusados.length) {
        throw new Error(
          `${recusados.map((f) => f.name).join(", ")}: só PNG, JPG ou PDF, até 20 MB por arquivo.`,
        );
      }
      for (const f of arquivos) {
        const mime = tipoDoArquivo(f)!;
        const caminho = `${compraId}/${crypto.randomUUID()}-${nomeSeguro(f.name)}`;
        const up = await supabase.storage.from(BUCKET).upload(caminho, f, { contentType: mime });
        if (up.error) throw new Error(`${f.name}: ${up.error.message}`);
        const { error } = await supabase.from("documento").insert({
          compra_id: compraId, tipo, storage_path: caminho, nome: f.name, mime_type: mime, bytes: f.size, enviado_por: userId,
        });
        if (error) {
          await supabase.storage.from(BUCKET).remove([caminho]);
          throw error;
        }
      }
      return arquivos.length;
    },
    onSuccess: (n) => {
      toast.success(n === 1 ? "Arquivo anexado." : `${n} arquivos anexados.`);
      invalidarRemessa(compraId);
    },
    onError: avisar,
  });
}

export function useRemoverAnexo(compraId: string) {
  return useMutation({
    mutationFn: async (a: Anexo) => {
      // A policy que recusa delete não dá erro: volta zero linhas.
      const { data, error } = await supabase.from("documento").delete().eq("id", a.id).select("id");
      if (error) throw error;
      if (!data?.length) throw new Error("Só quem enviou o arquivo ou a ContMax pode removê-lo.");
      await supabase.storage.from(BUCKET).remove([a.storage_path]);
    },
    onSuccess: () => invalidarRemessa(compraId),
    onError: avisar,
  });
}

export async function abrirAnexo(a: Anexo) {
  // O Safari do iPhone só abre aba dentro do próprio toque; depois de um await ele bloqueia
  // em silêncio. Por isso a aba nasce vazia agora e recebe o link quando ele chega.
  const aba = window.open("", "_blank");
  const { data, error } = await supabase.storage.from(BUCKET).createSignedUrl(a.storage_path, 60);
  if (error) {
    aba?.close();
    return toast.error(error.message);
  }
  if (!aba) return void (window.location.href = data.signedUrl);
  aba.opener = null;
  aba.location.href = data.signedUrl;
}

/** "Documento, Balança" → frase do aviso. */
export const textoFaltando = (f: string[]) => (f.length ? `Falta: ${f.join(", ")}` : "Completa");
