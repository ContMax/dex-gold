/**
 * Consulta de CEP.
 *
 * Duas fontes públicas, gratuitas e sem chave, chamadas direto do navegador:
 * BrasilAPI primeiro (ela agrega vários provedores por baixo) e ViaCEP como
 * reserva. Se as duas falharem, o formulário continua funcionando à mão —
 * preenchimento automático é conveniência, nunca requisito.
 *
 * ⚠ O CEP digitado sai daqui para um serviço de terceiro. Nenhum outro dado do
 * cadastro é enviado junto.
 */
export type EnderecoCep = {
  cep: string;
  logradouro: string | null;
  bairro: string | null;
  cidade: string | null;
  uf: string | null;
};

const TIMEOUT_MS = 4000;

export const cepValido = (v: string | null | undefined) => /^[0-9]{8}$/.test(v ?? "");

/** Aborta o que demorar demais: serviço lento não pode travar o formulário. */
async function buscarJson(url: string): Promise<unknown | null> {
  const ctrl = new AbortController();
  const t = setTimeout(() => ctrl.abort(), TIMEOUT_MS);
  try {
    const r = await fetch(url, { signal: ctrl.signal });
    if (!r.ok) return null;
    return await r.json();
  } catch {
    return null;
  } finally {
    clearTimeout(t);
  }
}

const texto = (v: unknown): string | null => {
  const s = typeof v === "string" ? v.trim() : "";
  return s === "" ? null : s;
};

async function brasilApi(cep: string): Promise<EnderecoCep | null> {
  const d = (await buscarJson(`https://brasilapi.com.br/api/cep/v2/${cep}`)) as Record<
    string,
    unknown
  > | null;
  if (!d || !d.city) return null;
  return {
    cep,
    logradouro: texto(d.street),
    bairro: texto(d.neighborhood),
    cidade: texto(d.city),
    uf: texto(d.state)?.toUpperCase() ?? null,
  };
}

async function viaCep(cep: string): Promise<EnderecoCep | null> {
  const d = (await buscarJson(`https://viacep.com.br/ws/${cep}/json/`)) as Record<
    string,
    unknown
  > | null;
  // ⚠ O ViaCEP responde HTTP 200 com {"erro": true} para CEP inexistente.
  // Conferir só o status deixaria passar um objeto sem nada dentro.
  if (!d || d.erro === true || d.erro === "true" || !d.localidade) return null;
  return {
    cep,
    logradouro: texto(d.logradouro),
    bairro: texto(d.bairro),
    cidade: texto(d.localidade),
    uf: texto(d.uf)?.toUpperCase() ?? null,
  };
}

/**
 * Devolve o endereço do CEP, ou `null` quando não existe ou ninguém respondeu.
 *
 * ⚠ CEP de município inteiro vem **sem logradouro e sem bairro** — é normal, e
 * por isso esses campos são anuláveis. Quem chama nunca deve apagar o que já
 * está preenchido só porque a resposta veio vazia naquele campo.
 */
export async function buscarCep(cepBruto: string): Promise<EnderecoCep | null> {
  const cep = (cepBruto ?? "").replace(/\D/g, "");
  if (!cepValido(cep)) return null;
  return (await brasilApi(cep)) ?? (await viaCep(cep));
}
