// bling-autorizacao — conecta a conta Bling de uma empresa (OAuth 2.0, authorization code).
//
//   POST { entidade_id }   (JWT de um admin)
//     → abre um `state` de 15 min e devolve { url } do Bling para o navegador ir.
//   POST { acao: "configuracao", entidades: [...] }   (JWT de qualquer operador)
//     → por empresa, se o aplicativo tem Client ID/Secret nos secrets; e se a
//       origem do portal está em APP_ORIGENS. Só booleanos.
//   GET  ?code=…&state=…   (o Bling redireciona o navegador para cá)
//     → consome o `state`, troca o código por tokens, grava e devolve o navegador
//       para a tela de Integrações do portal.
//
// Esta é a URL de redirecionamento cadastrada nos dois aplicativos do Bling. O
// retorno chega sem JWT, por isso verify_jwt = false no config.toml e o POST
// valida o usuário no código.
//
// Secrets: BLING_<chave>_CLIENT_ID, BLING_<chave>_CLIENT_SECRET e APP_ORIGENS
// (origens do portal aceitas para voltar, separadas por vírgula).

import { BLING_AUTORIZAR, cors, credenciaisDoApp, erro, json, pedirToken, supabaseAdmin, usuarioDaRequisicao } from "../_shared/bling.ts";

const origensPermitidas = () =>
  (Deno.env.get("APP_ORIGENS") ?? "http://localhost:8080").split(",").map((o) => o.trim()).filter(Boolean);

// A conexão mora na aba Integrações de Cadastros.
function voltar(para: string, params: Record<string, string>) {
  const url = new URL("/cadastros", para);
  url.searchParams.set("aba", "integracoes");
  for (const [k, v] of Object.entries(params)) url.searchParams.set(k, v);
  return new Response(null, { status: 302, headers: { Location: url.toString() } });
}

// Sem origem conhecida não há para onde redirecionar com segurança: responde texto.
const pagina = (texto: string, status = 400) =>
  new Response(texto, { status, headers: { "Content-Type": "text/plain; charset=utf-8" } });

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: cors });
  const db = supabaseAdmin();

  if (req.method === "POST") {
    const usuario = await usuarioDaRequisicao(req, db);
    if (!usuario) return erro("Sessão inválida.", 401);

    const origem = req.headers.get("Origin") ?? "";
    const { acao, entidade_id, entidades } = await req.json().catch(() => ({}));

    // Diagnóstico para a tela: por empresa, se o aplicativo dela tem Client ID/Secret
    // nos secrets, e se esta origem pode receber o retorno. Só booleanos — nunca o valor.
    if (acao === "configuracao") {
      const apps: Record<string, boolean> = {};
      for (const id of Array.isArray(entidades) ? entidades.slice(0, 20).map(String) : []) {
        const { data } = await db.rpc("fn_bling_credenciais", { p_entidade: id }).maybeSingle();
        const chave = (data as { chave?: string } | null)?.chave;
        apps[id] = !!chave && !!Deno.env.get(`BLING_${chave}_CLIENT_ID`) && !!Deno.env.get(`BLING_${chave}_CLIENT_SECRET`);
      }
      return json({ apps, origemPermitida: origensPermitidas().includes(origem), admin: usuario.papel === "admin" });
    }

    if (usuario.papel !== "admin") return erro("Só administrador conecta o Bling.", 403);
    if (!origensPermitidas().includes(origem)) {
      return erro(`Este endereço do portal (${origem || "desconhecido"}) não está em APP_ORIGENS nos secrets do Supabase.`, 403);
    }
    if (!entidade_id) return erro("Informe a empresa.");

    const { data, error } = await db
      .rpc("fn_bling_iniciar", { p_entidade: entidade_id, p_usuario: usuario.id, p_voltar_para: origem })
      .single();
    if (error) return erro(error.message);
    const { state, chave } = data as { state: string; chave: string };

    let clientId: string;
    try {
      clientId = credenciaisDoApp(chave).id;
    } catch (e) {
      return erro((e as Error).message, 500);
    }

    const url = new URL(BLING_AUTORIZAR);
    url.searchParams.set("response_type", "code");
    url.searchParams.set("client_id", clientId);
    url.searchParams.set("state", state);
    return json({ url: url.toString() });
  }

  if (req.method === "GET") {
    const params = new URL(req.url).searchParams;
    const state = params.get("state");
    if (!state || !/^[0-9a-f-]{36}$/i.test(state)) return pagina("Retorno do Bling sem identificação válida.");

    // Consumir antes de tudo: mesmo uma recusa no Bling encerra este pedido.
    const { data, error } = await db.rpc("fn_bling_consumir_estado", { p_state: state }).maybeSingle();
    if (error) return pagina(`Erro ao validar o retorno: ${error.message}`, 500);
    if (!data) return pagina("Este pedido de autorização venceu ou já foi usado. Volte ao portal e clique em Conectar de novo.");
    const { entidade_id, usuario_id, chave, voltar_para } = data as {
      entidade_id: string; usuario_id: string; chave: string; voltar_para: string;
    };

    const code = params.get("code");
    if (!code) {
      return voltar(voltar_para, { bling: "recusado", entidade: entidade_id, motivo: params.get("error_description") ?? params.get("error") ?? "Autorização não concedida." });
    }

    try {
      const t = await pedirToken(chave, { grant_type: "authorization_code", code });
      const { error: e } = await db.rpc("fn_bling_gravar_tokens", {
        p_entidade: entidade_id,
        p_access_token: t.access_token,
        p_refresh_token: t.refresh_token ?? null,
        p_expira_seg: t.expires_in ?? null,
        p_escopo: t.scope ?? null,
        p_usuario: usuario_id,
      });
      if (e) throw new Error(e.message);
    } catch (e) {
      return voltar(voltar_para, { bling: "erro", entidade: entidade_id, motivo: (e as Error).message });
    }
    return voltar(voltar_para, { bling: "conectado", entidade: entidade_id });
  }

  return erro("Método não suportado.", 405);
});
