// ZIP da remessa à Aurora (13/11/2026; substitui o "DANFEs (.zip)" de 06/11).
// Uma pasta por compra, como pede a instrução 5 da Aurora:
//
//   2026-11-05 - FULANO - NF 63990348/
//     Documento-1.jpg, Documento-2.jpg   (frente e verso)
//     Balanca-1.jpg
//     NF-63990348.pdf                    (anexada; sem ela, a DANFE do Bling)
//     Comprovante-1.pdf
//
// O que falta ou não veio vai para o LEIA-ME.txt e não derruba o zip. As
// DANFEs vêm uma por vez (o Bling limita requisições). fflate só no clique.

import { danfe } from "@/client/bling";
import { supabase } from "@/integrations/supabase/client";
import { BUCKET, TIPOS, type Anexo } from "./useRemessa";
import { textoAdicional, type Adicional } from "./adicional";

export type CompraDaRemessa = {
  id: string;
  data: string | null;
  pessoa_nome: string | null;
  nf_entrada: string | null;
  nf_entrada_chave: string | null;
};

const pasta = (texto: string) => texto.replace(/[\\/:*?"<>|]+/g, " ").replace(/\s+/g, " ").trim();
const extensao = (a: Anexo) =>
  a.mime_type === "application/pdf" ? "pdf" : a.mime_type === "image/png" ? "png" : a.mime_type === "image/jpeg" ? "jpg" : (a.storage_path.split(".").pop() ?? "bin");

async function anexosDas(ids: string[]) {
  const todos: Anexo[] = [];
  for (let i = 0; i < ids.length; i += 100) {
    const { data, error } = await supabase.from("documento").select("*").in("compra_id", ids.slice(i, i + 100)).order("created_at").order("id");
    if (error) throw error;
    todos.push(...data);
  }
  return todos;
}

export async function baixarRemessaZip({ compras, adicionais = [], nome, onProgresso }: {
  compras: CompraDaRemessa[];
  /** Ouro adicional sem NF (9085): não tem documento, só vai listado no LEIA-ME. */
  adicionais?: Adicional[];
  nome: string;
  onProgresso: (feitas: number, total: number) => void;
}): Promise<{ arquivos: number; avisos: string[] }> {
  const { zipSync, strToU8 } = await import("fflate");
  const alvo = [...compras].sort((a, b) => (a.data ?? "").localeCompare(b.data ?? "") || (a.nf_entrada ?? "").localeCompare(b.nf_entrada ?? ""));
  const anexos = await anexosDas(alvo.map((c) => c.id));
  const arquivos: Record<string, Uint8Array> = {};
  const avisos: string[] = [];

  for (const [i, c] of alvo.entries()) {
    onProgresso(i, alvo.length);
    const rotulo = pasta(`${c.data} - ${c.pessoa_nome ?? "sem nome"} - NF ${c.nf_entrada ?? "sem número"}`);
    const daCompra = anexos.filter((a) => a.compra_id === c.id);
    const faltam: string[] = [];

    for (const t of TIPOS) {
      const doTipo = daCompra.filter((a) => a.tipo === t.tipo);
      if (t.tipo === "danfe_entrada" && doTipo.length === 0) {
        if (!c.nf_entrada_chave) {
          faltam.push(t.falta);
          continue;
        }
        try {
          const { pdf } = await danfe(c.id);
          arquivos[`${rotulo}/NF-${pasta(c.nf_entrada ?? "sem-numero")}.pdf`] = Uint8Array.from(atob(pdf), (ch) => ch.charCodeAt(0));
        } catch (e) {
          faltam.push(`Nota Fiscal (o Bling não devolveu a DANFE: ${(e as Error).message})`);
        }
        continue;
      }
      if (doTipo.length === 0) {
        faltam.push(t.falta);
        continue;
      }
      for (const [n, a] of doTipo.entries()) {
        const { data, error } = await supabase.storage.from(BUCKET).download(a.storage_path);
        if (error || !data) {
          faltam.push(`${t.falta} (${a.nome ?? "arquivo"} não baixou: ${error?.message ?? "vazio"})`);
          continue;
        }
        const sufixo = t.tipo === "danfe_entrada" ? (doTipo.length > 1 ? `-${n + 1}` : "") : `-${n + 1}`;
        const base = t.tipo === "danfe_entrada" ? `NF-${pasta(c.nf_entrada ?? "sem-numero")}` : t.arquivo;
        arquivos[`${rotulo}/${base}${sufixo}.${extensao(a)}`] = new Uint8Array(await data.arrayBuffer());
      }
    }
    if (faltam.length) avisos.push(`${rotulo}: ${faltam.join("; ")}`);
  }
  onProgresso(alvo.length, alvo.length);

  const total = Object.keys(arquivos).length;
  if (total === 0) throw new Error("Nenhum arquivo para pôr no ZIP: as compras escolhidas não têm anexos nem DANFE no Bling.");
  const leiame = [
    avisos.length ? `Faltando nesta remessa:\r\n\r\n${avisos.join("\r\n")}\r\n` : "",
    adicionais.length ? `Ouro adicional (sem NF, sem pasta):\r\n\r\n${adicionais.map(textoAdicional).join("\r\n")}\r\n` : "",
  ].filter(Boolean);
  if (leiame.length) arquivos["LEIA-ME.txt"] = strToU8(leiame.join("\r\n"));
  // Foto e PDF já vêm comprimidos: level 0 só empacota, e é bem mais rápido.
  const zip = zipSync(arquivos, { level: 0 });
  const url = URL.createObjectURL(new Blob([zip], { type: "application/zip" }));
  const a = document.createElement("a");
  a.href = url;
  a.download = `${nome}.zip`;
  a.click();
  URL.revokeObjectURL(url);
  return { arquivos: total, avisos };
}
