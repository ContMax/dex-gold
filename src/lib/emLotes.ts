// Consulta com .in() de milhares de valores estoura o tamanho da URL, e a
// resposta ainda é cortada em 1000 linhas pelo PostgREST. Aqui a lista vai em
// lotes pequenos, um de cada vez, e o resultado volta junto. Erro em qualquer
// lote derruba tudo: lista pela metade não pode passar por completa.
const LOTE = 150;

type Resposta<T> = PromiseLike<{ data: T[] | null; error: { message: string } | null }>;

export async function emLotes<T>(valores: string[], consulta: (lote: string[]) => Resposta<T>): Promise<T[]> {
  const unicos = [...new Set(valores)];
  const linhas: T[] = [];
  for (let i = 0; i < unicos.length; i += LOTE) {
    const { data, error } = await consulta(unicos.slice(i, i + LOTE));
    if (error) throw error;
    linhas.push(...(data ?? []));
  }
  return linhas;
}
