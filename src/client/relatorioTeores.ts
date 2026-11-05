// Relatório em PDF das compras por quilate (28/10/2026): o mesmo resumo da tela
// (fn_teores_periodo, só compras confirmadas desde a 9057), sem porcentagens. O
// período sai sempre em datas. jsPDF entra por import() dinâmico, só no clique.

import { format } from "date-fns";
import { marca } from "@/client/marca";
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

type Imagem = { url: string; largura: number; altura: number };

// jsPDF não lê SVG nem WebP: passa pelo canvas e sai PNG. Logo que não carrega
// não impede o relatório.
function carregarImagem(src: string): Promise<Imagem | null> {
  return new Promise((resolve) => {
    const img = new Image();
    img.onload = () => {
      const canvas = document.createElement("canvas");
      canvas.width = img.naturalWidth;
      canvas.height = img.naturalHeight;
      const ctx = canvas.getContext("2d");
      if (!ctx || !canvas.width) return resolve(null);
      ctx.drawImage(img, 0, 0);
      resolve({ url: canvas.toDataURL("image/png"), largura: canvas.width, altura: canvas.height });
    };
    img.onerror = () => resolve(null);
    img.src = src;
  });
}

const arquivo = (texto: string) =>
  texto.normalize("NFD").replace(/[̀-ͯ]/g, "").replace(/[^a-zA-Z0-9]+/g, "-").replace(/^-|-$/g, "").toLowerCase();

export async function baixarRelatorioTeores({ linhas, valores, empresa, logoEmpresa, de, ate }: Opcoes) {
  const [{ jsPDF }, { autoTable }, logoPlataforma, logoCliente] = await Promise.all([
    import("jspdf"),
    import("jspdf-autotable"),
    carregarImagem(marca.logoPlataforma),
    carregarImagem(logoEmpresa),
  ]);

  const doc = new jsPDF({ unit: "mm", format: "a4" });
  const largura = doc.internal.pageSize.getWidth();
  const margem = 16;

  // Cabeçalho: Administra360 à esquerda, a empresa à direita, 12 mm de altura.
  const ALTURA_LOGO = 12;
  const desenhar = (img: Imagem | null, direita: boolean) => {
    if (!img) return;
    const w = Math.min((img.largura / img.altura) * ALTURA_LOGO, 50);
    const h = (img.altura / img.largura) * w;
    doc.addImage(img.url, "PNG", direita ? largura - margem - w : margem, 12 + (ALTURA_LOGO - h) / 2, w, h);
  };
  desenhar(logoPlataforma, false);
  desenhar(logoCliente, true);

  doc.setFont("helvetica", "bold").setFontSize(15).setTextColor(30);
  doc.text("Relatório de compras por quilate", margem, 36);
  doc.setFont("helvetica", "normal").setFontSize(10).setTextColor(90);
  doc.text(empresa, margem, 43);
  doc.text(`Período: ${fmtData(de)} a ${fmtData(ate)}`, margem, 49);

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
    startY: 56,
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

  // Rodapé em todas as páginas.
  const gerado = `Gerado em ${format(new Date(), "dd/MM/yyyy 'às' HH:mm")} · ${marca.plataforma}`;
  const paginas = doc.getNumberOfPages();
  const altura = doc.internal.pageSize.getHeight();
  for (let p = 1; p <= paginas; p++) {
    doc.setPage(p);
    doc.setFont("helvetica", "normal").setFontSize(8).setTextColor(130);
    doc.text(gerado, margem, altura - 10);
    doc.text(`página ${p} de ${paginas}`, largura - margem, altura - 10, { align: "right" });
  }

  doc.save(`relatorio-quilates-${arquivo(empresa)}-${de}_${ate}.pdf`);
}
