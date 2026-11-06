// Relatório em PDF das compras por quilate (28/10/2026): o mesmo resumo da tela
// (fn_teores_periodo, só compras confirmadas desde a 9057), sem porcentagens. O
// período sai sempre em datas. jsPDF entra por import() dinâmico, só no clique.

import { cabecalho, MARGEM, nomeDeArquivo, rodape } from "@/client/pdf";
import type { LinhaTeor, ValoresPeriodo } from "@/client/TeorCompra";
import { brl, data as fmtData, num } from "@/lib/format";

type Opcoes = {
  linhas: LinhaTeor[];
  valores: ValoresPeriodo;
  empresa: string;
  logoEmpresa: string;
  de: string;
  ate: string;
};

export async function baixarRelatorioTeores({ linhas, valores, empresa, logoEmpresa, de, ate }: Opcoes) {
  const [{ jsPDF }, { autoTable }] = await Promise.all([import("jspdf"), import("jspdf-autotable")]);

  const doc = new jsPDF({ unit: "mm", format: "a4" });
  const margem = MARGEM;
  const inicio = await cabecalho(doc, {
    logoEmpresa,
    titulo: "Relatório de compras por quilate",
    linhas: [empresa, `Período: ${fmtData(de)} a ${fmtData(ate)}`],
  });

  const ouro = linhas.filter((l) => l.metal === "ouro");
  const naoOuro = linhas.filter((l) => l.teor_id != null && l.metal !== "ouro");
  const semTeor = linhas.find((l) => l.teor_id == null);
  const totalBruto = ouro.reduce((s, l) => s + l.gramas_brutas, 0);
  const totalPuro = ouro.reduce((s, l) => s + (l.gramas_finas ?? 0), 0);
  const totalCompras = ouro.reduce((s, l) => s + l.compras, 0);

  const g = (v: number | null, casas: number) => (v == null ? "—" : `${num(v, casas)} g`);
  // Valor pago só no total e fora do ouro: a nota mista não se divide por quilate.
  const v = (x: number | undefined) => (x ? brl(x) : "—");
  const corpo = ouro.map((l) => [l.rotulo, g(l.gramas_brutas, 1), g(l.gramas_finas, 2), String(l.compras), ""]);
  const LINHA_TOTAL = corpo.length;
  corpo.push(["Total de ouro", g(totalBruto, 1), g(totalPuro, 2), String(totalCompras), v(valores.ouro)]);
  // Uma compra com mais de um quilate conta em cada linha: o total soma as linhas, como na tela.
  const PRIMEIRA_FORA = corpo.length;
  for (const l of naoOuro) corpo.push([`${l.rotulo} (fora do ouro puro)`, g(l.gramas_brutas, 1), "—", String(l.compras), v(valores.porTeor[l.teor_id!])]);
  if (semTeor) corpo.push(["Sem teor (não informado)", g(semTeor.gramas_brutas, 1), "—", String(semTeor.compras), "—"]);

  autoTable(doc, {
    startY: inicio,
    margin: { left: margem, right: margem },
    head: [["Quilate", "Bruto", "Ouro puro", "Compras", "Valor pago"]],
    body: corpo,
    theme: "plain",
    styles: { font: "helvetica", fontSize: 10, cellPadding: { top: 2.2, bottom: 2.2, left: 2, right: 2 }, textColor: 40 },
    headStyles: { fontStyle: "bold", textColor: 255, fillColor: [43, 43, 43] },
    columnStyles: { 1: { halign: "right" }, 2: { halign: "right" }, 3: { halign: "right" }, 4: { halign: "right" } },
    didParseCell: (c) => {
      if (c.section === "head" && c.column.index > 0) c.cell.styles.halign = "right";
      if (c.section !== "body") return;
      if (c.row.index === LINHA_TOTAL) {
        c.cell.styles.fontStyle = "bold";
        c.cell.styles.fillColor = [244, 239, 226];
      } else if (c.row.index >= PRIMEIRA_FORA) {
        c.cell.styles.textColor = 120;
      }
    },
    didDrawCell: (c) => {
      if (c.section === "body" && c.row.index < PRIMEIRA_FORA) {
        doc.setDrawColor(225).setLineWidth(0.2).line(c.cell.x, c.cell.y + c.cell.height, c.cell.x + c.cell.width, c.cell.y + c.cell.height);
      }
    },
  });

  rodape(doc);

  doc.save(`relatorio-quilates-${nomeDeArquivo(empresa)}-${de}_${ate}.pdf`);
}
