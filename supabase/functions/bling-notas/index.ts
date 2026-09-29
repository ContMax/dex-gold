// bling-notas — leitura de NF-e na conta Bling de uma empresa. Só leitura: o
// aplicativo no Bling tem apenas os escopos de visualizar notas.
//
//   POST { acao: "listar", entidade_id, de, ate, tipo? }   (JWT de operador)
//     → notas emitidas entre `de` e `ate` (AAAA-MM-DD). `tipo` 0 = entrada
//       (padrão: a compra de ouro é NF-e de entrada emitida pela própria empresa),
//       1 = saída. Canceladas não vêm — é o padrão do Bling sem `situacao`.
//   POST { acao: "xml", entidade_id, chaves: [...] }
//     → o XML de cada nota pela chave de acesso, para o mesmo leitor de NF-e da
//       importação por arquivo (src/lib/nfe.ts).

import { blingGet, erro, json, NaoConectado, supabaseAdmin, tokenValido, cors, usuarioDaRequisicao } from "../_shared/bling.ts";

const MAX_PAGINAS = 50; // 5.000 notas por busca: muito além de um mês de operação
const MAX_XML = 30;
const DATA = /^\d{4}-\d{2}-\d{2}$/;

type NotaBling = {
  id: number; tipo: number; situacao: number; numero: string; dataEmissao: string;
  chaveAcesso: string | null; contato?: { nome?: string; numeroDocumento?: string };
};

async function listar(token: string, de: string, ate: string, tipo: 0 | 1) {
  const notas: NotaBling[] = [];
  for (let pagina = 1; pagina <= MAX_PAGINAS; pagina++) {
    const r = await blingGet(token, "/nfe", {
      pagina, limite: 100, tipo,
      dataEmissaoInicial: `${de} 00:00:00`,
      dataEmissaoFinal: `${ate} 23:59:59`,
    });
    const lote = (r.data ?? []) as NotaBling[];
    notas.push(...lote);
    if (lote.length < 100) return { notas, completa: true };
  }
  return { notas, completa: false };
}

// O Bling devolve o documento comprimido em gzip e codificado em base64.
async function xmlDaChave(token: string, chave: string): Promise<string> {
  const r = await blingGet(token, `/nfe/documento/${chave}`, { formato: "xml" });
  const conteudo = r.data?.[0]?.conteudo as string | undefined;
  if (!conteudo) throw new Error("Bling não devolveu o XML desta nota.");
  const bytes = Uint8Array.from(atob(conteudo), (c) => c.charCodeAt(0));
  const texto = new Blob([bytes]).stream().pipeThrough(new DecompressionStream("gzip"));
  return await new Response(texto).text();
}

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: cors });
  if (req.method !== "POST") return erro("Método não suportado.", 405);

  const db = supabaseAdmin();
  const usuario = await usuarioDaRequisicao(req, db);
  if (!usuario) return erro("Sessão inválida.", 401);

  const corpo = await req.json().catch(() => ({}));
  const { acao, entidade_id } = corpo;
  if (!entidade_id) return erro("Informe a empresa.");

  let token: string;
  try {
    token = await tokenValido(db, entidade_id);
  } catch (e) {
    return erro((e as Error).message, e instanceof NaoConectado ? 409 : 502);
  }

  try {
    if (acao === "listar") {
      const { de, ate } = corpo;
      const tipo = corpo.tipo === 1 ? 1 : 0;
      if (!DATA.test(de ?? "") || !DATA.test(ate ?? "") || de > ate) return erro("Período inválido.");
      const { notas, completa } = await listar(token, de, ate, tipo);
      return json({
        completa,
        notas: notas.map((n) => ({
          id: n.id,
          tipo: n.tipo,
          situacao: n.situacao,
          numero: n.numero,
          dataEmissao: n.dataEmissao,
          chaveAcesso: n.chaveAcesso || null,
          contatoNome: n.contato?.nome ?? null,
          contatoDocumento: n.contato?.numeroDocumento ?? null,
        })),
      });
    }

    if (acao === "xml") {
      const chaves = Array.isArray(corpo.chaves) ? (corpo.chaves as unknown[]).map(String) : [];
      if (!chaves.length) return erro("Informe as chaves de acesso.");
      if (chaves.length > MAX_XML) return erro(`No máximo ${MAX_XML} notas por vez.`);
      const resultado = [];
      for (const chave of chaves) {
        if (!/^\d{44}$/.test(chave)) {
          resultado.push({ chave, erro: "Chave de acesso inválida." });
          continue;
        }
        try {
          resultado.push({ chave, xml: await xmlDaChave(token, chave) });
        } catch (e) {
          resultado.push({ chave, erro: (e as Error).message });
        }
      }
      return json({ documentos: resultado });
    }

    return erro("Ação desconhecida.");
  } catch (e) {
    return erro((e as Error).message, 502);
  }
});
