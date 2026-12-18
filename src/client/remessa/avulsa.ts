// Remessa avulsa (18/12/2026, 9087): das NFs selecionadas, escolhe-se quanto de
// cada teor vai (ex.: de 20,9 g de 18k vão 10 g). A NF inteira trava: entrou
// numa remessa, não entra em outra. O que foi fica em remessa_compra_item; o
// puro usa a pureza do teor (só ouro). A tela só mostra a prévia; quem grava e
// confere o máximo é o banco (fn_registrar_remessa).

import { supabase } from "@/integrations/supabase/client";
import { num } from "@/lib/format";

export type Tipo = "exportacao" | "avulsa";

/** Um teor de uma NF: quanto a NF tem (max) e quanto vai (gramas). */
export type ItemAvulsa = {
  compra_id: string;
  teor_id: number;
  rotulo: string;
  ouro: boolean;
  pureza: number;
  ordem: number;
  /** Gramas brutas desse teor na NF (0 quando não foi buscado). */
  max: number;
  gramas: number;
  /** Gramas finas de ouro; 0 para prata/outros. */
  puro: number;
};

const LOTE = 150;
const ordenar = (l: ItemAvulsa[]) => l.sort((a, b) => a.ordem - b.ordem);

/** Os teores de cada NF (compra_item somado por teor), com tudo indo. */
export async function teoresDasCompras(ids: string[]) {
  const mapa = new Map<string, ItemAvulsa[]>();
  for (let i = 0; i < ids.length; i += LOTE) {
    const { data, error } = await supabase
      .from("compra_item")
      .select("compra_id, teor_id, gramas_brutas, teor(rotulo, metal, pureza, ordem)")
      .in("compra_id", ids.slice(i, i + LOTE));
    if (error) throw error;
    for (const c of data) {
      const lista = mapa.get(c.compra_id) ?? [];
      const g = Number(c.gramas_brutas);
      const ja = lista.find((x) => x.teor_id === c.teor_id);
      if (ja) {
        ja.max += g;
        ja.gramas = ja.max;
      } else {
        lista.push({
          compra_id: c.compra_id,
          teor_id: c.teor_id,
          rotulo: c.teor?.rotulo ?? "",
          ouro: c.teor?.metal === "ouro",
          pureza: Number(c.teor?.pureza ?? 0),
          ordem: c.teor?.ordem ?? 0,
          max: g,
          gramas: g,
          puro: 0,
        });
      }
      mapa.set(c.compra_id, lista);
    }
  }
  for (const l of mapa.values()) {
    ordenar(l);
    for (const x of l) x.puro = x.ouro ? x.gramas * x.pureza : 0;
  }
  return mapa;
}

/** O que foi de cada NF nas avulsas: remessa → itens. */
export async function itensDasAvulsas(remessas: string[]) {
  const mapa = new Map<string, ItemAvulsa[]>();
  for (let i = 0; i < remessas.length; i += LOTE) {
    const { data, error } = await supabase
      .from("remessa_compra_item")
      .select("remessa_id, compra_id, teor_id, gramas_brutas, gramas_finas, teor(rotulo, metal, pureza, ordem)")
      .in("remessa_id", remessas.slice(i, i + LOTE));
    if (error) throw error;
    for (const c of data) {
      const lista = mapa.get(c.remessa_id) ?? [];
      lista.push({
        compra_id: c.compra_id,
        teor_id: c.teor_id,
        rotulo: c.teor?.rotulo ?? "",
        ouro: c.teor?.metal === "ouro",
        pureza: Number(c.teor?.pureza ?? 0),
        ordem: c.teor?.ordem ?? 0,
        max: 0,
        gramas: Number(c.gramas_brutas),
        puro: Number(c.gramas_finas ?? 0),
      });
      mapa.set(c.remessa_id, lista);
    }
  }
  for (const l of mapa.values()) ordenar(l);
  return mapa;
}

/** Gramas no formato das compras: bruto/puro de ouro, fora = prata/outros. */
export const gramasDosItens = (lista: ItemAvulsa[]) =>
  lista.reduce(
    (t, a) => ({
      bruto: t.bruto + (a.ouro ? a.gramas : 0),
      puro: t.puro + a.puro,
      fora: t.fora + (a.ouro ? 0 : a.gramas),
    }),
    { bruto: 0, puro: 0, fora: 0 },
  );

/** "18k 10,0 de 20,9 g · 12k 5,2 g" */
export const textoItens = (lista: ItemAvulsa[]) =>
  lista
    .map((a) => `${a.rotulo} ${num(a.gramas, 1)}${a.max > 0 && Math.abs(a.max - a.gramas) > 0.0005 ? ` de ${num(a.max, 1)}` : ""} g`)
    .join(" · ");
