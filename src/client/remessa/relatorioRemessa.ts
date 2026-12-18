// Relatório em PDF de uma remessa (14/11/2026; comprador e metal desde 19/11/2026, 9078): as
// compras que foram no ZIP, com o peso da parte enviada (ouro bruto e puro, prata/outros ou os dois),
// teor, valor e o que faltava na hora. Canceladas depois aparecem em cinza e não somam.

import { cabecalho, MARGEM, nomeDeArquivo, rodape } from "@/client/pdf";
import { teoresDeOuro } from "@/client/aurora/linhas";
import { brl, data as fmtData, documento, num } from "@/lib/format";
import { gramasDosAdicionais, type Adicional } from "./adicional";
import { gramasDosItens, textoItens, type ItemAvulsa } from "./avulsa";

export type CompraDoRelatorio = {
  data: string | null;
  pessoa_nome: string | null;
  cpf: string | null;
  nf_entrada: string | null;
  situacao: string | null;
  /** Gramas brutas de ouro (vw_compra.peso_ouro_g); prata e outros metais ficam fora. */
  peso_ouro_g: number | null;
  peso_outros_g: number | null;
  gramas_finas_declaradas: number | null;
  composicao: string | null;
  valor_pago: number | null;
  faltando: string[];
  /** Avulsa (9087): o que foi de cada teor da NF. */
  itens?: ItemAvulsa[];
};

export async function baixarRelatorioRemessa({ numero, tipo = "exportacao", comprador, metal, criadaEm, criadaPor, situacao, importada, compras, adicionais = [], empresa, logoEmpresa, hoje }: {
  numero: number;
  /** Avulsa (9087): pesos = o que foi de cada NF, sem valor pago. */
  tipo?: "exportacao" | "avulsa";
  /** "Aurora" ou o nome da empresa compradora. */
  comprador: string;
  /** O que foi: ouro, outros (prata e outros metais) ou tudo. */
  metal: "ouro" | "outros" | "tudo";
  criadaEm: string;
  criadaPor: string | null;
  /** "Montada", "Enviada em 16/07/2026" ou "Parada". */
  situacao: string;
  /** Leva antiga, trazida das pastas (9073). */
  importada: boolean;
  compras: CompraDoRelatorio[];
  /** Ouro adicional sem NF (9085): linhas depois das compras, somadas no total. */
  adicionais?: Adicional[];
  empresa: string;
  logoEmpresa: string;
  hoje: string;
}) {
  const [{ jsPDF }, { autoTable }] = await Promise.all([import("jspdf"), import("jspdf-autotable")]);
  const avulsa = tipo === "avulsa";
  const doc = new jsPDF({ unit: "mm", format: "a4", orientation: "landscape" });
  const quando = new Date(criadaEm).toLocaleString("pt-BR", { dateStyle: "short", timeStyle: "short" });
  const inicio = await cabecalho(doc, {
    logoEmpresa,
    titulo: `${avulsa ? "Remessa avulsa" : "Remessa"} ${comprador === "Aurora" ? "à Aurora" : `para ${comprador}`} nº ${numero}`,
    linhas: [
      empresa,
      importada
        ? `${situacao} · leva registrada a partir das pastas`
        : `${situacao} · montada em ${quando}${criadaPor ? ` por ${criadaPor}` : ""}`,
    ],
  });

  const validas = compras.filter((c) => c.situacao !== "cancelada");
  // Colunas de peso conforme o que foi: ouro (bruto, puro, teor e a prata "fora"),
  // prata/outros (só o peso deles) ou tudo (ouro e, na composição, a prata junto).
  const g = (v: number | null | undefined, casas: number) => (v != null ? `${num(v, casas)} g` : "—");
  const outros = (c: CompraDoRelatorio) => c.peso_outros_g ?? 0;
  const pesosAvulsa = (c: CompraDoRelatorio): [string, string, string] => {
    const itens = c.itens ?? [];
    const gi = gramasDosItens(itens);
    return metal === "outros"
      ? [`${num(gi.fora, 1)} g`, textoItens(itens) || "—", ""]
      : [`${num(gi.bruto, 1)} g`, `${num(gi.puro, 2)} g`, textoItens(itens) || "—"];
  };
  const pesos = (c: CompraDoRelatorio): [string, string, string] =>
    avulsa ? pesosAvulsa(c) : metal === "outros"
      ? [g(c.peso_outros_g, 1), c.composicao ?? "—", ""]
      : [
          g(c.peso_ouro_g, 1),
          g(c.gramas_finas_declaradas, 2),
          (teoresDeOuro(c.composicao) || "—") + (outros(c) > 0
            ? metal === "tudo" ? ` + ${num(outros(c), 1)} g prata/outros` : ` (fora: ${num(outros(c), 1)} g prata/outros)`
            : ""),
        ];
  const corpo = compras.map((c) => [
    fmtData(c.data),
    (c.pessoa_nome ?? "").trim() + (c.situacao === "cancelada" ? " (cancelada depois)" : ""),
    documento(c.cpf),
    c.nf_entrada ?? "—",
    ...pesos(c),
    ...(avulsa ? [] : [brl(c.valor_pago)]),
    c.faltando.join(", "),
  ]);
  // Ouro adicional (sem NF): uma linha cada, sem data, CPF, NF nem valor.
  const PRIMEIRO_ADICIONAL = corpo.length;
  for (const a of adicionais) {
    corpo.push([
      "", `${a.descricao} (ouro adicional, sem NF)`, "", "",
      ...(metal === "outros"
        ? [a.ouro ? "" : `${num(a.gramas, 1)} g`, a.rotulo, ""]
        : a.ouro
          ? [`${num(a.gramas, 1)} g`, `${num(a.puro, 2)} g`, a.rotulo]
          : ["", "", `${a.rotulo} ${num(a.gramas, 1)} g`]),
      ...(avulsa ? [""] : ["", ""]),
    ]);
  }
  const ga = gramasDosAdicionais(adicionais);
  const gi = gramasDosItens(validas.flatMap((c) => c.itens ?? []));
  const bruto = avulsa ? gi.bruto + ga.bruto : validas.reduce((s, c) => s + (c.peso_ouro_g ?? 0), ga.bruto);
  const puro = avulsa ? gi.puro + ga.puro : validas.reduce((s, c) => s + (c.gramas_finas_declaradas ?? 0), ga.puro);
  const fora = avulsa ? gi.fora + ga.fora : validas.reduce((s, c) => s + outros(c), ga.fora);
  const valor = validas.reduce((s, c) => s + (c.valor_pago ?? 0), 0);
  const totalPesos = metal === "outros"
    ? [`${num(fora, 1)} g`, "", ""]
    : [`${num(bruto, 1)} g`, `${num(puro, 2)} g`, metal === "tudo" && fora > 0 ? `+ ${num(fora, 1)} g prata/outros` : ""];
  const quantos = `${validas.length} ${validas.length === 1 ? "compra" : "compras"}`
    + (adicionais.length ? ` + ${adicionais.length} ${adicionais.length === 1 ? "adicional" : "adicionais"}` : "");
  corpo.push([quantos, "Total", "", "", ...totalPesos, ...(avulsa ? [] : [brl(valor)]), ""]);
  const LINHA_TOTAL = corpo.length - 1;
  const DIREITA = metal === "outros" ? (avulsa ? [4] : [4, 7]) : avulsa ? [4, 5] : [4, 5, 7];
  const FALTAVA = avulsa ? 7 : 8;

  autoTable(doc, {
    startY: inicio,
    margin: { left: MARGEM, right: MARGEM, bottom: 18 },
    head: [["Data", "Cliente", "CPF/CNPJ", "NF",
      ...(metal === "outros" ? ["Prata/outros", "Composição", ""] : ["Ouro bruto", "Ouro puro", metal === "tudo" ? "Teor e prata/outros" : "Teor"]),
      ...(avulsa ? [] : ["Valor pago"]), "Faltava"]],
    body: corpo,
    theme: "plain",
    styles: { font: "helvetica", fontSize: 9, cellPadding: { top: 1.8, bottom: 1.8, left: 2, right: 2 }, textColor: 40 },
    headStyles: { fontStyle: "bold", textColor: 255, fillColor: [43, 43, 43] },
    columnStyles: Object.fromEntries(DIREITA.map((i) => [i, { halign: "right" as const }])),
    didParseCell: (c) => {
      if (c.section === "head" && DIREITA.includes(c.column.index)) c.cell.styles.halign = "right";
      if (c.section !== "body") return;
      if (c.row.index === LINHA_TOTAL) {
        c.cell.styles.fontStyle = "bold";
        c.cell.styles.fillColor = [244, 239, 226];
      } else if (c.row.index >= PRIMEIRO_ADICIONAL) {
        c.cell.styles.fontStyle = "italic";
      } else if (compras[c.row.index]?.situacao === "cancelada") {
        c.cell.styles.textColor = 150;
      } else if (c.column.index === FALTAVA) {
        c.cell.styles.textColor = [180, 83, 9];
      }
    },
    didDrawCell: (c) => {
      if (c.section === "body" && c.row.index < LINHA_TOTAL) {
        doc.setDrawColor(225).setLineWidth(0.2).line(c.cell.x, c.cell.y + c.cell.height, c.cell.x + c.cell.width, c.cell.y + c.cell.height);
      }
    },
  });

  rodape(doc);
  doc.save(`relatorio-${avulsa ? "avulsa" : "remessa"}-${nomeDeArquivo(comprador)}-${numero}-${nomeDeArquivo(empresa)}-${hoje}.pdf`);
}
