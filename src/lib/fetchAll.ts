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
    // Trava de segurança: falha alto em vez de devolver lista cortada sem aviso.
    if (from > 50_000) throw new Error("Consulta passou de 50.000 linhas. Filtre por período ou entidade.");
  }
  return linhas;
}
