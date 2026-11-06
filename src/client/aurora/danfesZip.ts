// DANFEs das compras escolhidas num .zip só (06/11/2026). Uma subpasta por
// atendimento, como pede a instrução 5 da Aurora: ele solta ali as fotos do
// documento e o comprovante. As DANFEs vêm uma por vez da bling-notas (o Bling
// limita requisições); a que falhar vai para o LEIA-ME e não derruba o zip.
// fflate entra por import() dinâmico, só no clique.

import { danfe } from "@/client/bling";
import { temDanfe } from "@/client/aurora/linhas";
import type { Views } from "@/integrations/supabase/client";

type Compra = Views<"vw_compra">;

const pasta = (texto: string) => texto.replace(/[\\/:*?"<>|]+/g, " ").replace(/\s+/g, " ").trim();

export async function baixarDanfesZip({ compras, nome, onProgresso }: {
  compras: Compra[];
  nome: string;
  onProgresso: (feitas: number, total: number) => void;
}): Promise<{ baixadas: number; falhas: string[] }> {
  const { zipSync, strToU8 } = await import("fflate");
  const alvo = compras.filter(temDanfe).sort((a, b) => (a.data ?? "").localeCompare(b.data ?? ""));
  const arquivos: Record<string, Uint8Array> = {};
  const falhas: string[] = [];

  for (const [i, c] of alvo.entries()) {
    onProgresso(i, alvo.length);
    const rotulo = pasta(`${c.data} - ${c.pessoa_nome ?? "sem nome"} - NF ${c.nf_entrada ?? "sem número"}`);
    try {
      const { nome: arq, pdf } = await danfe(c.id!);
      arquivos[`${rotulo}/${pasta(arq)}`] = Uint8Array.from(atob(pdf), (ch) => ch.charCodeAt(0));
    } catch (e) {
      falhas.push(`${rotulo}: ${(e as Error).message}`);
    }
  }
  onProgresso(alvo.length, alvo.length);

  if (falhas.length) arquivos["LEIA-ME.txt"] = strToU8(`DANFEs que não vieram do Bling:\r\n\r\n${falhas.join("\r\n")}\r\n`);
  const baixadas = alvo.length - falhas.length;
  if (baixadas > 0) {
    // PDF já é comprimido: level 0 só empacota, e é bem mais rápido.
    const zip = zipSync(arquivos, { level: 0 });
    const url = URL.createObjectURL(new Blob([zip], { type: "application/zip" }));
    const a = document.createElement("a");
    a.href = url;
    a.download = `${nome}.zip`;
    a.click();
    URL.revokeObjectURL(url);
  }
  return { baixadas, falhas };
}
