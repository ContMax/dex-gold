// usuarios — cria e altera logins do portal (13/11/2026, migration 9066).
//
//   POST { acao: "criar", email, senha, nome, papel, entidades: [] }
//     → cria o login no Auth (já confirmado). O trigger trg_usuario_de_login põe
//       a linha em `usuario` como funcionário; aqui gravamos papel e empresas.
//       Se algo falhar depois de criar o login, o login é apagado.
//   POST { acao: "salvar", id, nome, papel, ativo, entidades: [] }
//     → nome, papel, ativo e empresas de um login existente.
//
// Quem pode:
//   · admin — qualquer papel, qualquer empresa.
//   · dono — só funcionário ou dono, só das empresas dele
//     (fn_empresas_do_usuario), e só altera quem é funcionário/dono dessas empresas.
//   · os demais — 403.
// O "último admin ativo" continua protegido pelo trigger usuario_ultimo_admin.

import { cors, erro, json, supabaseAdmin, usuarioDaRequisicao, type Papel } from "../_shared/bling.ts";

const PAPEIS: Papel[] = ["admin", "operador", "dono", "funcionario"];
const DO_CLIENTE = (p: Papel) => p === "dono" || p === "funcionario";
const EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: cors });
  if (req.method !== "POST") return erro("Método não suportado.", 405);

  const db = supabaseAdmin();
  const quem = await usuarioDaRequisicao(req, db);
  if (!quem) return erro("Sessão inválida.", 401);
  if (quem.papel !== "admin" && quem.papel !== "dono") return erro("Só administrador ou dono cadastra usuários.", 403);

  const corpo = await req.json().catch(() => ({}));
  const acao = corpo.acao as string;
  const nome = String(corpo.nome ?? "").trim();
  const papel = corpo.papel as Papel;
  const entidadesPedidas: string[] = Array.isArray(corpo.entidades) ? corpo.entidades.map(String) : [];

  if (!nome) return erro("Informe o nome.");
  if (!PAPEIS.includes(papel)) return erro("Papel inválido.");
  // Admin e operador veem tudo sem vínculo: não guardam empresas.
  const entidades = DO_CLIENTE(papel) ? [...new Set(entidadesPedidas)] : [];
  if (DO_CLIENTE(papel) && entidades.length === 0) return erro("Marque ao menos uma empresa.");

  // Empresas do dono que está cadastrando; para o admin, null (todas).
  let minhas: string[] | null = null;
  if (quem.papel === "dono") {
    if (!DO_CLIENTE(papel)) return erro("O dono só cadastra funcionário ou dono.", 403);
    const { data, error } = await db.rpc("fn_empresas_do_usuario", { p_usuario: quem.id });
    if (error) return erro(error.message, 500);
    minhas = (data as string[]) ?? [];
    if (entidades.some((e) => !minhas!.includes(e))) return erro("Há empresa marcada que não é sua.", 403);
  }

  // O dono só mexe nas empresas dele: vínculos com outras empresas ficam como estão.
  async function gravarEmpresas(id: string) {
    let apagar = db.from("usuario_entidade").delete().eq("usuario_id", id);
    if (minhas) apagar = apagar.in("entidade_id", minhas);
    const { error: e1 } = await apagar;
    if (e1) throw e1;
    if (entidades.length) {
      const { error: e2 } = await db.from("usuario_entidade").upsert(
        entidades.map((entidade_id) => ({ usuario_id: id, entidade_id })),
        { onConflict: "usuario_id,entidade_id", ignoreDuplicates: true },
      );
      if (e2) throw e2;
    }
  }

  if (acao === "criar") {
    const email = String(corpo.email ?? "").trim().toLowerCase();
    const senha = String(corpo.senha ?? "");
    if (!EMAIL.test(email)) return erro("E-mail inválido.");
    if (senha.length < 8) return erro("A senha precisa de pelo menos 8 caracteres.");

    const { data: criado, error } = await db.auth.admin.createUser({
      email,
      password: senha,
      email_confirm: true,
      user_metadata: { nome },
    });
    if (error || !criado.user) {
      const msg = /already|registered|exists/i.test(error?.message ?? "") ? "Já existe um login com este e-mail." : (error?.message ?? "Falha ao criar o login.");
      return erro(msg, 409);
    }
    const id = criado.user.id;
    try {
      const { error: e } = await db.from("usuario").upsert({ id, nome, papel, ativo: true }, { onConflict: "id" });
      if (e) throw e;
      await gravarEmpresas(id);
    } catch (e) {
      await db.auth.admin.deleteUser(id);
      return erro((e as Error).message ?? "Falha ao gravar o usuário.", 500);
    }
    return json({ id });
  }

  if (acao === "salvar") {
    const id = String(corpo.id ?? "");
    const ativo = corpo.ativo !== false;
    const { data: alvo } = await db.from("usuario").select("id, papel").eq("id", id).maybeSingle();
    if (!alvo) return erro("Usuário não encontrado.", 404);
    // Nome, papel e ativo valem para o portal inteiro: o dono só mexe neles se TODAS
    // as empresas do alvo forem dele. Alvo que também é de outra empresa (ex.: o
    // dono das quatro) ele só liga ou desliga das empresas dele — o resto fica.
    let soVinculos = false;
    if (quem.papel === "dono") {
      if (!DO_CLIENTE(alvo.papel as Papel)) return erro("O dono não altera usuários da ContMax.", 403);
      if (id !== quem.id) {
        const { data: dele } = await db.from("usuario_entidade").select("entidade_id").eq("usuario_id", id);
        const empresas = (dele ?? []).map((x) => x.entidade_id as string);
        if (!empresas.some((e) => minhas!.includes(e))) return erro("Este usuário não é das suas empresas.", 403);
        soVinculos = empresas.some((e) => !minhas!.includes(e));
      } else if (papel !== alvo.papel || !ativo) {
        return erro("Você não muda o próprio papel nem se desativa.", 403);
      }
    }
    if (soVinculos) {
      const { data: atual } = await db.from("usuario").select("nome, papel, ativo").eq("id", id).single();
      if (atual && (atual.nome !== nome || atual.papel !== papel || atual.ativo !== ativo)) {
        return erro("Este usuário também é de outra empresa: você só pode marcar ou desmarcar as suas empresas.", 403);
      }
    } else {
      const { error } = await db.from("usuario").update({ nome, papel, ativo }).eq("id", id);
      if (error) return erro(error.message, 400);
    }
    try {
      await gravarEmpresas(id);
    } catch (e) {
      return erro((e as Error).message, 500);
    }
    return json({ id });
  }

  return erro("Ação desconhecida.");
});
