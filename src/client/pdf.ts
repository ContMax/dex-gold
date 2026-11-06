// Peças comuns dos relatórios em PDF (jsPDF): logos no cabeçalho, título e rodapé.
// Só é importado de dentro dos módulos de relatório, que já vêm por import().

import { format } from "date-fns";
import type { jsPDF } from "jspdf";
import { marca } from "@/client/marca";

type Imagem = { url: string; largura: number; altura: number };

// jsPDF não lê SVG nem WebP: passa pelo canvas e sai PNG. Logo que não carrega
// não impede o relatório.
export function carregarImagem(src: string): Promise<Imagem | null> {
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

export const nomeDeArquivo = (texto: string) =>
  texto.normalize("NFD").replace(/[̀-ͯ]/g, "").replace(/[^a-zA-Z0-9]+/g, "-").replace(/^-|-$/g, "").toLowerCase();

export const MARGEM = 16;

/** Administra360 à esquerda, a empresa à direita, título e linhas abaixo. Devolve o Y livre. */
export async function cabecalho(doc: jsPDF, { logoEmpresa, titulo, linhas }: { logoEmpresa: string; titulo: string; linhas: string[] }) {
  const [logoPlataforma, logoCliente] = await Promise.all([carregarImagem(marca.logoPlataforma), carregarImagem(logoEmpresa)]);
  const largura = doc.internal.pageSize.getWidth();
  const ALTURA_LOGO = 12;
  const desenhar = (img: Imagem | null, direita: boolean) => {
    if (!img) return;
    const w = Math.min((img.largura / img.altura) * ALTURA_LOGO, 50);
    const h = (img.altura / img.largura) * w;
    doc.addImage(img.url, "PNG", direita ? largura - MARGEM - w : MARGEM, 12 + (ALTURA_LOGO - h) / 2, w, h);
  };
  desenhar(logoPlataforma, false);
  desenhar(logoCliente, true);

  doc.setFont("helvetica", "bold").setFontSize(15).setTextColor(30);
  doc.text(titulo, MARGEM, 36);
  doc.setFont("helvetica", "normal").setFontSize(10).setTextColor(90);
  linhas.forEach((l, i) => doc.text(l, MARGEM, 43 + i * 6));
  return 43 + linhas.length * 6 + 1;
}

/** "Gerado em …" e "página x de y" em todas as páginas. */
export function rodape(doc: jsPDF) {
  const gerado = `Gerado em ${format(new Date(), "dd/MM/yyyy 'às' HH:mm")} · ${marca.plataforma}`;
  const paginas = doc.getNumberOfPages();
  const largura = doc.internal.pageSize.getWidth();
  const altura = doc.internal.pageSize.getHeight();
  for (let p = 1; p <= paginas; p++) {
    doc.setPage(p);
    doc.setFont("helvetica", "normal").setFontSize(8).setTextColor(130);
    doc.text(gerado, MARGEM, altura - 10);
    doc.text(`página ${p} de ${paginas}`, largura - MARGEM, altura - 10, { align: "right" });
  }
}
