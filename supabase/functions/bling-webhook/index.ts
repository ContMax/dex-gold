// bling-webhook — o Bling avisa que uma NF-e foi criada ou alterada, e ela vira
// compra ou venda sozinha (9042).
//
// Configurado em cada aplicativo do Bling (aba Webhooks): recurso Nota fiscal,
// ações criado e atualizado, payload v1. Sem JWT: quem prova que o evento veio do
// Bling é a assinatura X-Bling-Signature-256 — HMAC-SHA256 do corpo com o Client
// Secret do aplicativo. A assinatura que confere diz também de qual empresa é.
//
// O Bling exige 2xx em até 5 s e desliga o webhook depois de 3 dias de falha:
// a resposta sai na hora e o processamento segue em segundo plano. O que falhar
// fica em integracao.bling_nota e a varredura (bling-sincronizar) tenta de novo.

import { iguaisSemPressa, json, supabaseAdmin, tokenValido } from "../_shared/bling.ts";
import { entidadesDoGrupo, processarNota } from "../_shared/importarNota.ts";

declare const EdgeRuntime: { waitUntil(p: Promise<unknown>): void };

const EVENTOS = new Set(["invoice.created", "invoice.updated"]);

async function hmacHex(segredo: string, corpo: string) {
  const chave = await crypto.subtle.importKey("raw", new TextEncoder().encode(segredo), { name: "HMAC", hash: "SHA-256" }, false, ["sign"]);
  const assinatura = await crypto.subtle.sign("HMAC", chave, new TextEncoder().encode(corpo));
  return [...new Uint8Array(assinatura)].map((b) => b.toString(16).padStart(2, "0")).join("");
}

Deno.serve(async (req) => {
  if (req.method !== "POST") return json({ erro: "Método não suportado." }, 405);

  const corpo = await req.text();
  const recebida = (req.headers.get("X-Bling-Signature-256") ?? "").replace(/^sha256=/i, "").toLowerCase();
  if (!recebida) return json({ erro: "Sem assinatura." }, 401);

  const db = supabaseAdmin();
  const { data: conexoes, error } = await db.rpc("fn_bling_conexoes");
  if (error) return json({ erro: error.message }, 500);

  let conexao: { entidade_id: string; chave: string; conectado: boolean } | null = null;
  for (const c of conexoes as { entidade_id: string; chave: string; conectado: boolean }[]) {
    const segredo = Deno.env.get(`BLING_${c.chave}_CLIENT_SECRET`);
    if (segredo && iguaisSemPressa(await hmacHex(segredo, corpo), recebida)) {
      conexao = c;
      break;
    }
  }
  if (!conexao) return json({ erro: "Assinatura não confere." }, 401);

  let evento: { event?: string; data?: { id?: number | string } };
  try {
    evento = JSON.parse(corpo);
  } catch {
    return json({ erro: "Corpo não é JSON." }, 400);
  }
  const blingId = Number(evento.data?.id);
  // Evento que não interessa (ou nota excluída) também recebe 2xx: senão o Bling insiste e desliga o webhook.
  if (!EVENTOS.has(evento.event ?? "") || !Number.isSafeInteger(blingId) || !conexao.conectado) {
    return json({ ok: true, ignorado: true });
  }

  const { entidade_id: entidadeId, chave } = conexao;
  EdgeRuntime.waitUntil((async () => {
    try {
      const entidades = await entidadesDoGrupo(db);
      const entidade = entidades.find((e) => e.id === entidadeId);
      if (!entidade) throw new Error(`Empresa ${entidadeId} não encontrada.`);
      const token = await tokenValido(db, entidadeId);
      const estado = await processarNota({ db, token, entidade, entidades }, blingId, "webhook");
      console.log(`bling-webhook ${chave} nota ${blingId} (${evento.event}): ${estado}`);
    } catch (e) {
      // Sem token ou empresa: a nota nem foi registrada; a varredura a encontra pela data.
      console.error(`bling-webhook ${chave} nota ${blingId}: ${(e as Error).message}`);
    }
  })());

  return json({ ok: true });
});
