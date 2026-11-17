import { useEffect, useMemo, useRef, useState } from "react";
import { useMutation, useQuery } from "@tanstack/react-query";
import { toast } from "sonner";
import { supabase } from "@/integrations/supabase/client";
import { useContas } from "@/hooks/useCadastros";
import { useAuth } from "@/hooks/useAuth";
import { useImportarExtrato } from "@/lib/useImportarExtrato";
import { invalidarFinanceiro, queryClient } from "@/lib/queryClient";
import { brl, data as fmtData } from "@/lib/format";
import { cn } from "@/lib/utils";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { useCategoriasPf } from "@/client/pf/dados";

// Linhas do extrato ainda sem lançamento, com a categoria sugerida pela regra
// (fn_categorizar_extrato, 9059). O operador confere e lança em lote: cada linha
// vira lançamento + baixa + conciliação (fn_lancar_pelo_extrato). Se a linha bate
// com uma conta fixa em aberto, a escolha padrão é baixar essa conta.

// Escolha por linha: "fixa:<id>", "conc" (sugestão de conciliação) ou o id da categoria.
type Escolha = { valor: string; marcada: boolean; regra: string | null };

const FIXA = "fixa:";
// "Ignorar" (17/11/2026): a linha não é gasto nem entrada. O caso de sempre é a
// fatura do cartão: as compras entram pela fatura importada na conta do cartão, e
// o pagamento dela no banco (ou o "pagamento recebido" na fatura) contaria duas vezes.
const IGNORAR = "ignorar";
const ehFatura = (texto: string | null) => /fatura|pagamento recebido/i.test(texto ?? "");

/** Nome de quem está do outro lado, tirado do texto do banco — o padrão da regra. */
export function nomeDoExtrato(texto: string | null) {
  if (!texto) return "";
  return texto
    .replace(/^Transfer[eê]ncia (enviada|recebida) pelo Pix\s*-?\s*/i, "")
    .replace(/^Pagamento de boleto efetuado\s*-?\s*/i, "")
    .replace(/^Compra no d[eé]bito via NuPay\s*-?\s*/i, "")
    .replace(/^D[eé]bito autom[aá]tico\s*-?\s*/i, "")
    .split(/\s+-\s+[•.\d]/)[0]
    .trim()
    .slice(0, 60);
}

export function ClassificarExtrato({ entidadeId }: { entidadeId: string }) {
  const contas = useContas(entidadeId);
  const { userId } = useAuth();
  const { folhas } = useCategoriasPf();
  const [contaId, setContaId] = useState("");
  const arquivoRef = useRef<HTMLInputElement>(null);

  // Quantas linhas pendentes cada conta tem: abre na que tem mais.
  const pendentes = useQuery({
    queryKey: ["conciliacao", "pf-pendentes", entidadeId],
    enabled: !!entidadeId,
    queryFn: async () => {
      const { data, error } = await supabase.from("vw_extrato_pendente").select("conta_id").eq("entidade_id", entidadeId).limit(5000);
      if (error) throw error;
      const n: Record<string, number> = {};
      for (const l of data) if (l.conta_id) n[l.conta_id] = (n[l.conta_id] ?? 0) + 1;
      return n;
    },
  });
  const porPendencia = [...(contas.data ?? [])].sort((a, b) => (pendentes.data?.[b.id] ?? 0) - (pendentes.data?.[a.id] ?? 0));
  const conta = contaId || porPendencia[0]?.id || "";
  const importar = useImportarExtrato(contas.data?.find((c) => c.id === conta), userId);

  const linhas = useQuery({
    queryKey: ["conciliacao", "pf-classificar", conta],
    enabled: !!conta,
    queryFn: async () => {
      const { data, error } = await supabase.rpc("fn_categorizar_extrato", { p_conta: conta });
      if (error) throw error;
      return data;
    },
  });

  const naoIdentificado = folhas.find((c) => c.codigo === "7.99")?.id ?? "";
  const outrasEntradas = folhas.find((c) => c.codigo === "6.9")?.id ?? "";

  // Escolha inicial: conciliação certa > conta fixa > pagamento de fatura (ignorar)
  // > regra > não identificado. Só vem marcada a linha que o sistema reconheceu.
  const iniciais = useMemo(() => {
    const m: Record<string, Escolha> = {};
    for (const l of linhas.data ?? []) {
      const fatura = !l.sugestao_tipo && !l.fixa_id && ehFatura(l.texto);
      const valor = l.sugestao_tipo ? "conc"
        : l.fixa_id ? FIXA + l.fixa_id
        : fatura ? IGNORAR
        : l.categoria_id ?? (l.natureza === "pagar" ? naoIdentificado : outrasEntradas);
      const marcada = (l.sugestao_tipo != null && l.sugestao_confianca === "certa") || !!l.fixa_id || fatura || !!l.categoria_id;
      m[l.extrato_item_id] = { valor, marcada, regra: null };
    }
    return m;
  }, [linhas.data, naoIdentificado, outrasEntradas]);

  const [escolhas, setEscolhas] = useState<Record<string, Escolha>>({});
  useEffect(() => setEscolhas(iniciais), [iniciais]);

  const lista = linhas.data ?? [];
  const marcadas = lista.filter((l) => escolhas[l.extrato_item_id]?.marcada);
  const mudar = (id: string, p: Partial<Escolha>) => setEscolhas((s) => ({ ...s, [id]: { ...s[id], ...p } }));
  const todasMarcadas = lista.length > 0 && marcadas.length === lista.length;

  const lancar = useMutation({
    mutationFn: async () => {
      const itens: { extrato_item_id: string; categoria_id?: string; lancamento_id?: string; regra?: string }[] = [];
      let n = 0;
      for (const l of marcadas) {
        const e = escolhas[l.extrato_item_id];
        if (e.valor === IGNORAR) {
          const motivo = ehFatura(l.texto) ? "Pagamento de fatura do cartão" : "Ignorada em A classificar (não é gasto nem entrada)";
          const { error } = await supabase.from("extrato_item").update({ ignorado: true, ignorado_motivo: motivo }).eq("id", l.extrato_item_id);
          if (error) throw new Error(`${fmtData(l.data)} ${brl(l.valor)}: ${error.message}`);
          n++;
        } else if (e.valor === "conc") {
          // Sugestão de conciliação: as RPCs da 9034, como na tela de Conciliação.
          const { error } = l.sugestao_tipo === "baixa"
            ? await supabase.rpc("fn_conciliar_extrato", { p_extrato: l.extrato_item_id, p_baixas: l.sugestao_ids ?? [] })
            : await supabase.rpc("fn_baixar_pelo_extrato", { p_extrato: l.extrato_item_id, p_lancamentos: l.sugestao_ids ?? [] });
          if (error) throw new Error(`${fmtData(l.data)} ${brl(l.valor)}: ${error.message}`);
          n++;
        } else if (e.valor.startsWith(FIXA)) {
          itens.push({ extrato_item_id: l.extrato_item_id, lancamento_id: e.valor.slice(FIXA.length) });
        } else {
          itens.push({ extrato_item_id: l.extrato_item_id, categoria_id: e.valor, ...(e.regra?.trim() ? { regra: e.regra.trim() } : {}) });
        }
      }
      if (itens.length > 0) {
        const { data, error } = await supabase.rpc("fn_lancar_pelo_extrato", { p_itens: itens });
        if (error) throw error;
        n += data ?? 0;
      }
      return n;
    },
    onSuccess: (n) => {
      toast.success(`${n} ${n === 1 ? "linha resolvida" : "linhas resolvidas"}.`);
      invalidarFinanceiro();
      queryClient.invalidateQueries({ queryKey: ["pf"] });
    },
    onError: (e: Error) => {
      toast.error(e.message);
      // Parte pode ter sido gravada (as conciliações vão uma a uma): recarrega.
      invalidarFinanceiro();
    },
  });

  if (contas.data && contas.data.length === 0) {
    return <p className="rounded-lg border bg-background p-6 text-sm text-muted-foreground">Nenhuma conta cadastrada para esta pessoa. Cadastre a conta do banco e o cartão em Cadastros → Contas bancárias.</p>;
  }

  return (
    <section className="rounded-lg border bg-background shadow-sm">
      <div className="flex flex-wrap items-end justify-between gap-3 border-b px-6 py-4">
        <div>
          <h2 className="text-lg font-semibold">A classificar</h2>
          <p className="mt-1 text-sm text-muted-foreground">
            Linhas do extrato e da fatura ainda sem lançamento. Confira a categoria e lance; o que o sistema reconheceu já vem marcado.
          </p>
          <p className="mt-1 max-w-2xl text-xs text-muted-foreground">
            Cartão de crédito: cadastre o cartão como uma conta (Cadastros → Contas bancárias, ex.: “Cartão Nubank”), escolha-o aqui e
            importe a fatura .ofx. Cada compra vira um gasto; o pagamento da fatura no banco vem como “Ignorar”, para não contar duas vezes.
          </p>
        </div>
        <div className="flex flex-wrap items-end gap-2">
          <Select value={conta} onValueChange={setContaId}>
            <SelectTrigger className="w-64" aria-label="Conta"><SelectValue placeholder="Conta" /></SelectTrigger>
            <SelectContent>{porPendencia.map((c) => <SelectItem key={c.id} value={c.id}>{c.nome} · {pendentes.data?.[c.id] ?? 0}</SelectItem>)}</SelectContent>
          </Select>
          <input ref={arquivoRef} type="file" accept=".ofx,.OFX" className="hidden"
            onChange={(e) => { const f = e.target.files?.[0]; if (f) importar.mutate(f); e.target.value = ""; }} />
          <Button variant="outline" disabled={!conta || importar.isPending} onClick={() => arquivoRef.current?.click()}>
            {importar.isPending ? "Importando…" : "Importar extrato ou fatura (.ofx)"}
          </Button>
        </div>
      </div>

      {linhas.isError ? (
        <p role="alert" className="p-6 text-sm text-destructive">{(linhas.error as Error).message}</p>
      ) : linhas.isLoading ? (
        <div className="m-6 h-40 animate-pulse rounded-md bg-muted motion-reduce:animate-none" />
      ) : lista.length === 0 ? (
        <p className="p-6 text-center text-sm text-muted-foreground">Nada a classificar nesta conta.</p>
      ) : (
        <>
          <div className="overflow-x-auto">
            <table className="w-full text-sm">
              <thead>
                <tr className="border-b text-left text-muted-foreground">
                  <th className="w-10 py-2 pl-6">
                    <input type="checkbox" aria-label="Marcar todas" checked={todasMarcadas}
                      onChange={(ev) => setEscolhas((s) => Object.fromEntries(Object.entries(s).map(([k, v]) => [k, { ...v, marcada: ev.target.checked }])))} />
                  </th>
                  <th className="px-3 py-2 font-medium">Data</th>
                  <th className="px-3 py-2 font-medium">No extrato</th>
                  <th className="px-3 py-2 text-right font-medium">Valor</th>
                  <th className="px-3 py-2 font-medium">Vai para</th>
                  <th className="py-2 pl-3 pr-6 font-medium">Lembrar</th>
                </tr>
              </thead>
              <tbody>
                {lista.map((l) => {
                  const e = escolhas[l.extrato_item_id];
                  if (!e) return null;
                  const opcoes = folhas.filter((c) => c.natureza === l.natureza);
                  const ehCategoria = e.valor !== "conc" && e.valor !== IGNORAR && !e.valor.startsWith(FIXA);
                  const semRegra = ehCategoria && (e.valor === naoIdentificado || e.valor === outrasEntradas);
                  return (
                    <tr key={l.extrato_item_id} className={cn("border-b align-top", !e.marcada && "text-muted-foreground")}>
                      <td className="py-2 pl-6">
                        <input type="checkbox" aria-label="Lançar esta linha" checked={e.marcada}
                          onChange={(ev) => mudar(l.extrato_item_id, { marcada: ev.target.checked })} />
                      </td>
                      <td className="whitespace-nowrap px-3 py-2 tabular-nums">{fmtData(l.data)}</td>
                      <td className="max-w-[22rem] px-3 py-2"><span className="line-clamp-2" title={l.texto ?? undefined}>{l.texto ?? "—"}</span></td>
                      <td className={cn("whitespace-nowrap px-3 py-2 text-right font-medium tabular-nums", l.valor > 0 && "text-emerald-700")}>
                        {brl(l.valor)}
                      </td>
                      <td className="px-3 py-2">
                        <Select value={e.valor} onValueChange={(v) => mudar(l.extrato_item_id, { valor: v, marcada: true })}>
                          <SelectTrigger className={cn("h-8 w-56", semRegra && "border-amber-300")}><SelectValue /></SelectTrigger>
                          <SelectContent>
                            {l.sugestao_tipo && <SelectItem value="conc">Conciliar: {l.sugestao_texto}</SelectItem>}
                            {l.fixa_id && <SelectItem value={FIXA + l.fixa_id}>Conta fixa: {l.fixa_descricao}</SelectItem>}
                            {opcoes.map((c) => <SelectItem key={c.id} value={c.id}>{c.nome}</SelectItem>)}
                            <SelectItem value={IGNORAR}>Ignorar (não é gasto, ex.: fatura)</SelectItem>
                          </SelectContent>
                        </Select>
                      </td>
                      <td className="py-2 pl-3 pr-6">
                        {ehCategoria && !semRegra && e.valor !== l.categoria_id && (
                          e.regra == null ? (
                            <Button size="sm" variant="ghost" className="h-8 px-2 text-xs" onClick={() => mudar(l.extrato_item_id, { regra: nomeDoExtrato(l.texto) })}>
                              Sempre assim
                            </Button>
                          ) : (
                            <Input className="h-8 w-48 text-xs" value={e.regra} aria-label="Trecho do extrato que vira regra"
                              onChange={(ev) => mudar(l.extrato_item_id, { regra: ev.target.value })}
                              title="Quando o extrato tiver este trecho, a categoria já vem sugerida. Apague para não criar a regra." />
                          )
                        )}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
          <div className="flex flex-wrap items-center justify-between gap-3 px-6 py-4">
            <p className="text-sm text-muted-foreground">
              {marcadas.length} de {lista.length} marcadas · {brl(marcadas.reduce((s, l) => s + Math.abs(l.valor), 0))}
            </p>
            <Button disabled={marcadas.length === 0 || lancar.isPending} onClick={() => lancar.mutate()}>
              {lancar.isPending ? "Lançando…" : `Lançar ${marcadas.length} ${marcadas.length === 1 ? "linha" : "linhas"}`}
            </Button>
          </div>
        </>
      )}
    </section>
  );
}
