// bling-sincronizar — varredura das NF-e de cada empresa conectada ao Bling (9042).
//
// Roda de hora em hora pelo pg_cron (fn_bling_disparar_varredura) e pega o que o
// webhook tiver perdido: lista entrada e saída desde 3 dias antes da última
// varredura, importa as autorizadas que ainda não entraram, cancela aqui as que
// foram canceladas no Bling (9055) e tenta de novo as que ficaram pendentes ou
// com erro. Também completa peso e teor das vendas importadas antes da 9056.
// De quebra, mantém o refresh token do Bling vivo (ele vence em 30 dias sem uso).
//
// Sem JWT: só aceita quem traz o cabeçalho x-cron-secret igual ao secret
// BLING_CRON_SECRET. O corpo pode trazer { entidade_id, de, ate, modo } para rodar
// à mão uma empresa num período (aaaa-mm-dd):
//   modo "simular"   — levantamento: compara o Bling com o portal e não grava nada.
//   modo "historico" — carga do passado: só importa/cancela as notas do período;
//                      não mexe na fila de refazer, nas vendas a completar nem no
//                      ponto de partida da varredura de hora em hora.

import type { SupabaseClient } from "npm:@supabase/supabase-js@2.114.0";
import { AUTORIZADA, CANCELADA, hojeBrasil, iguaisSemPressa, json, listarNotas, NaoConectado, supabaseAdmin, tokenValido, xmlDaChave, type NotaBling } from "../_shared/bling.ts";
import { cancelarNota, completarVenda, entidadesDoGrupo, processarNota, type Estado } from "../_shared/importarNota.ts";
import { lerXmlNfe } from "../_shared/nfe/xml.ts";
import { condicaoPadraoVenda, formaPadraoCompra, mapearVenda, situacaoCompra, situacaoVenda, type EntidadeNota } from "../_shared/nfe/regras.ts";

const VOLTA_DIAS = 3;
// Teto por execução: o resto fica para a hora seguinte, longe do limite de tempo da função.
const MAX_NOTAS = 60;
const COMPLETAR_POR_VEZ = 20;
const DATA = /^\d{4}-\d{2}-\d{2}$/;
const LOTE = 200;
const EXEMPLOS = 40;
// Erro volta pela fila de refazer (até 5 tentativas), não pela listagem.
const RESOLVIDA = new Set(["importada", "rascunho", "ignorada", "erro"]);

type Modo = "simular" | "historico";

const diasAntes = (data: string, dias: number) => {
  const d = new Date(`${data}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() - dias);
  return d.toISOString().slice(0, 10);
};

const emLotes = <T>(xs: T[]) => Array.from({ length: Math.ceil(xs.length / LOTE) }, (_, i) => xs.slice(i * LOTE, (i + 1) * LOTE));

async function estadosNoRegistro(db: SupabaseClient, entidade: string, ids: number[]) {
  const mapa = new Map<number, string>();
  for (const lote of emLotes(ids)) {
    const { data, error } = await db.rpc("fn_bling_notas_estado", { p_entidade: entidade, p_ids: lote });
    if (error) throw new Error(error.message);
    for (const e of data as { bling_id: number; estado: string }[]) mapa.set(Number(e.bling_id), e.estado);
  }
  return mapa;
}

type NoPortal = { id: string; situacao: string; chave: string; numero: string | null; data: string; entidade_id: string };

/** Compras e vendas do portal com estas chaves (qualquer empresa, qualquer situação). */
async function porChave(db: SupabaseClient, chaves: string[]) {
  const compras: NoPortal[] = [];
  const vendas: NoPortal[] = [];
  for (const lote of emLotes(chaves)) {
    const [c, v] = await Promise.all([
      db.from("compra").select("id, situacao, chave:nf_entrada_chave, numero:nf_entrada, data, entidade_id").in("nf_entrada_chave", lote),
      db.from("venda_balcao").select("id, situacao, chave:nf_saida_chave, numero:nf_saida, data, entidade_id").in("nf_saida_chave", lote),
    ]);
    if (c.error) throw new Error(c.error.message);
    if (v.error) throw new Error(v.error.message);
    compras.push(...(c.data as NoPortal[]));
    vendas.push(...(v.data as NoPortal[]));
  }
  return { compras, vendas };
}

/** Compras e vendas do portal da empresa no período, paginando além das 1000 linhas. */
async function doPeriodo(db: SupabaseClient, tabela: "compra" | "venda_balcao", entidade: string, de: string, ate: string) {
  const cols = tabela === "compra"
    ? "id, situacao, chave:nf_entrada_chave, numero:nf_entrada, data, entidade_id"
    : "id, situacao, chave:nf_saida_chave, numero:nf_saida, data, entidade_id";
  const linhas: NoPortal[] = [];
  for (let i = 0; ; i += 1000) {
    const { data, error } = await db.from(tabela).select(cols).eq("entidade_id", entidade).gte("data", de).lte("data", ate).order("id").range(i, i + 999);
    if (error) throw new Error(error.message);
    linhas.push(...(data as unknown as NoPortal[]));
    if ((data ?? []).length < 1000) return linhas;
  }
}

const PREVER_MAX = 80;

/**
 * Previsão do que a carga faria com cada nota que falta: lê o XML e passa pelas
 * mesmas regras da importação (situacaoCompra / situacaoVenda). Não grava nada.
 */
async function prever(token: string, entidade: EntidadeNota, entidades: EntidadeNota[], notas: NotaBling[]) {
  const saida = [];
  for (const n of notas.slice(0, PREVER_MAX)) {
    const base = { numero: n.numero, emissao: n.dataEmissao, contato: n.contato?.nome ?? null, tipo: n.tipo };
    try {
      const nota = lerXmlNfe(await xmlDaChave(token, n.chaveAcesso!));
      const extra = { valor: nota.valor, finalidade: nota.finalidade, natOp: nota.natOp, cfops: nota.cfops, referencias: nota.referencias };
      if (nota.tipo === "entrada") {
        const s = situacaoCompra(nota, entidade, entidades);
        saida.push({ ...base, ...extra, vira: s.pronta ? "compra" : "ignorada", motivo: s.pronta ? null : `${s.rotulo}${s.detalhe ? `: ${s.detalhe}` : ""}`, forma: formaPadraoCompra(nota), peso_g: nota.pesoG });
      } else if (nota.tipo === "saida") {
        const m = mapearVenda(nota);
        const c = condicaoPadraoVenda(nota, m);
        const s = situacaoVenda(nota, m, c, entidade, entidades);
        saida.push({ ...base, ...extra, vira: s.pronta ? "venda" : "ignorada", motivo: s.pronta ? null : `${s.rotulo}${s.detalhe ? `: ${s.detalhe}` : ""}`, forma: c.forma, a_prazo: c.aPrazo, vencimento: c.vencimento });
      } else {
        saida.push({ ...base, ...extra, vira: "ignorada", motivo: "Tipo não identificado" });
      }
    } catch (e) {
      saida.push({ ...base, vira: "erro", motivo: (e as Error).message });
    }
  }
  return { total: notas.length, previstas: saida.length, notas: saida };
}

/** Devoluções da previsão, cada uma com a nota que devolve e como ela está no portal. */
async function comDevolucoes(db: SupabaseClient, previsao: Awaited<ReturnType<typeof prever>>) {
  const devs = previsao.notas.filter((n) => "finalidade" in n && n.finalidade === "4") as { numero: string; emissao: string; contato: string | null; valor: number | null; referencias?: string[] }[];
  const refs = [...new Set(devs.flatMap((d) => d.referencias ?? []))];
  const { compras, vendas } = await porChave(db, refs);
  const noPortal = new Map<string, NoPortal & { tabela: string }>();
  for (const c of compras) noPortal.set(c.chave, { ...c, tabela: "compra" });
  for (const v of vendas) noPortal.set(v.chave, { ...v, tabela: "venda" });
  return {
    previsao,
    devolucoes: devs.map((d) => ({
      numero: d.numero, emissao: d.emissao, contato: d.contato, valor: d.valor,
      devolve: (d.referencias ?? []).map((ch) => {
        const p = noPortal.get(ch);
        return { chave: ch, no_portal: p ? { tabela: p.tabela, numero: p.numero, data: p.data, situacao: p.situacao } : null };
      }),
    })),
  };
}

type Mes = { tipo: "entrada" | "saida"; bling: number; no_portal: number; faltando: number; ignoradas: number; erro: number; canceladas_bling: number };

/**
 * Levantamento: o que o Bling tem no período × o que o portal tem. Não grava nada.
 * "faltando" = autorizada no Bling sem compra/venda ativa aqui e sem registro de
 * ignorada (essas são as que a carga vai importar).
 */
async function levantamento(db: SupabaseClient, token: string, entidade: EntidadeNota, entidades: EntidadeNota[], de: string, ate: string, comPrevisao: boolean) {
  const entidadeId = entidade.id;
  const [entrada, saida, entradaC, saidaC] = [
    await listarNotas(token, de, ate, 0), await listarNotas(token, de, ate, 1),
    await listarNotas(token, de, ate, 0, CANCELADA), await listarNotas(token, de, ate, 1, CANCELADA),
  ];
  const completa = entrada.completa && saida.completa && entradaC.completa && saidaC.completa;
  const autorizadas = [...entrada.notas, ...saida.notas].filter((n) => AUTORIZADA.has(n.situacao));
  const canceladas = [...entradaC.notas, ...saidaC.notas].filter((n) => n.situacao === CANCELADA);
  const outras = [...entrada.notas, ...saida.notas].filter((n) => !AUTORIZADA.has(n.situacao) && n.situacao !== CANCELADA);

  const todas = [...autorizadas, ...canceladas];
  const chaves = [...new Set(todas.map((n) => n.chaveAcesso).filter((c): c is string => !!c))];
  const { compras, vendas } = await porChave(db, chaves);
  const ativa = new Map<string, NoPortal>();
  const cancelada = new Map<string, NoPortal>();
  for (const r of [...compras, ...vendas]) (r.situacao === "cancelada" ? cancelada : ativa).set(r.chave, r);
  const estados = await estadosNoRegistro(db, entidadeId, todas.map((n) => n.id));

  const meses: Record<string, Mes> = {};
  const mes = (n: NotaBling) => {
    const k = `${n.dataEmissao.slice(0, 7)} ${n.tipo === 0 ? "entrada" : "saida"}`;
    return (meses[k] ??= { tipo: n.tipo === 0 ? "entrada" : "saida", bling: 0, no_portal: 0, faltando: 0, ignoradas: 0, erro: 0, canceladas_bling: 0 });
  };
  const resumo = (n: NotaBling) => ({ bling_id: n.id, tipo: n.tipo, numero: n.numero, emissao: n.dataEmissao, chave: n.chaveAcesso, contato: n.contato?.nome ?? null });

  const faltando: ReturnType<typeof resumo>[] = [];
  const faltandoNotas: NotaBling[] = [];
  const ignoradasNotas: NotaBling[] = [];
  const semChave: ReturnType<typeof resumo>[] = [];
  const outraEmpresa: (ReturnType<typeof resumo> & { entidade_id: string })[] = [];
  const autorizadaCanceladaAqui: ReturnType<typeof resumo>[] = [];
  for (const n of autorizadas) {
    const m = mes(n);
    m.bling++;
    if (!n.chaveAcesso) { semChave.push(resumo(n)); continue; }
    const aqui = ativa.get(n.chaveAcesso);
    if (aqui) {
      m.no_portal++;
      if (aqui.entidade_id !== entidadeId) outraEmpresa.push({ ...resumo(n), entidade_id: aqui.entidade_id });
      continue;
    }
    const estado = estados.get(n.id);
    if (estado === "ignorada") { m.ignoradas++; ignoradasNotas.push(n); continue; }
    if (estado === "erro") m.erro++;
    if (cancelada.has(n.chaveAcesso)) autorizadaCanceladaAqui.push(resumo(n));
    m.faltando++;
    faltando.push(resumo(n));
    faltandoNotas.push(n);
  }
  const canceladaAtivaAqui: ReturnType<typeof resumo>[] = [];
  for (const n of canceladas) {
    mes(n).canceladas_bling++;
    if (n.chaveAcesso && ativa.has(n.chaveAcesso)) canceladaAtivaAqui.push(resumo(n));
  }

  // O contrário: o que o portal tem no período e o Bling não listou.
  const noBling = new Set(chaves);
  const [comprasPer, vendasPer] = await Promise.all([
    doPeriodo(db, "compra", entidadeId, de, ate), doPeriodo(db, "venda_balcao", entidadeId, de, ate),
  ]);
  const foraDoBling = [...comprasPer.map((r) => ({ ...r, tabela: "compra" })), ...vendasPer.map((r) => ({ ...r, tabela: "venda" }))]
    .filter((r) => r.situacao !== "cancelada" && !noBling.has(r.chave))
    .map(({ tabela, numero, data, chave, situacao }) => ({ tabela, numero, data, chave, situacao }));

  const ex = <T>(xs: T[]) => ({ total: xs.length, exemplos: xs.slice(0, EXEMPLOS) });
  return {
    de, ate, completa,
    totais: {
      autorizadas: autorizadas.length, canceladas: canceladas.length, outras_situacoes: outras.length,
      no_portal: Object.values(meses).reduce((s, m) => s + m.no_portal, 0), faltando: faltando.length,
    },
    meses: Object.fromEntries(Object.entries(meses).sort(([a], [b]) => a.localeCompare(b))),
    faltando: ex(faltando),
    ...(comPrevisao ? await comDevolucoes(db, await prever(token, entidade, entidades, [...faltandoNotas, ...ignoradasNotas].sort((a, b) => a.dataEmissao.localeCompare(b.dataEmissao)))) : {}),
    divergencias: {
      sem_chave: ex(semChave),
      chave_em_outra_empresa: ex(outraEmpresa),
      autorizada_no_bling_cancelada_aqui: ex(autorizadaCanceladaAqui),
      cancelada_no_bling_ativa_aqui: ex(canceladaAtivaAqui),
      no_portal_fora_do_bling: ex(foraDoBling),
      outras_situacoes: ex(outras.map(resumo).map((r, i) => ({ ...r, situacao: outras[i].situacao }))),
    },
  };
}

Deno.serve(async (req) => {
  if (req.method !== "POST") return json({ erro: "Método não suportado." }, 405);
  const segredo = Deno.env.get("BLING_CRON_SECRET");
  if (!segredo || !iguaisSemPressa(req.headers.get("x-cron-secret") ?? "", segredo)) return json({ erro: "Não autorizado." }, 401);

  const pedido = await req.json().catch(() => ({})) as { entidade_id?: string; de?: string; ate?: string; modo?: Modo; prever?: boolean };
  if (pedido.de && !DATA.test(pedido.de)) return json({ erro: "Data inválida." }, 400);
  if (pedido.ate && !DATA.test(pedido.ate)) return json({ erro: "Data final inválida." }, 400);
  if (pedido.modo && pedido.modo !== "simular" && pedido.modo !== "historico") return json({ erro: "Modo inválido." }, 400);
  if (pedido.modo && (!pedido.de || !pedido.entidade_id)) return json({ erro: "Os modos simular e historico pedem entidade_id e de." }, 400);
  const modo = pedido.modo;

  const db = supabaseAdmin();
  const { data: conexoes, error } = await db.rpc("fn_bling_conexoes");
  if (error) return json({ erro: error.message }, 500);
  const entidades = await entidadesDoGrupo(db);

  const ate = pedido.ate ?? hojeBrasil();
  const relatorio: Record<string, unknown> = {};
  let restante = MAX_NOTAS;

  for (const c of conexoes as { entidade_id: string; chave: string; conectado: boolean; ultima_varredura_em: string | null }[]) {
    if (pedido.entidade_id && c.entidade_id !== pedido.entidade_id) continue;
    const entidade = entidades.find((e) => e.id === c.entidade_id);
    if (!entidade || !c.conectado) {
      relatorio[c.chave] = "não conectado";
      continue;
    }
    const inicio = new Date().toISOString();
    const contagem: Partial<Record<Estado | "completada", number>> = {};
    const contar = (e: Estado) => (contagem[e] = (contagem[e] ?? 0) + 1);

    try {
      const token = await tokenValido(db, c.entidade_id);
      const ctx = { db, token, entidade, entidades };
      const de = pedido.de ?? diasAntes(c.ultima_varredura_em?.slice(0, 10) ?? ate, VOLTA_DIAS);

      if (modo === "simular") {
        relatorio[c.chave] = await levantamento(db, token, entidade, entidades, de, ate, pedido.prever === true);
        continue;
      }

      const [entrada, saida] = [await listarNotas(token, de, ate, 0), await listarNotas(token, de, ate, 1)];
      const autorizadas = [...entrada.notas, ...saida.notas].filter((n) => AUTORIZADA.has(n.situacao) && n.chaveAcesso);

      // Canceladas no Bling (9055): a SEFAZ só deixa cancelar até 24 h depois da
      // emissão, e a volta de 3 dias cobre. Cancelar aqui é só banco, sem teto.
      const [entradaC, saidaC] = [await listarNotas(token, de, ate, 0, CANCELADA), await listarNotas(token, de, ate, 1, CANCELADA)];
      const canceladas = [...entradaC.notas, ...saidaC.notas].filter((n) => n.situacao === CANCELADA);
      const estadosC = await estadosNoRegistro(db, c.entidade_id, canceladas.map((n) => n.id));
      for (const n of canceladas) {
        if (estadosC.get(n.id) !== "cancelada") contar(await cancelarNota(ctx, n, "varredura"));
      }

      const estados = await estadosNoRegistro(db, c.entidade_id, autorizadas.map((n) => n.id));
      const novas: NotaBling[] = autorizadas.filter((n) => !RESOLVIDA.has(estados.get(n.id) ?? ""));

      // Carga histórica: só as notas do período, nada da fila de refazer.
      let outras: number[] = [];
      if (modo !== "historico") {
        const { data: refazer, error: er } = await db.rpc("fn_bling_notas_a_refazer", { p_entidade: c.entidade_id });
        if (er) throw new Error(er.message);
        const idsNovas = new Set([...novas, ...canceladas].map((n) => n.id));
        outras = (refazer as { bling_id: number }[]).map((r) => Number(r.bling_id)).filter((id) => !idsNovas.has(id));
      }

      // Em ordem de emissão: o teto mensal de uma compra depende das anteriores do mesmo CPF.
      novas.sort((a, b) => a.dataEmissao.localeCompare(b.dataEmissao) || a.id - b.id);
      let completa = entrada.completa && saida.completa && entradaC.completa && saidaC.completa;
      let feitas = 0;
      for (const n of novas) {
        if (restante-- <= 0) { completa = false; break; }
        contar(await processarNota(ctx, n.id, "varredura", n));
        feitas++;
      }
      for (const id of outras) {
        if (restante-- <= 0) { completa = false; break; }
        contar(await processarNota(ctx, id, "varredura"));
      }

      if (modo === "historico") {
        relatorio[c.chave] = { modo, de, ate, completa, restantes: novas.length - feitas, ...contagem };
        continue;
      }

      // Vendas de antes da 9056, sem peso nem teor: algumas por vez, até acabarem.
      const { data: aCompletar, error: eac } = await db.rpc("fn_bling_vendas_a_completar", { p_entidade: c.entidade_id, p_limite: COMPLETAR_POR_VEZ });
      if (eac) throw new Error(eac.message);
      for (const v of aCompletar as { venda_id: string; chave: string; bling_id: number | null }[]) {
        try {
          await completarVenda(ctx, { id: v.venda_id, chave: v.chave, blingId: v.bling_id == null ? null : Number(v.bling_id) });
          contagem.completada = (contagem.completada ?? 0) + 1;
        } catch (e) {
          // Sem a nota (XML fora do Bling, por exemplo): marca como lida e segue, senão travaria a fila.
          console.error(`completar venda ${v.venda_id}: ${(e as Error).message}`);
          await db.rpc("fn_bling_completar_venda", { p_venda: v.venda_id, p_itens: [] });
        }
      }

      // Só avança o ponto de partida quando a varredura cobriu tudo.
      if (completa && !pedido.de) {
        const { error: ef } = await db.rpc("fn_bling_varredura_feita", { p_entidade: c.entidade_id, p_ate: inicio });
        if (ef) throw new Error(ef.message);
      }
      relatorio[c.chave] = { de, ate, completa, ...contagem };
    } catch (e) {
      relatorio[c.chave] = { erro: (e as Error).message, desconectado: e instanceof NaoConectado, ...contagem };
      console.error(`bling-sincronizar ${c.chave}: ${(e as Error).message}`);
    }
  }

  if (!modo) console.log(`bling-sincronizar: ${JSON.stringify(relatorio)}`);
  else console.log(`bling-sincronizar ${modo}: ${JSON.stringify(Object.fromEntries(Object.entries(relatorio).map(([k, v]) => [k, (v as { totais?: unknown }).totais ?? v])))}`);
  return json(relatorio);
});
