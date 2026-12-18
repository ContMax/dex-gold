// Ouro adicional na remessa (18/12/2026, 9085): ouro sem NF — moedas, ouro
// puro, sobras — lançado à mão com descrição, teor e gramas. Compra de CPF não
// entra aqui: precisa de NF e vai como compra.
//
// O puro usa a pureza do teor (tabela do sistema, calculo-ouro-puro). Prata e
// outros metais só contam gramas, nunca ouro puro. Quem grava é o banco
// (fn_registrar_remessa / fn_remessa_adicionar); a tela só mostra a prévia.

import { useState } from "react";
import { Plus, Trash2 } from "lucide-react";
import { supabase } from "@/integrations/supabase/client";
import { num } from "@/lib/format";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { useTeoresCompra } from "@/client/TeorCompra";
import type { Metal } from "./RemessaAurora";

export type Adicional = {
  /** Sem id: ainda não gravado (passo Validar de Organizar remessa). */
  id?: string;
  descricao: string;
  teor_id: number;
  rotulo: string;
  ouro: boolean;
  gramas: number;
  /** Gramas finas de ouro; 0 para prata/outros. */
  puro: number;
};

/** Gramas do adicional no formato das compras: bruto/puro de ouro, fora = prata/outros. */
export const gramasDosAdicionais = (lista: Adicional[]) =>
  lista.reduce(
    (t, a) => ({
      bruto: t.bruto + (a.ouro ? a.gramas : 0),
      puro: t.puro + a.puro,
      fora: t.fora + (a.ouro ? 0 : a.gramas),
    }),
    { bruto: 0, puro: 0, fora: 0 },
  );

/** "MOEDAS · 22k 58,8 g" */
export const textoAdicional = (a: Adicional) =>
  `${a.descricao} · ${a.rotulo} ${num(a.gramas, 1)} g${a.ouro ? ` · ${num(a.puro, 2)} g puro` : ""}`;

/** Os adicionais gravados das remessas, por remessa. */
export async function buscarAdicionais(remessas: string[]) {
  const mapa = new Map<string, Adicional[]>();
  if (remessas.length === 0) return mapa;
  for (let i = 0; i < remessas.length; i += 150) {
    const { data, error } = await supabase
      .from("remessa_adicional")
      .select("id, remessa_id, descricao, teor_id, gramas_brutas, gramas_finas, teor(rotulo, metal)")
      .in("remessa_id", remessas.slice(i, i + 150))
      .order("criado_em");
    if (error) throw error;
    for (const a of data) {
      const lista = mapa.get(a.remessa_id) ?? [];
      lista.push({
        id: a.id,
        descricao: a.descricao,
        teor_id: a.teor_id,
        rotulo: a.teor?.rotulo ?? "",
        ouro: a.teor?.metal === "ouro",
        gramas: Number(a.gramas_brutas),
        puro: Number(a.gramas_finas ?? 0),
      });
      mapa.set(a.remessa_id, lista);
    }
  }
  return mapa;
}

/** Linha para lançar um adicional: descrição, teor (do metal da remessa) e gramas. */
export function NovoAdicional({ metal, onAdicionar, gravando = false }: {
  metal: Metal;
  /** false = não entrou (o campo fica preenchido para corrigir). */
  onAdicionar: (a: Adicional) => void | boolean | Promise<void | boolean>;
  gravando?: boolean;
}) {
  const teores = useTeoresCompra();
  const [descricao, setDescricao] = useState("");
  const [teorId, setTeorId] = useState("");
  const [gramas, setGramas] = useState("");
  const opcoes = (teores.data ?? []).filter((t) =>
    metal === "ouro" ? t.metal === "ouro" : metal === "outros" ? t.metal !== "ouro" : true);
  const teor = opcoes.find((t) => String(t.id) === teorId);
  const g = Number(gramas.replace(",", "."));
  const ok = descricao.trim() !== "" && !!teor && Number.isFinite(g) && g > 0;
  const ouro = teor?.metal === "ouro";
  const puro = ok && ouro ? g * Number(teor!.pureza) : 0;

  const handleAdicionar = async () => {
    if (!ok) return;
    const entrou = await onAdicionar({
      descricao: descricao.trim().replace(/\s+/g, " "),
      teor_id: teor!.id,
      rotulo: teor!.rotulo,
      ouro,
      gramas: Math.round(g * 1000) / 1000,
      puro,
    });
    if (entrou === false) return;
    setDescricao("");
    setTeorId("");
    setGramas("");
  };

  return (
    <div className="space-y-1.5">
      <div className="grid grid-cols-1 gap-2 sm:grid-cols-[1fr_7.5rem_6rem_auto]">
        <Input value={descricao} onChange={(e) => setDescricao(e.target.value)} placeholder="Descrição (ex.: MOEDAS)" aria-label="Descrição do ouro adicional" />
        <Select value={teorId} onValueChange={setTeorId}>
          <SelectTrigger aria-label="Teor do ouro adicional"><SelectValue placeholder="Teor" /></SelectTrigger>
          <SelectContent>
            {opcoes.map((t) => <SelectItem key={t.id} value={String(t.id)}>{t.rotulo}</SelectItem>)}
          </SelectContent>
        </Select>
        <Input value={gramas} onChange={(e) => setGramas(e.target.value)} inputMode="decimal" placeholder="Gramas" aria-label="Gramas do ouro adicional"
          onKeyDown={(e) => e.key === "Enter" && handleAdicionar()} />
        <Button type="button" variant="outline" onClick={handleAdicionar} disabled={!ok || gravando}>
          <Plus className="mr-1 h-4 w-4" /> Adicionar
        </Button>
      </div>
      {ok && (
        <p className="text-xs text-muted-foreground tabular-nums">
          {ouro ? `${num(g, 1)} g de ${teor!.rotulo} = ${num(puro, 2)} g de ouro puro (pureza ${num(Number(teor!.pureza), 2)})` : `${num(g, 1)} g de ${teor!.rotulo} (não conta no ouro puro)`}
        </p>
      )}
    </div>
  );
}

/** Lista dos adicionais, com remover (quando onRemover é passado). */
export function ListaAdicionais({ lista, onRemover, removendo }: {
  lista: Adicional[];
  onRemover?: (a: Adicional, i: number) => void;
  removendo?: string | null;
}) {
  if (lista.length === 0) return null;
  return (
    <ul className="space-y-0.5">
      {lista.map((a, i) => (
        <li key={a.id ?? i} className="flex items-center gap-2 tabular-nums">
          <span className="min-w-0 flex-1">{textoAdicional(a)}</span>
          {onRemover && (
            <button type="button" className="alvo-toque shrink-0 rounded p-1 text-muted-foreground hover:bg-destructive/10 hover:text-destructive disabled:opacity-50"
              aria-label={`Tirar ${a.descricao}`} disabled={removendo != null && removendo === a.id} onClick={() => onRemover(a, i)}>
              <Trash2 className="size-3.5" aria-hidden />
            </button>
          )}
        </li>
      ))}
    </ul>
  );
}
