// Relatório em PDF da lista de compras (06/11/2026): todas as da tela ou só as
// marcadas. Uma linha por compra — data, cliente, CPF, forma, peso, teor, valor e
// NF — com o total no fim. Canceladas aparecem, riscadas de cinza, e não somam.

import type { Views } from "@/integrations/supabase/client";
import { cabecalho, MARGEM, nomeDeArquivo, rodape } from "@/client/pdf";
import { teoresDaComposicao } from "@/client/aurora/linhas";
import { brl, data as fmtData, documento, num } from "@/lib/format";

type Compra = Views<"vw_compra">;

export async function baixarRelatorioCompras({ compras, empresa, logoEmpresa, descricao, hoje }: {
  compras: Compra[];
  empresa: string;
  logoEmpresa: string;
  /** "Período: 01/10/2026 a 31/10/2026 · 12 selecionadas", por exemplo. */
  descricao: string;
  hoje: string;
}) {
  const [{ jsPDF }, { autoTable }] = await Promise.all([import("jspdf"), import("jspdf-autotable")]);
  const doc = new jsPDF({ unit: "mm", format: "a4", orientation: "landscape" });
  const inicio = await cabecalho(doc, { logoEmpresa, titulo: "Relatório de compras por cliente", linhas: [empresa, descricao] });

  const ordenadas = [...compras].sort((a, b) => (a.data ?? "").localeCompare(b.data ?? ""));
  const validas = ordenadas.filter((c) => c.situacao !== "cancelada");
  const corpo = ordenadas.map((c) => [
    fmtData(c.data),
    (c.pessoa_nome ?? "").trim() + (c.situacao === "cancelada" ? " (cancelada)" : ""),
    documento(c.cpf),
    c.forma_pagamento?.replace("_", " + ").toUpperCase() ?? "",
    c.peso_ouro_g != null ? `${num(c.peso_ouro_g, 1)} g` : "—",
    (teoresDaComposicao(c.composicao) || "—") + ((c.peso_outros_g ?? 0) > 0 ? ` (${num(c.peso_outros_g!, 1)} g fora do ouro)` : ""),
    brl(c.valor_pago),
    c.nf_entrada ?? "—",
  ]);
  // Peso = só o ouro; prata e outros metais à parte (16/11/2026).
  const peso = validas.reduce((s, c) => s + (c.peso_ouro_g ?? 0), 0);
  const fora = validas.reduce((s, c) => s + (c.peso_outros_g ?? 0), 0);
  const valor = validas.reduce((s, c) => s + (c.valor_pago ?? 0), 0);
  corpo.push([`${validas.length} ${validas.length === 1 ? "compra" : "compras"}`, "Total", "", "", `${num(peso, 1)} g`, fora > 0 ? `+ ${num(fora, 1)} g prata/outros` : "", brl(valor), ""]);
  const LINHA_TOTAL = corpo.length - 1;

  autoTable(doc, {
    startY: inicio,
    margin: { left: MARGEM, right: MARGEM, bottom: 18 },
    head: [["Data", "Cliente", "CPF", "Forma", "Peso ouro", "Teor", "Valor pago", "NF"]],
    body: corpo,
    theme: "plain",
    styles: { font: "helvetica", fontSize: 9, cellPadding: { top: 1.8, bottom: 1.8, left: 2, right: 2 }, textColor: 40 },
    headStyles: { fontStyle: "bold", textColor: 255, fillColor: [43, 43, 43] },
    columnStyles: { 4: { halign: "right" }, 6: { halign: "right" } },
    didParseCell: (c) => {
      if (c.section === "head" && (c.column.index === 4 || c.column.index === 6)) c.cell.styles.halign = "right";
      if (c.section !== "body") return;
      if (c.row.index === LINHA_TOTAL) {
        c.cell.styles.fontStyle = "bold";
        c.cell.styles.fillColor = [244, 239, 226];
      } else if (ordenadas[c.row.index]?.situacao === "cancelada") {
        c.cell.styles.textColor = 150;
      }
    },
    didDrawCell: (c) => {
      if (c.section === "body" && c.row.index < LINHA_TOTAL) {
        doc.setDrawColor(225).setLineWidth(0.2).line(c.cell.x, c.cell.y + c.cell.height, c.cell.x + c.cell.width, c.cell.y + c.cell.height);
      }
    },
  });

  rodape(doc);
  doc.save(`relatorio-compras-${nomeDeArquivo(empresa)}-${hoje}.pdf`);
}
