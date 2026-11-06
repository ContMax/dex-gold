// Planilha .xlsx nova no layout da Aurora (06/11/2026). As colunas que na planilha
// deles são fórmula (I, J, L, O, P) saem aqui também como fórmula, não como valor.
// exceljs entra por import() dinâmico, só no clique.

import { CABECALHO, CANCELADA, DOCUMENTACAO, INSTRUCOES, type LinhaAurora } from "@/client/aurora/linhas";

const arquivo = (texto: string) =>
  texto.normalize("NFD").replace(/[̀-ͯ]/g, "").replace(/[^a-zA-Z0-9]+/g, "-").replace(/^-|-$/g, "").toLowerCase();

const dataExcel = (iso: string) => {
  const [a, m, d] = iso.split("-").map(Number);
  return new Date(Date.UTC(a, m - 1, d));
};

export async function baixarPlanilhaAurora({ linhas, empresa, hoje }: { linhas: LinhaAurora[]; empresa: string; hoje: string }) {
  const { default: ExcelJS } = await import("exceljs");
  const wb = new ExcelJS.Workbook();
  wb.creator = "Administra360";
  wb.calcProperties.fullCalcOnLoad = true;
  const ws = wb.addWorksheet("OPERAÇÕES - REC JOIAS VAREJO", { views: [{ state: "frozen", ySplit: 2 }] });

  ws.mergeCells(1, 1, 1, 16);
  const inst = ws.getCell(1, 1);
  inst.value = INSTRUCOES;
  inst.alignment = { wrapText: true, vertical: "top" };
  inst.font = { size: 9 };
  ws.getRow(1).height = 72;
  ws.mergeCells(1, 17, 1, 19);
  ws.getCell(1, 17).value = "ANÁLISE DO MATERIAL - Para controle interno da logística após a entrega.";
  ws.getCell(1, 17).alignment = { wrapText: true, vertical: "top" };
  ws.getCell(1, 17).font = { size: 9 };

  const cab = ws.getRow(2);
  CABECALHO.forEach((t, i) => {
    const c = cab.getCell(i + 1);
    c.value = t;
    c.font = { bold: true, color: { argb: "FFFFFFFF" } };
    c.fill = { type: "pattern", pattern: "solid", fgColor: { argb: "FF2B2B2B" } };
    c.alignment = { wrapText: true, vertical: "middle", horizontal: "center" };
  });
  cab.height = 32;

  linhas.forEach((l, i) => {
    const r = i + 3;
    const row = ws.getRow(r);
    row.getCell(1).value = i + 1;
    if (l.data) row.getCell(2).value = dataExcel(l.data);
    row.getCell(3).value = l.nome;
    if (l.cpf) row.getCell(4).value = l.cpf;
    if (l.pesoBruto != null) row.getCell(5).value = Number(l.pesoBruto);
    if (l.pesoFino != null) row.getCell(6).value = Number(l.pesoFino);
    if (l.teor) row.getCell(7).value = l.teor;
    if (l.descricao) row.getCell(8).value = l.descricao;
    row.getCell(9).value = { formula: `IF(E${r}="","",E${r}/1000)` };
    row.getCell(10).value = { formula: `IF(OR(K${r}="",I${r}="",I${r}=0),"",K${r}/I${r})` };
    if (l.valorPago != null) row.getCell(11).value = Number(l.valorPago);
    row.getCell(12).value = { formula: `IF(OR(C${r}="",C${r}="${CANCELADA}"),"","${DOCUMENTACAO}")` };
    if (l.nf) row.getCell(13).value = l.nf;
    if (l.controle) row.getCell(14).value = l.controle;
    row.getCell(15).value = { formula: `IF(D${r}="","",SUMIF(D:D,D${r},K:K))` };
    row.getCell(16).value = { formula: `IF(D${r}="","",COUNTIF(D:D,D${r}))` };
  });

  const formatos: Record<number, string> = {
    2: "dd/mm/yyyy", 5: "0.0", 6: "0.00", 9: "0.0000", 10: '"R$" #,##0.00', 11: '"R$" #,##0.00', 15: '"R$" #,##0.00', 16: "0",
  };
  const larguras = [7, 11, 34, 15, 10, 10, 10, 34, 10, 14, 14, 24, 14, 12, 14, 9, 10, 8, 16];
  larguras.forEach((w, i) => {
    const col = ws.getColumn(i + 1);
    col.width = w;
    if (formatos[i + 1]) col.numFmt = formatos[i + 1];
  });

  const buffer = await wb.xlsx.writeBuffer();
  const url = URL.createObjectURL(new Blob([buffer], { type: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet" }));
  const a = document.createElement("a");
  a.href = url;
  a.download = `aurora-${arquivo(empresa)}-${hoje}.xlsx`;
  a.click();
  URL.revokeObjectURL(url);
}
