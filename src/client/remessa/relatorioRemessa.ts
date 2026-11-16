// Relatório em PDF de uma remessa à Aurora (14/11/2026): as compras que foram no
// ZIP, com ouro bruto (sem prata/outros), ouro puro, teor, valor e o que faltava na hora. Canceladas
// depois aparecem em cinza e não somam.

import { cabecalho, MARGEM, nomeDeArquivo, rodape } from "@/client/pdf";
import { teoresDeOuro } from "@/client/aurora/linhas";
import { brl, data as fmtData, documento, num } from "@/lib/format";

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
};

export async function baixarRelatorioRemessa({ numero, criadaEm, criadaPor, situacao, importada, compras, empresa, logoEmpresa, hoje }: {
  numero: number;
  criadaEm: string;
  criadaPor: string | null;
  /** "Montada", "Enviada em 16/07/2026" ou "Parada". */
  situacao: string;
  /** Leva antiga, trazida das pastas (9073). */
  importada: boolean;
  compras: CompraDoRelatorio[];
  empresa: string;
  logoEmpresa: string;
  hoje: string;
}) {
  const [{ jsPDF }, { autoTable }] = await Promise.all([import("jspdf"), import("jspdf-autotable")]);
  const doc = new jsPDF({ unit: "mm", format: "a4", orientation: "landscape" });
  const quando = new Date(criadaEm).toLocaleString("pt-BR", { dateStyle: "short", timeStyle: "short" });
  const inicio = await cabecalho(doc, {
    logoEmpresa,
    titulo: `Remessa à Aurora nº ${numero}`,
    linhas: [
      empresa,
      importada
        ? `${situacao} · leva registrada a partir das pastas`
        : `${situacao} · montada em ${quando}${criadaPor ? ` por ${criadaPor}` : ""}`,
    ],
  });

  const validas = compras.filter((c) => c.situacao !== "cancelada");
  const corpo = compras.map((c) => [
    fmtData(c.data),
    (c.pessoa_nome ?? "").trim() + (c.situacao === "cancelada" ? " (cancelada depois)" : ""),
    documento(c.cpf),
    c.nf_entrada ?? "—",
    c.peso_ouro_g != null ? `${num(c.peso_ouro_g, 1)} g` : "—",
    c.gramas_finas_declaradas != null ? `${num(c.gramas_finas_declaradas, 2)} g` : "—",
    (teoresDeOuro(c.composicao) || "—") + ((c.peso_outros_g ?? 0) > 0 ? ` (fora: ${num(c.peso_outros_g!, 1)} g prata/outros)` : ""),
    brl(c.valor_pago),
    c.faltando.join(", "),
  ]);
  const bruto = validas.reduce((s, c) => s + (c.peso_ouro_g ?? 0), 0);
  const puro = validas.reduce((s, c) => s + (c.gramas_finas_declaradas ?? 0), 0);
  const valor = validas.reduce((s, c) => s + (c.valor_pago ?? 0), 0);
  corpo.push([`${validas.length} ${validas.length === 1 ? "compra" : "compras"}`, "Total", "", "", `${num(bruto, 1)} g`, `${num(puro, 2)} g`, "", brl(valor), ""]);
  const LINHA_TOTAL = corpo.length - 1;
  const DIREITA = [4, 5, 7];

  autoTable(doc, {
    startY: inicio,
    margin: { left: MARGEM, right: MARGEM, bottom: 18 },
    head: [["Data", "Cliente", "CPF/CNPJ", "NF", "Ouro bruto", "Ouro puro", "Teor", "Valor pago", "Faltava"]],
    body: corpo,
    theme: "plain",
    styles: { font: "helvetica", fontSize: 9, cellPadding: { top: 1.8, bottom: 1.8, left: 2, right: 2 }, textColor: 40 },
    headStyles: { fontStyle: "bold", textColor: 255, fillColor: [43, 43, 43] },
    columnStyles: { 4: { halign: "right" }, 5: { halign: "right" }, 7: { halign: "right" } },
    didParseCell: (c) => {
      if (c.section === "head" && DIREITA.includes(c.column.index)) c.cell.styles.halign = "right";
      if (c.section !== "body") return;
      if (c.row.index === LINHA_TOTAL) {
        c.cell.styles.fontStyle = "bold";
        c.cell.styles.fillColor = [244, 239, 226];
      } else if (compras[c.row.index]?.situacao === "cancelada") {
        c.cell.styles.textColor = 150;
      } else if (c.column.index === 8) {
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
  doc.save(`relatorio-remessa-${numero}-${nomeDeArquivo(empresa)}-${hoje}.pdf`);
}
