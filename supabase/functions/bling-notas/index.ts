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
//   POST { acao: "danfe", compra_id }   (JWT de admin, operador ou dono)
//     → { nome, pdf } — o PDF da DANFE em base64. A nota é achada pela chave de acesso
//       da compra, numa janela de ±7 dias em torno da data: só 24 das compras
//       têm o id do Bling em integracao.bling_nota.

import { AUTORIZADA, ehContmax, erro, json, listarNotas, NaoConectado, notaPorId, supabaseAdmin, tokenValido, cors, usuarioDaRequisicao, xmlDaChave, type Papel } from "../_shared/bling.ts";

const MAX_XML = 30;
const DATA = /^\d{4}-\d{2}-\d{2}$/;
const JANELA_DIAS = 7;
const MAX_PDF = 10 * 1024 * 1024;

const deslocar = (data: string, dias: number) => {
  const d = new Date(`${data}T12:00:00Z`);
  d.setUTCDate(d.getUTCDate() + dias);
  return d.toISOString().slice(0, 10);
};

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: cors });
  if (req.method !== "POST") return erro("Método não suportado.", 405);

  const db = supabaseAdmin();
  const usuario = await usuarioDaRequisicao(req, db);
  if (!usuario) return erro("Sessão inválida.", 401);

  const corpo = await req.json().catch(() => ({}));
  const { acao } = corpo;

  // Baixar a DANFE é leitura: vale para quem vê Compras (admin, operador, dono).
  if (acao === "danfe") {
    if (!ehContmax(usuario.papel) && usuario.papel !== "dono") return erro("Sem permissão para baixar a DANFE.", 403);
    return await danfe(db, usuario, String(corpo.compra_id ?? ""));
  }

  if (!ehContmax(usuario.papel)) return erro("Sem permissão para buscar notas no Bling.", 403);
  const { entidade_id } = corpo;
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
      const { notas, completa } = await listarNotas(token, de, ate, tipo);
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

async function danfe(db: ReturnType<typeof supabaseAdmin>, usuario: { id: string; papel: Papel }, compraId: string) {
  if (!/^[0-9a-f-]{36}$/i.test(compraId)) return erro("Informe a compra.");
  const { data: compra, error } = await db.from("compra").select("entidade_id, data, nf_entrada_chave, situacao").eq("id", compraId).maybeSingle();
  if (error) return erro(error.message, 502);
  if (!compra) return erro("Compra não encontrada.", 404);

  // O cliente de serviço ignora o RLS: o alcance do dono (fn_pode_ver_entidade,
  // 9045) é conferido aqui. Fora do alcance responde igual a "não existe".
  if (!ehContmax(usuario.papel)) {
    const { data: alcance, error: ea } = await db.from("usuario_entidade").select("entidade_id")
      .eq("usuario_id", usuario.id).eq("entidade_id", compra.entidade_id).maybeSingle();
    if (ea) return erro(ea.message, 502);
    if (!alcance) return erro("Compra não encontrada.", 404);
  }
  // Nota cancelada não tem DANFE válida: a tela nem mostra o botão, e aqui recusa (06/11/2026).
  if (compra.situacao === "cancelada") return erro("Compra cancelada: a DANFE não fica disponível.", 409);
  const chave = compra.nf_entrada_chave as string | null;
  if (!chave) return erro("Compra sem chave de NF-e.");

  let token: string;
  try {
    token = await tokenValido(db, compra.entidade_id);
  } catch (e) {
    return erro((e as Error).message, e instanceof NaoConectado ? 409 : 502);
  }

  try {
    const de = deslocar(compra.data, -JANELA_DIAS);
    const ate = deslocar(compra.data, JANELA_DIAS);
    // Compra de ouro é NF-e de entrada emitida pela empresa; a de saída fica de reserva.
    let achada = null;
    for (const tipo of [0, 1] as const) {
      const { notas } = await listarNotas(token, de, ate, tipo);
      achada = notas.find((n) => n.chaveAcesso === chave) ?? null;
      if (achada) break;
    }
    if (!achada) return erro("Esta nota não está na conta Bling da empresa (por exemplo, nota emitida por outra empresa).", 404);
    if (!AUTORIZADA.has(achada.situacao)) return erro("A nota não está autorizada no Bling.", 409);

    const nota = await notaPorId(token, achada.id);
    const url = nota.linkPDF || nota.linkDanfe;
    if (!url) return erro("O Bling não devolveu o link da DANFE desta nota.", 502);

    // O PDF passa por aqui: link de outro domínio não baixa direto no navegador
    // (o <a download> é ignorado e o fetch esbarra no CORS). Só segue link do Bling.
    const link = new URL(url);
    if (link.protocol !== "https:" || !(link.hostname === "bling.com.br" || link.hostname.endsWith(".bling.com.br"))) {
      return erro(`Link da DANFE inesperado (${link.hostname}).`, 502);
    }
    const r = await fetch(link);
    const bytes = new Uint8Array(await r.arrayBuffer());
    const ehPdf = bytes.length > 4 && new TextDecoder().decode(bytes.subarray(0, 5)) === "%PDF-";
    if (!r.ok || !ehPdf) return erro("O Bling não devolveu o PDF da DANFE.", 502);
    if (bytes.length > MAX_PDF) return erro("PDF da DANFE grande demais.", 502);

    // `url` fica para a tela anterior (que abria o link numa aba) até ela sair do ar.
    return json({ url, nome: `DANFE-${achada.numero || chave}.pdf`, pdf: base64(bytes) });
  } catch (e) {
    return erro((e as Error).message, 502);
  }
}

// btoa em blocos: String.fromCharCode(...bytes) estoura a pilha num PDF inteiro.
function base64(bytes: Uint8Array) {
  let bin = "";
  for (let i = 0; i < bytes.length; i += 0x8000) bin += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
  return btoa(bin);
}
