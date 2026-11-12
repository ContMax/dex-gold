// "Verificar enviadas" (06/11/2026): a planilha da Aurora é uma só e cumulativa —
// toda operação da Dex que já foi informada tem a NF na coluna NOTA FISCAL
// (COMPRA). O portal não lê o SharePoint (outro domínio, pede sessão Microsoft),
// então lê a planilha baixada (CSV ou .xlsx) e compara pelas NFs. A planilha é a
// fonte da verdade: o que está lá vira Sim; o que não está, Não.
// Exceção (12/11/2026): compra cancelada nunca é enviada, mesmo com a NF na
// planilha (a Aurora lista "OPERAÇÃO CANCELADA" + NF). Fica Não; o banco garante (9062).

import type { Views } from "@/integrations/supabase/client";

type Compra = Pick<Views<"vw_compra">, "id" | "nf_entrada" | "enviado" | "pessoa_nome" | "data" | "situacao">;

const normalizar = (v: string) => v.normalize("NFD").replace(/[̀-ͯ]/g, "").toUpperCase();
const COLUNA_M = 12; // índice 0: A=0 … M=12

// CSV com aspas (campos com vírgula, aspas dobradas e quebra de linha).
function lerCsv(texto: string, sep: string): string[][] {
  const linhas: string[][] = [];
  let linha: string[] = [];
  let campo = "";
  let aspas = false;
  for (let i = 0; i < texto.length; i++) {
    const ch = texto[i];
    if (aspas) {
      if (ch === '"' && texto[i + 1] === '"') { campo += '"'; i++; }
      else if (ch === '"') aspas = false;
      else campo += ch;
    } else if (ch === '"') aspas = true;
    else if (ch === sep) { linha.push(campo); campo = ""; }
    else if (ch === "\n" || ch === "\r") {
      if (ch === "\r" && texto[i + 1] === "\n") i++;
      linha.push(campo); linhas.push(linha); linha = []; campo = "";
    } else campo += ch;
  }
  if (campo || linha.length) { linha.push(campo); linhas.push(linha); }
  return linhas;
}

/** Coluna da NF de compra: pelo cabeçalho nas 5 primeiras linhas; senão, M. */
function colunaNf(linhas: string[][]): { coluna: number; achouCabecalho: boolean; inicio: number } {
  for (let r = 0; r < Math.min(5, linhas.length); r++) {
    const c = linhas[r].findIndex((v) => {
      const t = normalizar(v ?? "");
      // Célula curta: um CSV de ";" lido com "," vira uma célula com a linha toda,
      // que também contém "NOTA FISCAL" e "COMPRA" — e traria as NFs de venda.
      return t.length <= 40 && t.includes("NOTA FISCAL") && t.includes("COMPRA");
    });
    if (c >= 0) return { coluna: c, achouCabecalho: true, inicio: r + 1 };
  }
  return { coluna: COLUNA_M, achouCabecalho: false, inicio: 0 };
}

export type NfsDaPlanilha = { nfs: Set<string>; achouCabecalho: boolean; linhas: number };

function extrair(linhas: string[][]): NfsDaPlanilha {
  const { coluna, achouCabecalho, inicio } = colunaNf(linhas);
  const nfs = new Set<string>();
  for (const l of linhas.slice(inicio)) {
    // "63990044/63990056" e "NF 63990364/" também valem.
    for (const m of (l[coluna] ?? "").matchAll(/\d{6,}/g)) nfs.add(m[0].replace(/^0+/, ""));
  }
  return { nfs, achouCabecalho, linhas: linhas.length - inicio };
}

export async function nfsDaPlanilha(arquivo: File): Promise<NfsDaPlanilha> {
  if (/\.xlsx$/i.test(arquivo.name)) {
    const { default: ExcelJS } = await import("exceljs");
    const wb = new ExcelJS.Workbook();
    await wb.xlsx.load(await arquivo.arrayBuffer());
    // A aba que tiver o cabeçalho; senão a primeira.
    const abas = wb.worksheets.map((ws) => {
      const linhas: string[][] = [];
      ws.eachRow({ includeEmpty: true }, (row) => {
        const l: string[] = [];
        row.eachCell({ includeEmpty: true }, (cell, col) => { l[col - 1] = cell.text ?? ""; });
        linhas.push(l);
      });
      return linhas;
    });
    const aba = abas.find((l) => colunaNf(l).achouCabecalho) ?? abas[0] ?? [];
    return extrair(aba);
  }
  // CSV: Excel em português separa com ";"; o export do SharePoint, com ",".
  const texto = await arquivo.text();
  const porVirgula = lerCsv(texto, ",");
  if (colunaNf(porVirgula).achouCabecalho) return extrair(porVirgula);
  const porPontoVirgula = lerCsv(texto, ";");
  return extrair(colunaNf(porPontoVirgula).achouCabecalho ? porPontoVirgula : porVirgula);
}

export type Comparacao = {
  paraSim: Compra[];
  paraNao: Compra[];
  iguais: number;
  naoEncontradas: string[];
};

const chave = (nf: string | null | undefined) => (nf ?? "").replace(/\D/g, "").replace(/^0+/, "");

export function compararEnviadas(compras: Compra[], nfs: Set<string>): Comparacao {
  const paraSim: Compra[] = [];
  const paraNao: Compra[] = [];
  let iguais = 0;
  const doPortal = new Set<string>();
  for (const c of compras) {
    const k = chave(c.nf_entrada);
    if (!k) continue;
    doPortal.add(k);
    const naPlanilha = nfs.has(k) && c.situacao !== "cancelada";
    if (naPlanilha === !!c.enviado) iguais++;
    else (naPlanilha ? paraSim : paraNao).push(c);
  }
  const naoEncontradas = [...nfs].filter((n) => !doPortal.has(n)).sort();
  return { paraSim, paraNao, iguais, naoEncontradas };
}
