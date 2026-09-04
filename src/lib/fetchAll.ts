// O PostgREST corta em 1000 linhas em silêncio. Toda listagem que pode
// crescer passa por aqui, sempre com .order() estável na query.
const PAGE = 1000;

type Page<T> = PromiseLike<{ data: T[] | null; error: { message: string } | null }>;

export async function fetchAll<T>(build: (from: number, to: number) => Page<T>): Promise<T[]> {
  const linhas: T[] = [];
  let from = 0;
  while (true) {
    const { data, error } = await build(from, from + PAGE - 1);
    if (error) throw new Error(error.message);
    const lote = data ?? [];
    linhas.push(...lote);
    if (lote.length < PAGE) break;
    from += PAGE;
    if (from > 50_000) break; // trava de segurança
  }
  return linhas;
}
