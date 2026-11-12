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
  if (n.finalidade === "4") return { pronta: false, rotulo: "Não é compra", detalhe: "Nota de devolução." };
  if (ehOutraOperacao(n, /^[12]9/)) return outraOperacao(n, "compra");
  if (!n.valor || n.valor <= 0) return { pronta: false, rotulo: "Sem valor" };
  if (!n.dataEmissao) return { pronta: false, rotulo: "Sem data de emissão" };
  return { pronta: true, rotulo: "Pronta" };
}

/** A nota não informa a forma de pagamento da compra quase nunca: o padrão é PIX. */
export const formaPadraoCompra = (n: NotaLida): FormaNota => n.formaPagamento ?? "pix";

// --- venda (NF-e de saída) ----------------------------------------------

// peso_g e teor_id podem faltar (9056). `codigo` e `unidades` não vão para o banco:
// servem para buscar o peso no cadastro do produto do Bling (bling.ts, pesoDoProduto).
export type ItemVenda = {
  descricao: string; quantidade: number; valor_unitario: number;
  peso_g: number | null; teor_id: number | null; codigo: string | null; unidades: number;
};

/**
 * Teor pela descrição do item ("Joia de ouro 18k", "OURO 18K", "PRATA"). Os ids da
 * tabela teor são o próprio quilate (10…24; 20/21k = 20), prata 92, platina 95.
 * Sem teor reconhecível: null.
 */
export function teorDaDescricao(descricao: string): number | null {
  const d = descricao.toLowerCase();
  const k = d.match(/\b(10|12|14|16|18|20|21|22|24)\s*(?:k|kt|quilates?)\b/)?.[1];
  if (k) return k === "21" ? 20 : Number(k);
  if (/\bprata\b/.test(d)) return 92;
  if (/\bplatina\b/.test(d)) return 95;
  return null;
}

/** Gramas escritas na descrição: "(7 GR)", "(11.5 GR)", "(0.7321 KG)". */
export function pesoDaDescricao(descricao: string): number | null {
  const m = descricao.match(/\((\d+(?:[.,]\d+)?)\s*(KG|G|GR|GRAMAS?)\)/i);
  if (!m) return null;
  const v = Number(m[1].replace(",", "."));
  if (!(v > 0)) return null;
  return m[2].toUpperCase() === "KG" ? Math.round(v * 1e6) / 1000 : Math.round(v * 1000) / 1000;
}
export type Mapeada = { itens: ItemVenda[]; total: number; aPrazo: boolean; vencimento: string | null; avisos: string[] };
export type CondicaoVenda = { forma: FormaRecebimentoNota; aPrazo: boolean; vencimento: string | null };

// CFOP 5.9xx/6.9xx (saída) e 1.9xx/2.9xx (entrada) são "outras operações": remessa e
// retorno em consignação, conserto, demonstração, industrialização. Não são venda nem
// compra: a venda da consignada vem depois, em nota própria (5.102 "remet. antes em consig.").
const ehOutraOperacao = (n: NotaLida, prefixo: RegExp) => n.cfops.length > 0 && n.cfops.every((c) => prefixo.test(c));
const outraOperacao = (n: NotaLida, tipo: string): Situacao =>
  ({ pronta: false, rotulo: `Não é ${tipo}`, detalhe: `${n.natOp ?? "Outra operação"} (CFOP ${n.cfops.join(", ")}).` });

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
    // Peso: o da unidade do item (GR/KG), senão o escrito na descrição. Sem nenhum,
    // a importação automática ainda tenta o cadastro do produto no Bling.
    const extra = { peso_g: it.pesoG ?? pesoDaDescricao(it.descricao), teor_id: teorDaDescricao(it.descricao), codigo: it.codigo, unidades: it.quantidade };
    itens.push(cabe
      ? { descricao: it.descricao, quantidade: it.quantidade, valor_unitario: it.valorUnitario, ...extra }
      : { descricao: `${it.descricao} (${it.quantidade} ${it.unidade ?? "un"})`, quantidade: 1, valor_unitario: arred2(it.valorTotal), ...extra });
  }
  if (n.acrescimos > 0) {
    itens.push({ descricao: "Frete e acréscimos da NF-e", quantidade: 1, valor_unitario: n.acrescimos, peso_g: null, teor_id: null, codigo: null, unidades: 0 });
  }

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

/**
 * Devolução de compra (9064, 12/11/2026): a entrada que já não pode ser cancelada
 * é desfeita por uma NF de saída de devolução (CFOP 5503/6503, finalidade 4) que
 * aponta a chave da original em NFref. A importação cancela a compra dessa chave.
 */
export const ehDevolucaoDeCompra = (n: NotaLida) =>
  n.tipo === "saida" && (n.finalidade === "4" || (n.cfops.length > 0 && n.cfops.every((c) => /^[56]503$/.test(c))));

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
  if (ehOutraOperacao(n, /^[56]9/)) return outraOperacao(n, "venda");
  if (!m.itens.length) return { pronta: false, rotulo: "Sem itens" };
  if (!n.valor || n.valor <= 0) return { pronta: false, rotulo: "Sem valor" };
  if (!n.dataEmissao) return { pronta: false, rotulo: "Sem data de emissão" };
  if (c.aPrazo && (!c.vencimento || c.vencimento < n.dataEmissao)) return { pronta: false, rotulo: "Vencimento antes da emissão", detalhe: "Ajuste a data em Condição." };
  if (Math.abs(m.total - n.valor) > 0.01) return { pronta: false, rotulo: "Valor não fecha", detalhe: `Itens − desconto + acréscimos dão ${brl(m.total)}; a nota diz ${brl(n.valor)}.` };
  return { pronta: true, rotulo: "Pronta" };
}

/**
 * Completa o peso dos itens que a nota não trouxe com o peso do cadastro (bling.ts,
 * pesosDaNota). O casamento é pelo código do produto, cada peso usado uma vez só,
 * porque o XML e o detalhe do Bling podem não ter os mesmos itens na mesma ordem.
 */
export function completarPesos(itens: ItemVenda[], pesos: { codigo: string | null; pesoG: number | null }[]): ItemVenda[] {
  const livres = pesos.filter((p) => p.codigo && p.pesoG);
  return itens.map((it) => {
    if (it.peso_g || !it.codigo) return it;
    const i = livres.findIndex((p) => p.codigo === it.codigo);
    if (i < 0) return it;
    const [p] = livres.splice(i, 1);
    return { ...it, peso_g: p.pesoG };
  });
}

/** Itens como o banco os recebe: sem o código e as unidades, que só servem à busca do peso. */
export const itensParaBanco = (itens: ItemVenda[]) =>
  itens.map(({ descricao, quantidade, valor_unitario, peso_g, teor_id }) => ({ descricao, quantidade, valor_unitario, peso_g, teor_id }));

/** Os argumentos de fn_importar_venda_nfe (9032, peso e teor desde a 9056), iguais na tela e no automático. */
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
    p_itens: itensParaBanco(m.itens),
  };
}
