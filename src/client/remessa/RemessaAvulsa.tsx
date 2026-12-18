// Remessa avulsa (18/12/2026, 9086): base de validação dentro de Remessas.
// Gramas brutas por teor de ouro → ouro puro pela tabela do sistema
// (calculo-ouro-puro), gravada com um nome. Não toca em compra, "Enviado",
// numeração de remessa, ZIP nem Aurora. O total na tela é a prévia ao vivo;
// o valor gravado vem do banco (remessa_avulsa_item.gramas_finas).

import { useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { ArrowLeft, Loader2, Plus, Trash2 } from "lucide-react";
import { toast } from "sonner";
import { supabase } from "@/integrations/supabase/client";
import { useAuth } from "@/hooks/useAuth";
import { queryClient } from "@/lib/queryClient";
import { num } from "@/lib/format";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { lerGramas, useTeoresCompra } from "@/client/TeorCompra";

type Item = { teor_id: number; gramas_brutas: number; gramas_finas: number };
type Avulsa = { id: string; nome: string; observacao: string | null; criado_em: string; atualizado_em: string; itens: Item[] };

const chave = (entidadeId: string) => ["remessas", "avulsas", entidadeId];

const totais = (itens: Item[]) =>
  itens.reduce((t, i) => ({ bruto: t.bruto + i.gramas_brutas, puro: t.puro + i.gramas_finas }), { bruto: 0, puro: 0 });

const quando = (iso: string) => new Date(iso).toLocaleDateString("pt-BR");

export function AbaAvulsas({ entidadeId }: { entidadeId: string }) {
  const { somenteLeitura } = useAuth();
  // null = lista; "nova" = formulário vazio; Avulsa = abrir uma gravada.
  const [aberta, setAberta] = useState<Avulsa | "nova" | null>(null);
  const avulsas = useQuery({
    queryKey: chave(entidadeId),
    enabled: !!entidadeId,
    queryFn: async () => {
      const { data, error } = await supabase
        .from("remessa_avulsa")
        .select("id, nome, observacao, criado_em, atualizado_em, remessa_avulsa_item(teor_id, gramas_brutas, gramas_finas)")
        .eq("entidade_id", entidadeId)
        .order("criado_em", { ascending: false });
      if (error) throw error;
      return data.map((a): Avulsa => ({
        id: a.id,
        nome: a.nome,
        observacao: a.observacao,
        criado_em: a.criado_em,
        atualizado_em: a.atualizado_em,
        itens: a.remessa_avulsa_item.map((i) => ({
          teor_id: i.teor_id,
          gramas_brutas: Number(i.gramas_brutas),
          gramas_finas: Number(i.gramas_finas ?? 0),
        })),
      }));
    },
  });

  if (aberta) {
    return (
      <FormAvulsa
        key={aberta === "nova" ? "nova" : aberta.id}
        entidadeId={entidadeId}
        avulsa={aberta === "nova" ? null : aberta}
        somenteLeitura={somenteLeitura}
        onVoltar={() => setAberta(null)}
      />
    );
  }

  return (
    <div className="space-y-3">
      <div className="flex justify-end">
        {!somenteLeitura && (
          <Button size="sm" onClick={() => setAberta("nova")}>
            <Plus className="mr-1 h-4 w-4" /> Nova avulsa
          </Button>
        )}
      </div>
      {avulsas.isLoading ? (
        <p className="text-sm text-muted-foreground">Carregando…</p>
      ) : avulsas.isError ? (
        <p className="text-sm text-destructive">{(avulsas.error as Error).message}</p>
      ) : !avulsas.data?.length ? (
        <p className="text-sm text-muted-foreground">Nenhuma avulsa ainda.</p>
      ) : (
        <ul className="divide-y rounded-md border">
          {avulsas.data.map((a) => {
            const t = totais(a.itens);
            return (
              <li key={a.id}>
                <button
                  type="button"
                  className="flex w-full items-center gap-2 px-3 py-2 text-left text-sm hover:bg-muted/50"
                  onClick={() => setAberta(a)}
                >
                  <span className="min-w-0 flex-1">
                    <b className="block truncate">{a.nome}</b>
                    <span className="block text-xs text-muted-foreground">
                      {quando(a.criado_em)}
                      {quando(a.atualizado_em) !== quando(a.criado_em) && ` · alterada ${quando(a.atualizado_em)}`}
                    </span>
                  </span>
                  <span className="shrink-0 text-right tabular-nums">
                    <b>{num(t.puro, 3)} g puro</b>
                    <span className="block text-xs text-muted-foreground">{num(t.bruto, 2)} g bruto</span>
                  </span>
                </button>
              </li>
            );
          })}
        </ul>
      )}
    </div>
  );
}

function FormAvulsa({ entidadeId, avulsa, somenteLeitura, onVoltar }: {
  entidadeId: string;
  avulsa: Avulsa | null;
  somenteLeitura: boolean;
  onVoltar: () => void;
}) {
  const teores = useTeoresCompra();
  const ouro = (teores.data ?? []).filter((t) => t.metal === "ouro");
  const [nome, setNome] = useState(avulsa?.nome ?? "");
  const [gramas, setGramas] = useState<Record<number, string>>(() =>
    Object.fromEntries((avulsa?.itens ?? []).map((i) => [i.teor_id, String(i.gramas_brutas).replace(".", ",")])));
  const [gravando, setGravando] = useState(false);
  const [confirmarExcluir, setConfirmarExcluir] = useState(false);

  const linhas = ouro.map((t) => {
    const g = lerGramas(gramas[t.id] ?? "");
    return { teor: t, g, puro: g * Number(t.pureza) };
  });
  const bruto = linhas.reduce((s, l) => s + l.g, 0);
  const puro = linhas.reduce((s, l) => s + l.puro, 0);
  const podeSalvar = !somenteLeitura && nome.trim() !== "" && bruto > 0 && !gravando;

  const handleSalvar = async () => {
    if (!podeSalvar) return;
    setGravando(true);
    const { error } = await supabase.rpc("fn_salvar_remessa_avulsa", {
      // Nova = p_id null (o tipo gerado não marca o parâmetro como opcional).
      p_id: avulsa?.id ?? (null as unknown as string),
      p_entidade: entidadeId,
      p_nome: nome,
      p_itens: linhas.filter((l) => l.g > 0).map((l) => ({ teor_id: l.teor.id, gramas: l.g })),
    });
    setGravando(false);
    if (error) {
      toast.error(error.message);
      return;
    }
    toast.success(`Avulsa "${nome.trim()}" salva: ${num(puro, 3)} g de ouro puro.`);
    queryClient.invalidateQueries({ queryKey: chave(entidadeId) });
    onVoltar();
  };

  const handleExcluir = async () => {
    if (!avulsa) return;
    if (!confirmarExcluir) {
      setConfirmarExcluir(true);
      return;
    }
    setGravando(true);
    const { error } = await supabase.rpc("fn_excluir_remessa_avulsa", { p_id: avulsa.id });
    setGravando(false);
    if (error) {
      toast.error(error.message);
      return;
    }
    toast.success(`Avulsa "${avulsa.nome}" excluída.`);
    queryClient.invalidateQueries({ queryKey: chave(entidadeId) });
    onVoltar();
  };

  // Uma coluna só, centralizada, da largura da grade de teores: o Nome fica alinhado com ela.
  return (
    <div className="mx-auto w-fit max-w-full space-y-3">
      <button type="button" onClick={onVoltar} className="alvo-toque inline-flex items-center gap-1 text-sm text-muted-foreground hover:text-foreground">
        <ArrowLeft className="size-4" aria-hidden /> Voltar às avulsas
      </button>
      <div>
        <div className="space-y-1">
          <Label htmlFor="avulsa-nome">Nome</Label>
          <Input id="avulsa-nome" value={nome} onChange={(e) => setNome(e.target.value)} placeholder="Ex.: Levantamento fábrica" disabled={somenteLeitura} />
        </div>
      </div>

      {teores.isLoading ? (
        <p className="text-sm text-muted-foreground">Carregando teores…</p>
      ) : (
        <div className="rounded-md border text-sm">
          <div className="grid grid-cols-[5rem_9rem_8rem] items-center gap-3 border-b bg-muted/40 px-4 py-1.5 text-xs font-medium text-muted-foreground">
            <span>Teor</span>
            <span>Gramas brutas</span>
            <span className="text-right">Ouro puro</span>
          </div>
          {linhas.map(({ teor, g, puro: p }) => (
            <div key={teor.id} className="grid grid-cols-[5rem_9rem_8rem] items-center gap-3 border-b px-4 py-1.5 last:border-b-0">
              <b>{teor.rotulo}</b>
              <Input
                value={gramas[teor.id] ?? ""}
                onChange={(e) => setGramas((v) => ({ ...v, [teor.id]: e.target.value }))}
                inputMode="decimal"
                placeholder="0"
                aria-label={`Gramas de ${teor.rotulo}`}
                disabled={somenteLeitura}
                className="h-9 tabular-nums"
              />
              <span className="text-right tabular-nums">{g > 0 ? `${num(p, 3)} g` : "—"}</span>
            </div>
          ))}
          <div className="grid grid-cols-[5rem_9rem_8rem] items-center gap-3 border-t-2 bg-muted/40 px-4 py-2 font-semibold tabular-nums">
            <span>Total</span>
            <span>{num(bruto, 2)} g</span>
            <span className="text-right">{num(puro, 3)} g</span>
          </div>
        </div>
      )}

      {!somenteLeitura && (
        <div className="flex flex-wrap items-center gap-2">
          <Button onClick={handleSalvar} disabled={!podeSalvar}>
            {gravando && <Loader2 className="mr-2 h-4 w-4 animate-spin" />}
            Salvar
          </Button>
          {avulsa && (
            <Button variant={confirmarExcluir ? "destructive" : "outline"} onClick={handleExcluir} disabled={gravando}>
              <Trash2 className="mr-1 h-4 w-4" />
              {confirmarExcluir ? "Toque de novo para excluir" : "Excluir"}
            </Button>
          )}
          {nome.trim() === "" && bruto > 0 && <span className="text-xs text-muted-foreground">Dê um nome para salvar.</span>}
        </div>
      )}
    </div>
  );
}
