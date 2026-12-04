// Chamadas às Edge Functions do Bling (supabase/functions/bling-*). O navegador
// nunca vê token nem Client Secret: só pede, e a função fala com o Bling.

import { supabase } from "@/integrations/supabase/client";

export type NotaBling = {
  id: number;
  tipo: number;
  situacao: number;
  numero: string;
  dataEmissao: string;
  chaveAcesso: string | null;
  contatoNome: string | null;
  contatoDocumento: string | null;
};

export type DocumentoBling = { chave: string; xml?: string; erro?: string };

// A função responde { erro } com status de erro; o supabase-js embrulha isso num
// FunctionsHttpError genérico. Desembrulha para a mensagem em português chegar ao toast.
async function chamar<T>(funcao: string, corpo: Record<string, unknown>): Promise<T> {
  const { data, error } = await supabase.functions.invoke(funcao, { body: corpo });
  if (error) {
    let mensagem = error.message;
    try {
      const r = (error as { context?: Response }).context;
      mensagem = (await r?.json())?.erro ?? mensagem;
    } catch {
      /* resposta sem JSON: fica a mensagem original */
    }
    throw new Error(mensagem);
  }
  return data as T;
}

export type ConfiguracaoBling = { apps: Record<string, boolean>; origemPermitida: boolean; admin: boolean };

// O que falta configurar, sem expor valor nenhum: secrets de cada aplicativo e APP_ORIGENS.
export const configuracao = (entidades: string[]) =>
  chamar<ConfiguracaoBling>("bling-autorizacao", { acao: "configuracao", entidades });

// Devolve a URL do Bling para onde o navegador vai autorizar. Só admin.
export const urlDeAutorizacao = (entidadeId: string) =>
  chamar<{ url: string }>("bling-autorizacao", { entidade_id: entidadeId }).then((r) => r.url);

export const listarNotas = (entidadeId: string, de: string, ate: string, tipo: 0 | 1 = 0) =>
  chamar<{ completa: boolean; notas: NotaBling[] }>("bling-notas", { acao: "listar", entidade_id: entidadeId, de, ate, tipo });

// PDF da DANFE (base64) achado no Bling pela chave de acesso da compra. Vale
// para quem vê Compras (admin, operador, dono).
export const danfe = (compraId: string) =>
  chamar<{ nome: string; pdf: string }>("bling-notas", { acao: "danfe", compra_id: compraId });

// Baixa o PDF direto, sem aba nova.
export async function baixarDanfe(compraId: string) {
  const { nome, pdf } = await danfe(compraId);
  const bytes = Uint8Array.from(atob(pdf), (c) => c.charCodeAt(0));
  const url = URL.createObjectURL(new Blob([bytes], { type: "application/pdf" }));
  const a = document.createElement("a");
  a.href = url;
  a.download = nome;
  a.click();
  URL.revokeObjectURL(url);
}

export const xmlDasNotas = (entidadeId: string, chaves: string[]) =>
  chamar<{ documentos: DocumentoBling[] }>("bling-notas", { acao: "xml", entidade_id: entidadeId, chaves }).then((r) => r.documentos);
