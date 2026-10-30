// Peças comuns às Edge Functions do Bling: cliente admin do Supabase, quem está
// chamando, credenciais do aplicativo de cada empresa e o token de acesso válido.
//
// Cada empresa tem o próprio aplicativo privado no Bling. O Client ID/Secret vêm
// dos secrets BLING_<chave>_CLIENT_ID / BLING_<chave>_CLIENT_SECRET, onde <chave>
// é integracao.bling_conexao.chave (migration 9031). Os tokens só passam pelas
// funções fn_bling_*, que só a service_role executa.

import { createClient, type SupabaseClient } from "npm:@supabase/supabase-js@2.114.0";

export const BLING_API = "https://api.bling.com.br/Api/v3";
export const BLING_AUTORIZAR = "https://www.bling.com.br/Api/v3/oauth/authorize";

// Renova com folga: um token que vence no meio da busca de notas quebra a busca.
const FOLGA_MS = 5 * 60 * 1000;

export const cors = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
  "Access-Control-Allow-Methods": "GET, POST, OPTIONS",
};

export const json = (corpo: unknown, status = 200) =>
  new Response(JSON.stringify(corpo), { status, headers: { ...cors, "Content-Type": "application/json" } });

export const erro = (mensagem: string, status = 400) => json({ erro: mensagem }, status);

export function supabaseAdmin(): SupabaseClient {
  const segredos = Deno.env.get("SUPABASE_SECRET_KEYS");
  const chave = segredos ? JSON.parse(segredos).default : Deno.env.get("SUPABASE_SERVICE_ROLE_KEY");
  return createClient(Deno.env.get("SUPABASE_URL")!, chave, { auth: { persistSession: false } });
}

export type Papel = "admin" | "operador" | "dono" | "funcionario"; // 9044

// Só a ContMax (admin e operador) mexe em nota: dono só lê o financeiro e
// funcionário só vê demandas (9045).
export const ehContmax = (p: Papel) => p === "admin" || p === "operador";

// O verify_jwt da plataforma está desligado (o retorno do OAuth chega sem JWT),
// então quem chama é validado aqui: sessão válida + usuário ativo no `usuario`.
export async function usuarioDaRequisicao(req: Request, db: SupabaseClient) {
  const jwt = req.headers.get("Authorization")?.replace(/^Bearer\s+/i, "");
  if (!jwt) return null;
  const { data, error } = await db.auth.getUser(jwt);
  if (error || !data.user) return null;
  const { data: u } = await db.from("usuario").select("id, papel, ativo").eq("id", data.user.id).maybeSingle();
  if (!u?.ativo) return null;
  return { id: u.id as string, papel: u.papel as Papel };
}

export function credenciaisDoApp(chave: string) {
  const id = Deno.env.get(`BLING_${chave}_CLIENT_ID`);
  const secret = Deno.env.get(`BLING_${chave}_CLIENT_SECRET`);
  if (!id || !secret) throw new Error(`Aplicativo Bling ${chave} sem Client ID/Secret nos secrets do Supabase.`);
  return { id, secret };
}

type RespostaToken = { access_token: string; refresh_token?: string; expires_in?: number; scope?: string };

// POST /oauth/token — troca de código (autorização) ou renovação. `enable-jwt: 1`
// pede o token no formato JWT, que o Bling vai exigir; o token opaco está sendo
// descontinuado.
export async function pedirToken(chave: string, corpo: Record<string, string>): Promise<RespostaToken> {
  const { id, secret } = credenciaisDoApp(chave);
  const r = await fetch(`${BLING_API}/oauth/token`, {
    method: "POST",
    headers: {
      Authorization: `Basic ${btoa(`${id}:${secret}`)}`,
      "Content-Type": "application/x-www-form-urlencoded",
      Accept: "application/json",
      "enable-jwt": "1",
    },
    body: new URLSearchParams(corpo),
  });
  const dados = await r.json().catch(() => ({}));
  if (!r.ok || !dados.access_token) {
    const motivo = dados?.error?.description ?? dados?.error_description ?? dados?.error?.message ?? dados?.error ?? r.statusText;
    throw new ErroToken(String(motivo), r.status);
  }
  return dados as RespostaToken;
}

export class ErroToken extends Error {
  constructor(mensagem: string, readonly status: number) {
    super(mensagem);
  }
}

export class NaoConectado extends Error {}

// Token de acesso válido para a empresa, renovando se preciso.
export async function tokenValido(db: SupabaseClient, entidadeId: string): Promise<string> {
  const ler = async () => {
    const { data, error } = await db.rpc("fn_bling_credenciais", { p_entidade: entidadeId }).maybeSingle();
    if (error) throw new Error(error.message);
    return data as { chave: string; access_token: string | null; refresh_token: string | null; access_expira_em: string | null } | null;
  };

  const c = await ler();
  if (!c) throw new NaoConectado("Esta empresa não tem aplicativo Bling configurado.");
  if (!c.refresh_token) throw new NaoConectado("Bling não conectado para esta empresa. Um administrador precisa autorizar.");
  if (c.access_token && c.access_expira_em && new Date(c.access_expira_em).getTime() - Date.now() > FOLGA_MS) {
    return c.access_token;
  }

  try {
    const t = await pedirToken(c.chave, { grant_type: "refresh_token", refresh_token: c.refresh_token });
    const { error } = await db.rpc("fn_bling_gravar_tokens", {
      p_entidade: entidadeId,
      p_access_token: t.access_token,
      p_refresh_token: t.refresh_token ?? null,
      p_expira_seg: t.expires_in ?? null,
      p_escopo: t.scope ?? null,
    });
    if (error) throw new Error(error.message);
    return t.access_token;
  } catch (e) {
    if (!(e instanceof ErroToken) || e.status >= 500) throw e;
    // Duas chamadas ao mesmo tempo: a outra pode ter renovado primeiro, e o Bling
    // já invalidou o refresh que usamos. Se há token novo gravado, é ele.
    const depois = await ler();
    if (depois?.access_token && depois.access_token !== c.access_token) return depois.access_token;
    await db.rpc("fn_bling_desconectar", { p_entidade: entidadeId, p_motivo: `Renovação recusada pelo Bling: ${e.message}` });
    throw new NaoConectado("O Bling recusou a renovação do acesso. Um administrador precisa autorizar de novo.");
  }
}

// O Bling limita a 3 requisições por segundo por aplicativo.
const espera = (ms: number) => new Promise((r) => setTimeout(r, ms));
let ultimaChamada = 0;

export async function blingGet(token: string, caminho: string, params?: Record<string, string | number | undefined>) {
  const url = new URL(BLING_API + caminho);
  for (const [k, v] of Object.entries(params ?? {})) if (v !== undefined && v !== "") url.searchParams.set(k, String(v));

  for (let tentativa = 0; tentativa < 3; tentativa++) {
    const falta = ultimaChamada + 350 - Date.now();
    if (falta > 0) await espera(falta);
    ultimaChamada = Date.now();

    const r = await fetch(url, { headers: { Authorization: `Bearer ${token}`, Accept: "application/json", "enable-jwt": "1" } });
    if (r.status === 429) {
      await espera(1000 * (tentativa + 1));
      continue;
    }
    const dados = await r.json().catch(() => ({}));
    if (!r.ok) {
      const motivo = dados?.error?.description ?? dados?.error?.message ?? r.statusText;
      throw new Error(`Bling ${r.status} em ${caminho}: ${motivo}`);
    }
    return dados;
  }
  throw new Error(`Bling recusou por excesso de requisições em ${caminho}. Tente de novo em instantes.`);
}

// --- notas fiscais ------------------------------------------------------

export type NotaBling = {
  id: number; tipo: number; situacao: number; numero: string; dataEmissao: string;
  chaveAcesso: string | null; contato?: { nome?: string; numeroDocumento?: string };
  // Só no GET /nfe/{id}: links públicos do documento, com accessKey próprio.
  linkDanfe?: string; linkPDF?: string;
};

// 5 Autorizada · 6 Emitida DANFE: só nota autorizada vira compra ou venda.
export const AUTORIZADA = new Set([5, 6]);
// 2 Cancelada: a compra ou venda dela é cancelada aqui (9055).
export const CANCELADA = 2;

const MAX_PAGINAS = 50; // 5.000 notas por busca: muito além de um mês de operação

// Sem `situacao`, o Bling não devolve as canceladas: para elas, passar CANCELADA.
export async function listarNotas(token: string, de: string, ate: string, tipo: 0 | 1, situacao?: number) {
  const notas: NotaBling[] = [];
  for (let pagina = 1; pagina <= MAX_PAGINAS; pagina++) {
    const r = await blingGet(token, "/nfe", {
      pagina, limite: 100, tipo, situacao,
      dataEmissaoInicial: `${de} 00:00:00`,
      dataEmissaoFinal: `${ate} 23:59:59`,
    });
    const lote = (r.data ?? []) as NotaBling[];
    notas.push(...lote);
    if (lote.length < 100) return { notas, completa: true };
  }
  return { notas, completa: false };
}

export async function notaPorId(token: string, id: number): Promise<NotaBling> {
  const r = await blingGet(token, `/nfe/${id}`);
  if (!r.data) throw new Error(`Bling não devolveu a nota ${id}.`);
  return r.data as NotaBling;
}

type ItemNotaBling = { codigo?: string; quantidade?: number; pesoLiquido?: number; pesoBruto?: number };

/**
 * Peso em gramas de cada item, na ordem da nota, a partir do GET /nfe/{id}. O Bling
 * copia o peso do cadastro do produto (em kg, por unidade) para o item da nota.
 * O XML não traz esse peso, e o escopo de leitura de notas basta para ler o detalhe.
 * Item sem peso no cadastro: null.
 */
export async function pesosDaNota(token: string, id: number): Promise<{ codigo: string | null; pesoG: number | null }[]> {
  const r = await blingGet(token, `/nfe/${id}`);
  const itens = (r.data?.itens ?? []) as ItemNotaBling[];
  return itens.map((it) => {
    const kg = Number(it.pesoLiquido) > 0 ? Number(it.pesoLiquido) : Number(it.pesoBruto) > 0 ? Number(it.pesoBruto) : 0;
    const qtd = Number(it.quantidade) > 0 ? Number(it.quantidade) : 1;
    return { codigo: it.codigo ?? null, pesoG: kg > 0 ? Math.round(kg * qtd * 1e6) / 1000 : null };
  });
}

// O Bling devolve o documento comprimido em gzip e codificado em base64.
export async function xmlDaChave(token: string, chave: string): Promise<string> {
  const r = await blingGet(token, `/nfe/documento/${chave}`, { formato: "xml" });
  const conteudo = r.data?.[0]?.conteudo as string | undefined;
  if (!conteudo) throw new Error("Bling não devolveu o XML desta nota.");
  const bytes = Uint8Array.from(atob(conteudo), (c) => c.charCodeAt(0));
  const texto = new Blob([bytes]).stream().pipeThrough(new DecompressionStream("gzip"));
  return await new Response(texto).text();
}

/** Comparação de segredos sem vazar, pelo tempo, onde eles diferem. */
export function iguaisSemPressa(a: string, b: string): boolean {
  const x = new TextEncoder().encode(a);
  const y = new TextEncoder().encode(b);
  let dif = x.length ^ y.length;
  for (let i = 0; i < Math.max(x.length, y.length); i++) dif |= (x[i] ?? 0) ^ (y[i] ?? 0);
  return dif === 0;
}

/** Data de hoje em Brasília, aaaa-mm-dd: a nota é emitida no horário local. */
export const hojeBrasil = () => new Date().toLocaleDateString("sv-SE", { timeZone: "America/Sao_Paulo" });
