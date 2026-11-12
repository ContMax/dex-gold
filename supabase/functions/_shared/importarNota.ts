// Uma NF-e do Bling → compra ou venda, sem ninguém clicar (9042). O webhook e a
// varredura chamam processarNota; as regras de "a nota está pronta?" são as da
// tela (_shared/nfe/regras.ts), e a gravação é a das funções do banco:
// fn_importar_compra_nfe (9042) e fn_importar_venda_nfe (9032).
//
// Cada passo deixa rastro em integracao.bling_nota. Nota que falha volta para a
// fila e a varredura seguinte tenta de novo, até 5 vezes.

import type { SupabaseClient } from "npm:@supabase/supabase-js@2.114.0";
import { AUTORIZADA, CANCELADA, notaPorId, pesosDaNota, xmlDaChave, type NotaBling } from "./bling.ts";
import { lerXmlNfe } from "./nfe/xml.ts";
import {
  argumentosVenda, completarPesos, condicaoPadraoVenda, ehDevolucaoDeCompra, formaPadraoCompra, itensParaBanco, mapearVenda, situacaoCompra, situacaoVenda,
  type EntidadeNota, type ItemVenda, type Situacao,
} from "./nfe/regras.ts";

export type Contexto = { db: SupabaseClient; token: string; entidade: EntidadeNota; entidades: EntidadeNota[] };
export type Origem = "webhook" | "varredura";
export type Estado = "importada" | "rascunho" | "ignorada" | "pendente" | "erro" | "cancelada" | "excluida" | "repetida";

type Resultado = {
  estado: Exclude<Estado, "repetida" | "cancelada" | "excluida">;
  mensagem?: string | null;
  tipo?: number;
  numero?: string | null;
  chave?: string | null;
  compraId?: string | null;
  vendaId?: string | null;
};

export async function entidadesDoGrupo(db: SupabaseClient): Promise<EntidadeNota[]> {
  const { data, error } = await db.from("entidade").select("id, nome, documento");
  if (error) throw new Error(error.message);
  return data as EntidadeNota[];
}

const motivo = (s: Situacao) => (s.detalhe ? `${s.rotulo}: ${s.detalhe}` : s.rotulo);

async function jaImportada(db: SupabaseClient, chave: string) {
  const [c, v] = await Promise.all([
    db.from("compra").select("id").eq("nf_entrada_chave", chave).neq("situacao", "cancelada").maybeSingle(),
    db.from("venda_balcao").select("id").eq("nf_saida_chave", chave).neq("situacao", "cancelada").maybeSingle(),
  ]);
  if (c.error) throw new Error(c.error.message);
  if (v.error) throw new Error(v.error.message);
  return { compraId: (c.data?.id as string | undefined) ?? null, vendaId: (v.data?.id as string | undefined) ?? null };
}

// Duas chamadas com a mesma nota (webhook e varredura juntos): o índice único da
// chave recusa a segunda. Para o automático, isso é sucesso.
const duplicada = (e: { code?: string; message?: string } | null) =>
  e?.code === "23505" && /nf_(entrada|saida)_chave|_nf_chave/.test(e.message ?? "");

/**
 * Item de venda sem peso na nota (o "1 UN" da L'FEMME): tenta o peso que o Bling
 * copiou do cadastro do produto. Falhar aqui não impede a venda de entrar sem peso.
 */
async function comPesoDoCadastro(ctx: Contexto, blingId: number, itens: ItemVenda[]): Promise<ItemVenda[]> {
  if (!itens.some((i) => !i.peso_g && i.codigo)) return itens;
  try {
    return completarPesos(itens, await pesosDaNota(ctx.token, blingId));
  } catch (e) {
    console.error(`peso da nota ${blingId}: ${(e as Error).message}`);
    return itens;
  }
}

/**
 * Venda já importada sem peso nem teor (as de antes da 9056): lê de novo a nota e
 * grava o que achar. Marca a venda como lida mesmo sem achar nada, para não repetir.
 */
export async function completarVenda(ctx: Contexto, venda: { id: string; chave: string; blingId: number | null }) {
  const nota = lerXmlNfe(await xmlDaChave(ctx.token, venda.chave));
  let itens = mapearVenda(nota).itens;
  if (venda.blingId) itens = await comPesoDoCadastro(ctx, venda.blingId, itens);
  const { error } = await ctx.db.rpc("fn_bling_completar_venda", { p_venda: venda.id, p_itens: itensParaBanco(itens) });
  if (error) throw new Error(error.message);
}

async function importar(ctx: Contexto, resumo: NotaBling): Promise<Resultado> {
  const base = { tipo: resumo.tipo, numero: resumo.numero };
  if (!AUTORIZADA.has(resumo.situacao)) {
    // Ainda não autorizada (ou denegada): espera o próximo evento ou a varredura.
    return { ...base, estado: "pendente", mensagem: `Situação ${resumo.situacao} no Bling: entra quando a nota for autorizada.` };
  }
  const chave = resumo.chaveAcesso;
  if (!chave) return { ...base, estado: "ignorada", mensagem: "Nota sem chave de acesso no Bling." };

  const ja = await jaImportada(ctx.db, chave);
  if (ja.compraId || ja.vendaId) return { ...base, chave, estado: "importada", mensagem: "Já estava importada.", ...ja };

  const nota = lerXmlNfe(await xmlDaChave(ctx.token, chave));
  const lida = { ...base, chave, numero: nota.numero ?? resumo.numero };

  if (nota.tipo === "entrada") {
    const s = situacaoCompra(nota, ctx.entidade, ctx.entidades);
    if (!s.pronta) return { ...lida, estado: "ignorada", mensagem: motivo(s) };
    const e = nota.endereco;
    const { data, error } = await ctx.db.rpc("fn_importar_compra_nfe", {
      p_entidade: ctx.entidade.id,
      p_vendedor: { documento: nota.destDocumento, nome: nota.destNome, cep: e.cep, logradouro: e.logradouro, numero: e.numero, complemento: e.complemento, bairro: e.bairro, cidade: e.cidade, uf: e.uf },
      p_compra: {
        data: nota.dataEmissao, valor_pago: nota.valor, forma_pagamento: formaPadraoCompra(nota),
        nf_entrada: nota.numero, nf_entrada_chave: nota.chave, peso_bruto_g: nota.pesoG, descricao_joias: nota.descricao,
      },
    }).maybeSingle();
    if (duplicada(error)) return { ...lida, estado: "importada", mensagem: "Já estava importada." };
    if (error) throw new Error(error.message);
    const r = data as { compra_id: string; situacao: string; mensagem: string | null };
    return { ...lida, estado: r.situacao === "confirmada" ? "importada" : "rascunho", mensagem: r.mensagem, compraId: r.compra_id };
  }

  if (nota.tipo === "saida" && ehDevolucaoDeCompra(nota)) {
    // Devolução de compra (9064): cancela a compra da nota devolvida, não vira venda.
    if (!nota.referencias.length) return { ...lida, estado: "ignorada", mensagem: "Devolução de compra sem a chave da nota devolvida (NFref)." };
    const { data, error } = await ctx.db.rpc("fn_bling_devolver_compra", {
      p_entidade: ctx.entidade.id,
      p_numero: nota.numero ?? resumo.numero,
      p_valor: nota.valor,
      p_chaves: nota.referencias,
    });
    if (error) throw new Error(error.message);
    const r = data as { estado: "importada" | "ignorada" | "erro"; mensagem: string; compra_id: string | null };
    return { ...lida, estado: r.estado, mensagem: r.mensagem, compraId: r.compra_id };
  }

  if (nota.tipo === "saida") {
    const m = mapearVenda(nota);
    m.itens = await comPesoDoCadastro(ctx, resumo.id, m.itens);
    const c = condicaoPadraoVenda(nota, m);
    const s = situacaoVenda(nota, m, c, ctx.entidade, ctx.entidades);
    if (!s.pronta) return { ...lida, estado: "ignorada", mensagem: motivo(s) };
    const { data, error } = await ctx.db.rpc("fn_importar_venda_nfe", argumentosVenda(ctx.entidade.id, nota, m, c));
    if (duplicada(error)) return { ...lida, estado: "importada", mensagem: "Já estava importada." };
    if (error) throw new Error(error.message);
    return { ...lida, estado: "importada", vendaId: data as string };
  }

  return { ...lida, estado: "ignorada", mensagem: "Tipo da nota (entrada/saída) não identificado no XML." };
}

/**
 * Nota cancelada no Bling: cancela a compra ou a venda dela aqui (9055). O banco
 * registra o resultado; se recusar (baixa à mão, conciliação, leva), fica erro e
 * a varredura tenta de novo.
 */
export async function cancelarNota(ctx: Contexto, nota: NotaBling, origem: Origem): Promise<Estado> {
  const { data, error } = await ctx.db.rpc("fn_bling_cancelar_nota", {
    p_entidade: ctx.entidade.id,
    p_bling_id: nota.id,
    p_origem: origem,
    p_tipo: nota.tipo,
    p_numero: nota.numero,
    p_chave: nota.chaveAcesso,
  });
  if (error) throw new Error(error.message);
  return data as Estado;
}

/**
 * Processa uma nota do Bling para a empresa do contexto. `resumo` é o que a
 * listagem já trouxe (varredura); sem ele, a nota é buscada pelo id (webhook).
 */
export async function processarNota(ctx: Contexto, blingId: number, origem: Origem, resumo?: NotaBling): Promise<Estado> {
  // A situação vem antes do registro: cancelamento de nota já importada não é evento repetido.
  let nota = resumo;
  if (!nota) {
    try {
      nota = await notaPorId(ctx.token, blingId);
    } catch (e) {
      // Sem a nota não há o que decidir. 404 = a nota foi excluída no Bling (9063):
      // registra como excluída, e ela sai da fila de refazer. Outro erro, o de sempre.
      const { data: aberta } = await ctx.db.rpc("fn_bling_nota_receber", { p_entidade: ctx.entidade.id, p_bling_id: blingId, p_origem: origem });
      if (!aberta) return "repetida";
      const excluida = /^Bling 404 em \/nfe\/\d+:/.test((e as Error).message);
      await ctx.db.rpc("fn_bling_nota_resultado", {
        p_entidade: ctx.entidade.id,
        p_bling_id: blingId,
        p_estado: excluida ? "excluida" : "erro",
        p_mensagem: excluida ? "Nota excluída no Bling (não existe mais lá)." : (e as Error).message,
      });
      return excluida ? "excluida" : "erro";
    }
  }
  if (nota.situacao === CANCELADA) return await cancelarNota(ctx, nota, origem);

  const { data: aberta, error } = await ctx.db.rpc("fn_bling_nota_receber", { p_entidade: ctx.entidade.id, p_bling_id: blingId, p_origem: origem });
  if (error) throw new Error(error.message);
  if (!aberta) return "repetida";

  let r: Resultado;
  try {
    r = await importar(ctx, nota);
  } catch (e) {
    r = { estado: "erro", mensagem: (e as Error).message };
  }

  const { error: eg } = await ctx.db.rpc("fn_bling_nota_resultado", {
    p_entidade: ctx.entidade.id,
    p_bling_id: blingId,
    p_estado: r.estado,
    p_mensagem: r.mensagem ?? null,
    p_tipo: r.tipo ?? null,
    p_numero: r.numero ?? null,
    p_chave: r.chave ?? null,
    p_compra: r.compraId ?? null,
    p_venda: r.vendaId ?? null,
  });
  if (eg) console.error(`bling_nota ${blingId}: ${eg.message}`);
  return r.estado;
}
