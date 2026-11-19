// Planilha da Aurora Minerals ("OPERAÇÕES - REC JOIAS VAREJO", 06/11/2026).
//
// Quando a Dex Gold vende o ouro à Aurora, informa de onde ele veio: uma linha por
// compra, na planilha compartilhada deles no SharePoint. Este arquivo é a fonte
// única do formato — a colagem (ColarNaAurora) e a planilha nova (planilhaAurora)
// saem daqui.
//
// Colunas da Aurora: A Nº OP (pré-numerada) · B DATA · C NOME · D CPF · E PESO BRUTO
// · F PESO FINO ESTIMADO · G TEOR (K) · H DESCRIÇÃO · I PESO NF (KG)* · J VALOR
// UNITÁRIO* · K VALOR PAGO · L DOCUMENTAÇÃO* · M NF COMPRA · N Nº CONTROLE EMBALAGEM
// · O ACUMULADO CLIENTE* · P QTD OPERAÇÕES* · Q–S análise da Aurora.
// (*) fórmula na planilha deles: NUNCA colar por cima. Por isso a colagem vai em
// três blocos que só tocam colunas de entrada: B–G, K e M.

import type { Views } from "@/integrations/supabase/client";
import { cpf as fmtCpf, data as fmtData } from "@/lib/format";

type Compra = Views<"vw_compra">;
/** O que a linha da Aurora usa da compra (a remessa busca só essas colunas). */
export type CompraAurora = Pick<Compra, "id" | "situacao" | "nf_entrada" | "data" | "pessoa_nome" | "cpf" | "peso_ouro_g" | "gramas_finas_declaradas" | "composicao" | "valor_pago">;

// Quem vende para a Aurora: Dex Gold e, desde 17/11/2026, a L'FEMME. Pelo CNPJ,
// como a marca (marca.ts) — nome de entidade muda, CNPJ não.
const CNPJS_AURORA = new Set(["44439352000113", "54589103000168"]);
export const vendeParaAurora = (documento: string | null | undefined) => CNPJS_AURORA.has((documento ?? "").replace(/\D/g, ""));

export const CANCELADA = "OPERAÇÃO CANCELADA";
export const DOCUMENTACAO = "RG OU CNH FRENTE E VERSO";

export const CABECALHO = [
  "Nº OP", "DATA", "NOME DO CLIENTE", "CPF", "PESO BRUTO JOIA (GR)", "PESO FINO ESTIMADO (GR)",
  "TEOR DO OURO (K)", "DESCRIÇÃO DA JOIA", "PESO NF (KG)", "VALOR UNITÁRIO", "VALOR PAGO (R$) OURO",
  "DOCUMENTAÇÃO DO CLIENTE", "NOTA FISCAL (COMPRA)", "Nº CONTROLE EMBALAGEM", "ACUMULADO CLIENTE",
  "QTD OPERAÇÕES", "PESO FINO (GR)", "TEOR", "NOTA FISCAL (VENDA)",
] as const;

export const INSTRUCOES =
  "INSTRUÇÕES DE USO: 1- Para cada atendimento deverá ter uma pasta com a Foto da balança, Ficha cadastral, CNH ou RG, " +
  "Comprovante de pagamento, Envelope com a joia lacrada e NF de compra. 2 - Cada operação deverá ser entregue em envelope " +
  "lacrado com nº de controle de embalagem ou com a numeração do atendimento. 3 - Em caso de operações canceladas, apenas " +
  "escrever no nome do cliente \"OPERAÇÃO CANCELADA\", nº da NF e deixar os demais itens vazios. 4 - Preencher corretamente " +
  "a descrição das jóias, incluindo a quantidade de cada item e em caso de peças avariadas discriminar como Fragmentos de " +
  "joias, por exemplo: \"1 anel, 2 pares de brincos, 3 pingentes e fragmentos de jóias\". 5 - Toda a documentação de cada " +
  "cliente deverá ser enviada em uma pasta zipada, com subpastas de cada atendimento.";

/** Uma linha da Aurora, só com as colunas de entrada. Números como número. */
export type LinhaAurora = {
  compraId: string;
  cancelada: boolean;
  data: string | null; // ISO
  nome: string;
  cpf: string;
  pesoBruto: number | null;
  pesoFino: number | null;
  teor: string;
  descricao: string;
  valorPago: number | null;
  nf: string;
  controle: string;
};

// "14k 1.0 g · 18k 8.6 g" → "14k/18k". Prata e outros metais saem pelo rótulo.
const rotulosDaComposicao = (composicao: string | null | undefined) =>
  (composicao ?? "")
    .split("·")
    .map((p) => p.trim().replace(/\s+[\d.,]+\s*g$/i, "").trim())
    .filter(Boolean);

export function teoresDaComposicao(composicao: string | null | undefined): string {
  return [...new Set(rotulosDaComposicao(composicao))].join("/");
}

/** Só os teores de ouro ("18k/Prata" → "18k"; "20/21k" fica): prata e outros metais não vão à Aurora (16/11/2026). */
export function teoresDeOuro(composicao: string | null | undefined): string {
  return [...new Set(rotulosDaComposicao(composicao).filter((r) => /^\d+(\/\d+)?k$/i.test(r)))].join("/");
}

export function linhaAurora(c: CompraAurora): LinhaAurora {
  const cancelada = c.situacao === "cancelada";
  const base = { compraId: c.id!, cancelada, nf: c.nf_entrada ?? "", descricao: "", controle: "" };
  // Instrução 3 da Aurora: cancelada leva só o aviso no nome e a NF.
  if (cancelada) return { ...base, data: null, nome: CANCELADA, cpf: "", pesoBruto: null, pesoFino: null, teor: "", valorPago: null };
  return {
    ...base,
    data: c.data,
    nome: (c.pessoa_nome ?? "").trim(),
    cpf: fmtCpf(c.cpf),
    // Só o ouro: prata e outros metais da mesma nota não vão à Aurora (vw_compra.peso_ouro_g, 9074).
    pesoBruto: c.peso_ouro_g,
    pesoFino: c.gramas_finas_declaradas,
    teor: teoresDeOuro(c.composicao),
    valorPago: c.valor_pago,
  };
}

/** Compra com NF-e que ainda vale (cancelada não baixa DANFE). */
export const temDanfe = (c: Compra) => !!c.nf_entrada_chave && c.situacao !== "cancelada";

/** Na ordem da planilha: mais antiga primeiro. */
export const linhasAurora = (compras: CompraAurora[]) =>
  [...compras]
    .sort((a, b) => (a.data ?? "").localeCompare(b.data ?? "") || (a.nf_entrada ?? "").localeCompare(b.nf_entrada ?? ""))
    .map(linhaAurora);

// A planilha da Aurora está em formato americano ("9.0", "R$ 3,300.00"): ponto
// decimal, sem separador de milhar — senão o Excel lê 3.940,00 como texto.
const n = (v: number | null | undefined, casas: number) => (v == null ? "" : Number(v).toFixed(casas));
// Tab ou quebra de linha dentro de um campo abriria célula/linha nova na colagem.
const limpo = (v: string) => v.replace(/[\t\r\n]+/g, " ");

export type Bloco = { id: string; colunas: string; inicio: string; cabecalho: string[]; linhas: string[][] };

/** Os três blocos de colagem — nenhum encosta numa coluna de fórmula. */
export function blocosAurora(linhas: LinhaAurora[]): Bloco[] {
  return [
    {
      id: "cliente",
      colunas: "B → G",
      inicio: "B",
      cabecalho: ["DATA", "NOME DO CLIENTE", "CPF", "PESO BRUTO", "PESO FINO EST.", "TEOR (K)"],
      linhas: linhas.map((l) => [l.data ? fmtData(l.data) : "", l.nome, l.cpf, n(l.pesoBruto, 1), n(l.pesoFino, 2), l.teor]),
    },
    {
      id: "valor",
      colunas: "K",
      inicio: "K",
      cabecalho: ["VALOR PAGO (R$) OURO"],
      linhas: linhas.map((l) => [n(l.valorPago, 2)]),
    },
    {
      id: "nf",
      colunas: "M",
      inicio: "M",
      cabecalho: ["NOTA FISCAL (COMPRA)"],
      linhas: linhas.map((l) => [l.nf]),
    },
  ];
}

export const tsv = (b: Bloco) => b.linhas.map((l) => l.map(limpo).join("\t")).join("\n");
