// O que faz de uma NF-e lida uma compra ou uma venda desta empresa: se ela está
// pronta para entrar e com que condição. Puro, como o xml.ts ao lado: as telas de
// importação (src/pages/CompraImportar.tsx, VendaImportar.tsx) e as Edge Functions
// que importam sozinhas (bling-webhook, bling-sincronizar) usam as mesmas regras.

import type { FormaNota, FormaRecebimentoNota, NotaLida } from "./xml.ts";
import { formaRecebimentoDoTPag } from "./xml.ts";

export type Situacao = { pronta: boolean; rotulo: string; detalhe?: string };

// Refinarias que compram da empresa, pelo CNPJ. A nota de saída para elas não traz
// parcela nem meio de pagamento útil, e a refinaria paga por TED 30 dias depois
// (SCHEMA.md): é o padrão da importação da venda.
//
// O CNPJ da contraparte ainda é placeholder no banco (CLAUDE.md, Pendências).
// Quando entrar, esta lista pode sair de lá.
export const REFINARIAS: Record<string, string> = {
  "52285473000186": "Aurora Minerals",
};

export const ehRefinaria = (documento: string | null | undefined) => !!documento && documento in REFINARIAS;

export const PRAZO_REFINARIA_DIAS = 30;

/** aaaa-mm-dd + n dias, sem fuso: a data da nota é civil. */
export function somarDias(data: string, dias: number): string {
  const d = new Date(`${data}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() + dias);
  return d.toISOString().slice(0, 10);
}

const cnpjFmt = (v: string | null) =>
  v && v.length === 14 ? v.replace(/^(\d{2})(\d{3})(\d{3})(\d{4})(\d{2})$/, "$1.$2.$3/$4-$5") : v ?? "—";

export type EntidadeNota = { id: string; nome: string; documento: string | null };

/** Nota que é de outra empresa do grupo, ou de ninguém do grupo. */
function outraEmpresa(n: NotaLida, entidade: EntidadeNota | undefined, entidades: EntidadeNota[]): Situacao | null {
  if (n.emitCnpj === entidade?.documento) return null;
  const outra = entidades.find((e) => e.documento === n.emitCnpj);
  return {
    pronta: false,
    rotulo: "Outra empresa",
    detalhe: outra ? `Emitida por ${outra.nome}: troque a empresa no seletor.` : `Emitente ${cnpjFmt(n.emitCnpj)} não é esta empresa.`,
  };
}

// --- compra (NF-e de entrada) ------------------------------------------

/** A nota em si serve de compra para esta empresa? (Repetição e "já importada" são da tela/do banco.) */
export function situacaoCompra(n: NotaLida, entidade: EntidadeNota | undefined, entidades: EntidadeNota[]): Situacao {
  if (!n.chave) return { pronta: false, rotulo: "Sem chave de acesso" };
  if (n.tipo !== "entrada") return { pronta: false, rotulo: "Não é nota de entrada", detalhe: n.tipo === "saida" ? "É uma nota de saída." : "Tipo não identificado." };
  const outra = outraEmpresa(n, entidade, entidades);
  if (outra) return outra;
  if (!n.destDocumento || ![11, 14].includes(n.destDocumento.length)) return { pronta: false, rotulo: "Destinatário sem CPF ou CNPJ" };
  if (!n.destNome) return { pronta: false, rotulo: "Sem nome do cliente" };
  if (!n.valor || n.valor <= 0) return { pronta: false, rotulo: "Sem valor" };
  if (!n.dataEmissao) return { pronta: false, rotulo: "Sem data de emissão" };
  return { pronta: true, rotulo: "Pronta" };
}

/** A nota não informa a forma de pagamento da compra quase nunca: o padrão é PIX. */
export const formaPadraoCompra = (n: NotaLida): FormaNota => n.formaPagamento ?? "pix";

// --- venda (NF-e de saída) ----------------------------------------------

export type ItemVenda = { descricao: string; quantidade: number; valor_unitario: number };
export type Mapeada = { itens: ItemVenda[]; total: number; aPrazo: boolean; vencimento: string | null; avisos: string[] };
export type CondicaoVenda = { forma: FormaRecebimentoNota; aPrazo: boolean; vencimento: string | null };

const FINALIDADE: Record<string, string> = { "2": "complementar", "3": "de ajuste", "4": "de devolução", "5": "de crédito", "6": "de débito" };
const arred2 = (n: number) => Math.round(n * 100) / 100;
const casas = (n: number, max: number) => Math.abs(Math.round(n * 10 ** max) - n * 10 ** max) < 1e-6;
const brl = (v: number) => v.toLocaleString("pt-BR", { style: "currency", currency: "BRL" });

/** Itens e condição da venda a partir da nota. O total tem de fechar com o vNF. */
export function mapearVenda(n: NotaLida): Mapeada {
  const avisos: string[] = [];
  const itens: ItemVenda[] = [];
  for (const it of n.itens) {
    if (it.valorTotal <= 0) {
      avisos.push(`Item sem valor ignorado: ${it.descricao}.`);
      continue;
    }
    // A venda guarda quantidade com 3 casas e preço com 2. Quando a nota não cabe
    // nisso sem mudar o total do item, entra como 1 × total, com a quantidade na descrição.
    const cabe = it.quantidade > 0 && it.valorUnitario > 0 && casas(it.quantidade, 3) && casas(it.valorUnitario, 2)
      && arred2(it.quantidade * it.valorUnitario) === arred2(it.valorTotal);
    itens.push(cabe
      ? { descricao: it.descricao, quantidade: it.quantidade, valor_unitario: it.valorUnitario }
      : { descricao: `${it.descricao} (${it.quantidade} ${it.unidade ?? "un"})`, quantidade: 1, valor_unitario: arred2(it.valorTotal) });
  }
  if (n.acrescimos > 0) itens.push({ descricao: "Frete e acréscimos da NF-e", quantidade: 1, valor_unitario: n.acrescimos });

  const total = arred2(itens.reduce((s, i) => s + arred2(i.quantidade * i.valor_unitario), 0) - n.desconto);
  const futuras = n.parcelas.filter((p) => n.dataEmissao && p.vencimento > n.dataEmissao).map((p) => p.vencimento).sort();
  if (futuras.length > 1) avisos.push(`${futuras.length} parcelas na nota: a venda guarda um vencimento, o da primeira.`);
  return { itens, total, aPrazo: futuras.length > 0, vencimento: futuras[0] ?? null, avisos };
}

/** Forma, prazo e vencimento sugeridos. Refinaria: a nota não diz como nem quando ela paga; o padrão é TED em 30 dias. */
export function condicaoPadraoVenda(n: NotaLida, m: Mapeada = mapearVenda(n)): CondicaoVenda {
  let forma = formaRecebimentoDoTPag(n.tPags);
  let { aPrazo, vencimento } = m;
  if (ehRefinaria(n.destDocumento) && !aPrazo && n.dataEmissao) {
    aPrazo = true;
    vencimento = somarDias(n.dataEmissao, PRAZO_REFINARIA_DIAS);
    if (forma === "outro") forma = "ted";
  }
  return { forma, aPrazo, vencimento };
}

/** A nota em si serve de venda para esta empresa, com esta condição? */
export function situacaoVenda(n: NotaLida, m: Mapeada, c: Pick<CondicaoVenda, "aPrazo" | "vencimento">, entidade: EntidadeNota | undefined, entidades: EntidadeNota[]): Situacao {
  if (!n.chave) return { pronta: false, rotulo: "Sem chave de acesso" };
  if (n.tipo !== "saida") return { pronta: false, rotulo: "Não é nota de saída", detalhe: n.tipo === "entrada" ? "Nota de entrada: importe em Compras." : "Tipo não identificado." };
  const outra = outraEmpresa(n, entidade, entidades);
  if (outra) return outra;
  // Complementar de valor (o acerto da refinaria depois do teor) é receita; a só de imposto não.
  if (n.finalidade === "2" && !n.itens.some((i) => i.valorTotal > 0)) {
    return { pronta: false, rotulo: "Não é venda", detalhe: "Nota complementar só de imposto: sem valor de produto." };
  }
  if (n.finalidade && n.finalidade !== "1" && n.finalidade !== "2") return { pronta: false, rotulo: "Não é venda", detalhe: `Nota ${FINALIDADE[n.finalidade] ?? `de finalidade ${n.finalidade}`}.` };
  if (!m.itens.length) return { pronta: false, rotulo: "Sem itens" };
  if (!n.valor || n.valor <= 0) return { pronta: false, rotulo: "Sem valor" };
  if (!n.dataEmissao) return { pronta: false, rotulo: "Sem data de emissão" };
  if (c.aPrazo && (!c.vencimento || c.vencimento < n.dataEmissao)) return { pronta: false, rotulo: "Vencimento antes da emissão", detalhe: "Ajuste a data em Condição." };
  if (Math.abs(m.total - n.valor) > 0.01) return { pronta: false, rotulo: "Valor não fecha", detalhe: `Itens − desconto + acréscimos dão ${brl(m.total)}; a nota diz ${brl(n.valor)}.` };
  return { pronta: true, rotulo: "Pronta" };
}

/** Os argumentos de fn_importar_venda_nfe (9032), iguais na tela e no automático. */
export function argumentosVenda(entidadeId: string, n: NotaLida, m: Mapeada, c: CondicaoVenda) {
  const e = n.endereco;
  return {
    p_entidade: entidadeId,
    p_cliente: n.destDocumento
      ? { documento: n.destDocumento, nome: n.destNome, cep: e.cep, logradouro: e.logradouro, numero: e.numero, complemento: e.complemento, bairro: e.bairro, cidade: e.cidade, uf: e.uf }
      : null,
    p_venda: {
      data: n.dataEmissao, forma_recebimento: c.forma, a_prazo: c.aPrazo, vencimento: c.aPrazo ? c.vencimento : null,
      desconto: n.desconto, nf_saida: n.numero, nf_saida_chave: n.chave,
      observacao: `Importada da NF-e ${n.finalidade === "2" ? "complementar " : ""}nº ${n.numero}`,
    },
    p_itens: m.itens,
  };
}
