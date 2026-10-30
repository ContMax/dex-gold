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
// BLING_CRON_SECRET. O corpo pode trazer { entidade_id, de } para rodar à mão
// uma empresa a partir de uma data (aaaa-mm-dd).

import { AUTORIZADA, CANCELADA, hojeBrasil, iguaisSemPressa, json, listarNotas, NaoConectado, supabaseAdmin, tokenValido, type NotaBling } from "../_shared/bling.ts";
import { cancelarNota, completarVenda, entidadesDoGrupo, processarNota, type Estado } from "../_shared/importarNota.ts";

const VOLTA_DIAS = 3;
// Teto por execução: o resto fica para a hora seguinte, longe do limite de tempo da função.
const MAX_NOTAS = 60;
const COMPLETAR_POR_VEZ = 20;
const DATA = /^\d{4}-\d{2}-\d{2}$/;
// Erro volta pela fila de refazer (até 5 tentativas), não pela listagem.
const RESOLVIDA = new Set(["importada", "rascunho", "ignorada", "erro"]);

const diasAntes = (data: string, dias: number) => {
  const d = new Date(`${data}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() - dias);
  return d.toISOString().slice(0, 10);
};

Deno.serve(async (req) => {
  if (req.method !== "POST") return json({ erro: "Método não suportado." }, 405);
  const segredo = Deno.env.get("BLING_CRON_SECRET");
  if (!segredo || !iguaisSemPressa(req.headers.get("x-cron-secret") ?? "", segredo)) return json({ erro: "Não autorizado." }, 401);

  const pedido = await req.json().catch(() => ({})) as { entidade_id?: string; de?: string };
  if (pedido.de && !DATA.test(pedido.de)) return json({ erro: "Data inválida." }, 400);

  const db = supabaseAdmin();
  const { data: conexoes, error } = await db.rpc("fn_bling_conexoes");
  if (error) return json({ erro: error.message }, 500);
  const entidades = await entidadesDoGrupo(db);

  const ate = hojeBrasil();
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

      const [entrada, saida] = [await listarNotas(token, de, ate, 0), await listarNotas(token, de, ate, 1)];
      const autorizadas = [...entrada.notas, ...saida.notas].filter((n) => AUTORIZADA.has(n.situacao) && n.chaveAcesso);

      // Canceladas no Bling (9055): a SEFAZ só deixa cancelar até 24 h depois da
      // emissão, e a volta de 3 dias cobre. Cancelar aqui é só banco, sem teto.
      const [entradaC, saidaC] = [await listarNotas(token, de, ate, 0, CANCELADA), await listarNotas(token, de, ate, 1, CANCELADA)];
      const canceladas = [...entradaC.notas, ...saidaC.notas].filter((n) => n.situacao === CANCELADA);
      const { data: estadosC, error: ec } = await db.rpc("fn_bling_notas_estado", { p_entidade: c.entidade_id, p_ids: canceladas.map((n) => n.id) });
      if (ec) throw new Error(ec.message);
      const jaCanceladas = new Set((estadosC as { bling_id: number; estado: string }[]).filter((e) => e.estado === "cancelada").map((e) => Number(e.bling_id)));
      for (const n of canceladas) {
        if (!jaCanceladas.has(n.id)) contar(await cancelarNota(ctx, n, "varredura"));
      }

      const { data: estados, error: ee } = await db.rpc("fn_bling_notas_estado", { p_entidade: c.entidade_id, p_ids: autorizadas.map((n) => n.id) });
      if (ee) throw new Error(ee.message);
      const resolvidas = new Set((estados as { bling_id: number; estado: string }[]).filter((e) => RESOLVIDA.has(e.estado)).map((e) => Number(e.bling_id)));
      const novas: NotaBling[] = autorizadas.filter((n) => !resolvidas.has(n.id));

      const { data: refazer, error: er } = await db.rpc("fn_bling_notas_a_refazer", { p_entidade: c.entidade_id });
      if (er) throw new Error(er.message);
      const idsNovas = new Set([...novas, ...canceladas].map((n) => n.id));
      const outras = (refazer as { bling_id: number }[]).map((r) => Number(r.bling_id)).filter((id) => !idsNovas.has(id));

      // Em ordem de emissão: o teto mensal de uma compra depende das anteriores do mesmo CPF.
      novas.sort((a, b) => a.dataEmissao.localeCompare(b.dataEmissao) || a.id - b.id);
      let completa = entrada.completa && saida.completa && entradaC.completa && saidaC.completa;
      for (const n of novas) {
        if (restante-- <= 0) { completa = false; break; }
        contar(await processarNota(ctx, n.id, "varredura", n));
      }
      for (const id of outras) {
        if (restante-- <= 0) { completa = false; break; }
        contar(await processarNota(ctx, id, "varredura"));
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

  console.log(`bling-sincronizar: ${JSON.stringify(relatorio)}`);
  return json(relatorio);
});
