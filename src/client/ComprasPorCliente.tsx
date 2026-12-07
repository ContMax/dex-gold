import { useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { supabase, type Views } from "@/integrations/supabase/client";
import { fetchAll } from "@/lib/fetchAll";
import { brl, data as fmtData, documento, num } from "@/lib/format";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { useTeoresCompra } from "@/client/TeorCompra";
import { estiloEnviada, LINHA_ENVIADA, LOGO_ALPHA, MarcaEnviada } from "@/client/aurora/enviadoVisual";
import { corDaLinha, linhaEscura, linhaPintada, vendidaAAurora } from "@/client/aurora/CompradorDialog";
import { CabecalhoOrdenavel, comparar, type Ordem } from "@/client/ordenacao";

// Compras agrupadas por cliente no período do filtro (05/11/2026): as datas
// juntas, o peso e as gramas somadas por quilate, e o valor total. Recebe as
// linhas já filtradas pela tela (situação, busca, enviado e sem canceladas).
// Com a Dex (aurora), a coluna Enviado diz quantas já foram à Aurora (14/11/2026).

type Compra = Views<"vw_compra">;
type Item = { compra_id: string; teor_id: number; gramas_brutas: number };

type Grupo = {
  chave: string;
  nome: string | null;
  cpf: string | null;
  compras: number;
  datas: string[];
  peso: number;
  valor: number;
  gramas: Map<number, number>;
  semTeor: boolean;
  enviadas: number; // à Aurora
  outras: number; // vendidas a outra empresa (9077)
  pintadas: number; // linhas com cor (Aurora ou empresa com cor, 9082)
  cores: Set<string>;
  comprador: string | null;
};

type ColunaOrdem = "cliente" | "peso" | "valor";
const semAcento = (v: string | null) => (v ?? "").normalize("NFD").replace(/[̀-ͯ]/g, "");

/** Gramas por teor das compras do período. A chave começa com "compra_item": o TeorDialog invalida ao salvar. */
function useItensPeriodo(entidadeId: string | null | undefined, de: string | null | undefined, ate: string | null | undefined) {
  return useQuery({
    queryKey: ["compra_item", "periodo", entidadeId, de, ate],
    enabled: !!entidadeId,
    queryFn: () => fetchAll<Item>((f, t) => {
      let q = supabase
        .from("compra_item")
        .select("compra_id, teor_id, gramas_brutas, compra!inner(entidade_id, data)")
        .eq("compra.entidade_id", entidadeId!);
      if (de && ate) q = q.gte("compra.data", de).lte("compra.data", ate);
      return q.order("compra_id").order("teor_id").range(f, t) as unknown as PromiseLike<{ data: Item[] | null; error: { message: string } | null }>;
    }),
  });
}

export function ComprasPorCliente({ compras, aurora, entidadeId, de, ate, vazio }: {
  compras: Compra[];
  aurora: boolean;
  entidadeId: string | null | undefined;
  de: string | null | undefined;
  ate: string | null | undefined;
  vazio: string;
}) {
  const itens = useItensPeriodo(entidadeId, de, ate);
  // Maior valor primeiro por padrão: ajuda a acompanhar o teto mensal por cliente.
  const [ordem, setOrdem] = useState<Ordem<ColunaOrdem>>({ coluna: "valor", asc: false });
  const teores = useTeoresCompra();
  const teorPorId = new Map((teores.data ?? []).map((t) => [t.id, t]));

  const itensPorCompra = new Map<string, Item[]>();
  for (const i of itens.data ?? []) {
    const lista = itensPorCompra.get(i.compra_id) ?? [];
    lista.push(i);
    itensPorCompra.set(i.compra_id, lista);
  }

  const grupos = new Map<string, Grupo>();
  for (const c of compras) {
    // O CPF/CNPJ é o que diz "mesmo cliente": vem em toda compra, e cliente_id/pessoa_id variam conforme a origem.
    const chave = c.cpf?.replace(/\D/g, "") || c.pessoa_id || c.cliente_id || c.pessoa_nome || c.id!;
    const g: Grupo = grupos.get(chave) ?? { chave, nome: c.pessoa_nome, cpf: c.cpf, compras: 0, datas: [], peso: 0, valor: 0, gramas: new Map(), semTeor: false, enviadas: 0, outras: 0, pintadas: 0, cores: new Set(), comprador: null };
    g.compras += 1;
    if (c.data) g.datas.push(c.data);
    g.peso += c.peso_ouro_g ?? 0; // só o ouro; prata/outros estão nas gramas por teor
    g.valor += c.valor_pago ?? 0;
    // Aurora e outra empresa (9077) contam separado: só a Aurora pinta a linha.
    if (linhaPintada(c)) { g.pintadas += 1; g.cores.add(corDaLinha(c) ?? ""); g.comprador ??= c.comprador; }
    if (vendidaAAurora(c)) g.enviadas += 1;
    else if (c.enviado) g.outras += 1;
    const doItem = itensPorCompra.get(c.id!);
    if (doItem?.length) {
      for (const i of doItem) g.gramas.set(i.teor_id, (g.gramas.get(i.teor_id) ?? 0) + Number(i.gramas_brutas));
    } else {
      g.semTeor = true;
    }
    grupos.set(chave, g);
  }
  const linhas = [...grupos.values()].sort((a, b) =>
    (ordem.coluna === "cliente" ? comparar(semAcento(a.nome), semAcento(b.nome), ordem.asc)
      : ordem.coluna === "peso" ? comparar(a.peso || null, b.peso || null, ordem.asc)
      : comparar(a.valor, b.valor, ordem.asc))
    || comparar(semAcento(a.nome), semAcento(b.nome), true));
  const colunas = aurora ? 7 : 6;

  const composicao = (g: Grupo) =>
    [...g.gramas.entries()]
      .sort(([a], [b]) => (teorPorId.get(a)?.ordem ?? 999) - (teorPorId.get(b)?.ordem ?? 999))
      .map(([id, gramas]) => `${teorPorId.get(id)?.rotulo ?? "?"} ${num(gramas, 1)} g`)
      .join(" · ");

  const carregando = itens.isLoading || teores.isLoading;

  return (
    <Table>
      <TableHeader>
        <TableRow>
          <CabecalhoOrdenavel rotulo="Cliente" coluna="cliente" ordem={ordem} onOrdenar={setOrdem} ascNatural />
          <TableHead className="text-right">Compras</TableHead>
          <TableHead>Datas</TableHead>
          <CabecalhoOrdenavel rotulo="Peso ouro" coluna="peso" ordem={ordem} onOrdenar={setOrdem} className="text-right" direita />
          <TableHead>Teor</TableHead>
          <CabecalhoOrdenavel rotulo="Valor" coluna="valor" ordem={ordem} onOrdenar={setOrdem} className="text-right" direita />
          {aurora && <TableHead>Enviado</TableHead>}
        </TableRow>
      </TableHeader>
      <TableBody>
        {linhas.length === 0 && (
          <TableRow><TableCell colSpan={colunas} className="text-center text-muted-foreground">{vazio}</TableCell></TableRow>
        )}
        {linhas.map((g) => {
          const todas = aurora && g.pintadas > 0 && g.pintadas === g.compras && g.cores.size === 1;
          const cor = todas ? ([...g.cores][0] || null) : null;
          const todasAurora = g.enviadas === g.compras;
          return (
          <TableRow key={g.chave} className={todas ? LINHA_ENVIADA : undefined} style={todas ? estiloEnviada(cor) : undefined}>
            <TableCell>
              <div>{g.nome}</div>
              <div className="text-xs text-muted-foreground">{documento(g.cpf)}</div>
            </TableCell>
            <TableCell className="text-right tabular-nums">{g.compras}</TableCell>
            <TableCell className="text-xs tabular-nums">
              {[...g.datas].sort().map((d) => fmtData(d).slice(0, 5)).join(" · ")}
            </TableCell>
            <TableCell className="whitespace-nowrap text-right tabular-nums">{g.peso > 0 ? `${num(g.peso, 1)} g` : "—"}</TableCell>
            <TableCell className="text-xs">
              {carregando ? (
                <span className="text-muted-foreground">…</span>
              ) : (
                <>
                  {composicao(g)}
                  {g.semTeor && <span className="text-amber-700 dark:text-amber-400">{g.gramas.size ? " · " : ""}pendente</span>}
                </>
              )}
            </TableCell>
            <TableCell className="text-right font-medium tabular-nums">{brl(g.valor)}</TableCell>
            {aurora && (
              <TableCell className="text-xs">
                {todas && !todasAurora ? (
                  <span className="font-medium" title={`${g.compras} compras vendidas para ${g.comprador}`}>
                    {g.comprador}{g.compras > 1 ? ` (${g.compras})` : ""}
                  </span>
                ) : todas ? (
                  <span className="inline-flex items-center gap-1.5 font-medium" title={g.compras === 1 ? "Enviada à Aurora (Alpha Minerals)" : `As ${g.compras} compras enviadas à Aurora (Alpha Minerals)`}>
                    <MarcaEnviada escura={linhaEscura({ enviado: true, comprador_documento: null, comprador_cor: cor })} texto={g.compras === 1 ? "Sim, enviada à Aurora" : `Todas as ${g.compras} enviadas à Aurora`} />
                  </span>
                ) : g.enviadas > 0 ? (
                  <span className="inline-flex items-center gap-1.5 rounded bg-[#2F5D6A] px-1.5 py-0.5 font-medium tabular-nums text-white" title={`${g.enviadas} de ${g.compras} compras enviadas à Aurora`}>
                    <img src={LOGO_ALPHA} alt="" className="h-4 w-auto brightness-0 invert" />
                    {g.enviadas}/{g.compras}
                    <span className="sr-only"> enviadas à Aurora</span>
                  </span>
                ) : g.outras === 0 ? (
                  <span className="text-muted-foreground">Não</span>
                ) : null}
                {g.outras > 0 && (
                  <div className="mt-0.5 whitespace-nowrap text-[11px]">
                    {g.outras === 1 ? "1 vendida a outra empresa" : `${g.outras} vendidas a outra empresa`}
                  </div>
                )}
              </TableCell>
            )}
          </TableRow>
          );
        })}
      </TableBody>
    </Table>
  );
}
