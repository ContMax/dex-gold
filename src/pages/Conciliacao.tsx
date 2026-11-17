import { useRef, useState } from "react";
import { useMutation, useQuery } from "@tanstack/react-query";
import { toast } from "sonner";
import { supabase, type Views } from "@/integrations/supabase/client";
import { fetchAll } from "@/lib/fetchAll";
import { contaConfere, lerOfx, type OfxDescartada } from "@/lib/ofx";
import { useEntidade } from "@/hooks/useEntidade";
import { useAuth } from "@/hooks/useAuth";
import { useContas } from "@/hooks/useCadastros";
import { invalidarFinanceiro } from "@/lib/queryClient";
import { brl, data as fmtData } from "@/lib/format";
import { cn } from "@/lib/utils";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Button } from "@/components/ui/button";
import { Textarea } from "@/components/ui/textarea";
import { Dialog, DialogContent, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Wrench } from "lucide-react";
import { SugestoesExtrato } from "@/components/SugestoesExtrato";

const resumoDescartadas = (linhas: OfxDescartada[]) =>
  linhas.slice(0, 5).map((d) => `${d.data ?? "sem data"} ${d.valor ?? "sem valor"}, ${d.motivo}`).join("; ") + (linhas.length > 5 ? "; …" : "");

type Extrato = Views<"vw_extrato_pendente">;
type Baixa = Views<"vw_baixa_pendente">;

// Conciliação em pausa (17/11/2026), como Relatórios: a página mostra só o aviso,
// para todos. A tela fica em ConciliacaoCompleta, pronta para voltar trocando o
// default export.
export default function Conciliacao() {
  return (
    <div className="space-y-4">
      <h1 className="titulo-pagina">Conciliação</h1>
      <div className="flex flex-col items-center gap-3 rounded-md border bg-background px-6 py-16 text-center">
        <Wrench className="size-8 text-muted-foreground" aria-hidden />
        <p className="text-lg font-medium">Página em desenvolvimento / atualização</p>
        <p className="max-w-md text-sm text-muted-foreground">
          A conciliação está sendo refeita e volta em breve. Enquanto isso, os números do dia a dia estão no Painel,
          em Pagar / Receber e em Compras.
        </p>
      </div>
    </div>
  );
}

export function ConciliacaoCompleta() {
  const { entidadeId } = useEntidade();
  const { userId } = useAuth();
  const contas = useContas(entidadeId);
  const [contaSel, setContaSel] = useState("");
  const contaId = contaSel || contas.data?.[0]?.id || "";
  const [ignorar, setIgnorar] = useState<Extrato | null>(null);
  const [motivo, setMotivo] = useState("");
  const fileRef = useRef<HTMLInputElement>(null);

  const saldo = useQuery({
    queryKey: ["saldo_conta", contaId],
    enabled: !!contaId,
    queryFn: async () => {
      const { data, error } = await supabase.from("vw_saldo_conta").select("*").eq("conta_id", contaId).maybeSingle();
      if (error) throw error;
      return data;
    },
  });

  const extrato = useQuery({
    queryKey: ["conciliacao", "extrato", contaId],
    enabled: !!contaId,
    queryFn: () => fetchAll<Extrato>((f, t) => supabase.from("vw_extrato_pendente").select("*").eq("conta_id", contaId).order("data").order("extrato_item_id").range(f, t)),
  });

  const baixas = useQuery({
    queryKey: ["conciliacao", "baixas", contaId],
    enabled: !!contaId,
    queryFn: () => fetchAll<Baixa>((f, t) => supabase.from("vw_baixa_pendente").select("*").eq("conta_id", contaId).order("data").order("baixa_id").range(f, t)),
  });

  const limpar = () => invalidarFinanceiro();
  const erro = (e: Error) => toast.error(e.message);

  // Datas de todas as linhas já importadas (pendentes ou não): até quando veio e que meses faltam.
  const cobertura = useQuery({
    queryKey: ["conciliacao", "cobertura", contaId],
    enabled: !!contaId,
    queryFn: async () => {
      const linhas = await fetchAll<{ data: string; id: string }>((f, t) =>
        supabase.from("extrato_item").select("data, id").eq("conta_id", contaId).order("data").order("id").range(f, t));
      return {
        primeiro: linhas[0]?.data ?? null,
        ultimo: linhas[linhas.length - 1]?.data ?? null,
        meses: new Set(linhas.map((l) => l.data.slice(0, 7))),
      };
    },
  });

  const ignorarLinha = useMutation({
    mutationFn: async () => {
      const { error } = await supabase.from("extrato_item").update({ ignorado: true, ignorado_motivo: motivo }).eq("id", ignorar!.extrato_item_id!);
      if (error) throw error;
    },
    onSuccess: () => { toast.success("Linha ignorada."); setIgnorar(null); setMotivo(""); limpar(); },
    onError: erro,
  });

  const importar = useMutation({
    mutationFn: async (arquivo: File) => {
      const ofx = await lerOfx(arquivo);
      // Arquivo de outra conta não entra: recusa antes de gravar qualquer linha.
      const conta = contas.data?.find((c) => c.id === contaId);
      if (conta && !contaConfere(conta.numero, ofx.conta)) {
        const banco = ofx.conta.banco ? ` (banco ${ofx.conta.banco})` : "";
        throw new Error(`Este arquivo é da conta ${ofx.conta.numero}${banco}; a conta escolhida é ${conta.nome}. Escolha a conta certa no seletor e importe de novo.`);
      }
      if (ofx.transacoes.length === 0) {
        throw new Error(ofx.descartadas.length
          ? `Nenhuma transação legível: ${ofx.descartadas.length} linha(s) ignorada(s) (${resumoDescartadas(ofx.descartadas)}).`
          : "Nenhuma transação encontrada no arquivo.");
      }

      // Mesmo arquivo de novo: reaproveita a importação em vez de duplicar.
      let importacaoId: string;
      const existente = await supabase.from("importacao_extrato").select("id").eq("conta_id", contaId).eq("hash_sha256", ofx.hash).maybeSingle();
      if (existente.error) throw existente.error;
      if (existente.data) {
        importacaoId = existente.data.id;
      } else {
        const { data, error } = await supabase.from("importacao_extrato").insert({
          conta_id: contaId, arquivo_nome: arquivo.name, hash_sha256: ofx.hash,
          periodo_ini: ofx.periodoIni, periodo_fim: ofx.periodoFim, linhas: ofx.transacoes.length, importado_por: userId,
        }).select("id").single();
        if (error) throw error;
        importacaoId = data.id;
      }

      // O índice único (conta_id, fitid) é o que permite reimportar sem duplicar.
      const { data: novas, error } = await supabase
        .from("extrato_item")
        .upsert(
          ofx.transacoes.map((t) => ({ conta_id: contaId, importacao_id: importacaoId, fitid: t.fitid, data: t.data, valor: t.valor, descricao: t.descricao, memo: t.memo })),
          { onConflict: "conta_id,fitid", ignoreDuplicates: true },
        )
        .select("id");
      if (error) throw error;
      const contagem = await supabase.from("importacao_extrato").update({ linhas_novas: novas.length }).eq("id", importacaoId);
      if (contagem.error) throw contagem.error;
      return { total: ofx.transacoes.length, novas: novas.length, descartadas: ofx.descartadas };
    },
    onSuccess: ({ total, novas, descartadas }) => {
      if (descartadas.length) {
        // Não pode passar batido: a linha ignorada não entrou no extrato.
        toast.warning(`${total} linha(s) lida(s), ${novas} nova(s). ${descartadas.length} linha(s) do arquivo ignorada(s): ${resumoDescartadas(descartadas)}.`, { duration: 15000 });
      } else {
        toast.success(`${total} linha(s) no arquivo, ${novas} nova(s).`);
      }
      limpar();
    },
    onError: erro,
  });

  const s = saldo.data;

  // Sem corte de período (13/11/2026): as linhas pendentes são poucas, e o filtro
  // escondia as de agosto atrás de "76 linhas fora do período".
  const extratoTodo = extrato.data ?? [];

  // Até quando o extrato foi importado e que meses faltam (13/11/2026: o da Dex
  // parava em 31/08 e as compras de set–nov pareciam "sem extrato" sem explicação).
  const cob = cobertura.data;
  const faltam = cob ? mesesFaltando(cob.meses, cob.primeiro) : [];
  const pendentesBanco = baixas.data ?? [];
  const porMes = agruparPorMes(pendentesBanco);

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-end gap-3">
        <div className="mr-auto">
          <h1 className="titulo-pagina">Conciliação bancária</h1>
          <p className="text-sm text-muted-foreground">Confere se cada movimento do extrato do banco está registrado no sistema.</p>
        </div>
        <Select value={contaId} onValueChange={setContaSel}>
          <SelectTrigger className="w-full sm:w-72" aria-label="Conta"><SelectValue placeholder="Conta" /></SelectTrigger>
          <SelectContent>{(contas.data ?? []).map((c) => <SelectItem key={c.id} value={c.id}>{c.nome} · {c.banco}</SelectItem>)}</SelectContent>
        </Select>
      </div>

      {/* Extrato: até quando veio, o que falta, e o botão para trazer. */}
      <div className={cn("flex flex-wrap items-center gap-x-4 gap-y-2 rounded-md border px-4 py-3 text-sm",
        faltam.length ? "border-amber-200 bg-amber-50 text-amber-900 dark:border-amber-900 dark:bg-amber-950 dark:text-amber-200" : "bg-background")}>
        <span className="mr-auto">
          {!cob?.primeiro ? "Nenhum extrato importado nesta conta ainda."
            : <>Extrato importado de <b>{fmtData(cob.primeiro)}</b> a <b>{fmtData(cob.ultimo)}</b>
              {faltam.length > 0 && <> · falta{faltam.length > 1 ? "m" : ""} <b>{faltam.join(", ")}</b></>}.</>}
        </span>
        <input ref={fileRef} type="file" accept=".ofx,.OFX" className="hidden" onChange={(e) => { const f = e.target.files?.[0]; if (f) importar.mutate(f); e.target.value = ""; }} />
        <Button variant={faltam.length || !cob?.primeiro ? "default" : "outline"} disabled={!contaId || importar.isPending} onClick={() => fileRef.current?.click()}>
          {importar.isPending ? "Importando…" : "Importar OFX do banco"}
        </Button>
      </div>

      {/* Saldo do banco e do sistema NA MESMA DATA (a do último extrato): comparar o
          sistema de hoje com o banco de agosto dava uma diferença sem sentido. */}
      <div className="rounded-md border bg-background px-4 py-3 text-sm">
        {s?.ultimo_extrato ? (() => {
          const dif = Math.round(((s.saldo_extrato ?? 0) - (s.saldo_sistema_no_extrato ?? 0)) * 100) / 100;
          return (
            <>
              <div className="flex flex-wrap items-baseline gap-x-6 gap-y-1">
                <span className="font-medium">Em {fmtData(s.ultimo_extrato)}</span>
                <span className="text-muted-foreground">Banco <b className="text-base text-foreground tabular-nums">{brl(s.saldo_extrato)}</b></span>
                <span className="text-muted-foreground">Sistema <b className="text-base text-foreground tabular-nums">{brl(s.saldo_sistema_no_extrato)}</b></span>
                <span className={cn("rounded px-2 py-0.5", dif !== 0 ? "bg-amber-50 text-amber-800 dark:bg-amber-950 dark:text-amber-300" : "text-emerald-700 dark:text-emerald-400")}>
                  {dif === 0 ? "Batem" : <>Diferença <b className="text-base tabular-nums">{brl(dif)}</b></>}
                </span>
              </div>
              <p className="mt-1 text-xs text-muted-foreground">
                Banco = o saldo que o extrato mostra no último dia importado. Sistema = o que foi lançado nesta conta até esse dia.
                {dif !== 0 && " A diferença fecha conforme as linhas abaixo forem confirmadas ou lançadas."}
              </p>
            </>
          );
        })() : (
          <span className="text-muted-foreground">Saldo no sistema hoje <b className="text-base text-foreground tabular-nums">{brl(s?.saldo_sistema)}</b> · sem extrato para comparar.</span>
        )}
      </div>

      {contaId && (
        <SugestoesExtrato contaId={contaId} entidadeId={entidadeId} extrato={extratoTodo} totalPendentes={extratoTodo.length} baixas={pendentesBanco}
          onMudou={invalidarFinanceiro} onIgnorar={setIgnorar} />
      )}

      {/* O lado do sistema: pago/recebido aqui e ainda sem a linha do banco. Só leitura. */}
      {pendentesBanco.length > 0 && (
        <details className="rounded-md border bg-background">
          <summary className="cursor-pointer px-4 py-3 text-sm">
            <b className="tabular-nums">{pendentesBanco.length}</b> pagamento(s) e recebimento(s) lançados no sistema que ainda não apareceram no extrato
            <span className="block text-xs text-muted-foreground">
              Normal quando o extrato daquele mês ainda não foi importado{faltam.length ? ` (faltam ${faltam.join(", ")})` : ""}. Importe o OFX e eles se confirmam na lista acima.
            </span>
          </summary>
          <div className="divide-y border-t">
            {porMes.map(([mes, itens]) => (
              <div key={mes} className="px-4 py-2 text-sm">
                <div className="mb-1 flex justify-between font-medium">
                  <span className="capitalize">{rotuloMes(mes)}</span>
                  <span className="tabular-nums text-muted-foreground">{itens.length} · {brl(itens.reduce((t, b) => t + (b.natureza === "pagar" ? -1 : 1) * (b.valor ?? 0), 0))}</span>
                </div>
                <ul className="max-h-48 overflow-auto text-xs text-muted-foreground">
                  {itens.map((b) => (
                    <li key={b.baixa_id} className="flex gap-3 py-0.5">
                      <span className="w-20 shrink-0 tabular-nums">{fmtData(b.data)}</span>
                      <span className="min-w-0 flex-1 truncate">{b.descricao}</span>
                      <span className="tabular-nums">{b.natureza === "pagar" ? "−" : "+"}{brl(b.valor)}</span>
                    </li>
                  ))}
                </ul>
              </div>
            ))}
          </div>
        </details>
      )}

      <Dialog open={!!ignorar} onOpenChange={(o) => !o && setIgnorar(null)}>
        <DialogContent>
          <DialogHeader><DialogTitle>Ignorar linha do extrato</DialogTitle></DialogHeader>
          <p className="text-sm">{fmtData(ignorar?.data)} · {ignorar?.descricao} · {brl(ignorar?.valor)}</p>
          <Textarea placeholder="Motivo (obrigatório)" value={motivo} onChange={(e) => setMotivo(e.target.value)} />
          <DialogFooter>
            <Button disabled={!motivo.trim() || ignorarLinha.isPending} onClick={() => ignorarLinha.mutate()}>Ignorar</Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
}

const MESES = ["janeiro", "fevereiro", "março", "abril", "maio", "junho", "julho", "agosto", "setembro", "outubro", "novembro", "dezembro"];
const rotuloMes = (m: string) => `${MESES[Number(m.slice(5, 7)) - 1]} de ${m.slice(0, 4)}`;

/** Meses (do primeiro importado até o mês atual) sem nenhuma linha de extrato. */
function mesesFaltando(meses: Set<string>, primeiro: string | null) {
  if (!primeiro) return [];
  const out: string[] = [];
  const hoje = new Date();
  const fim = `${hoje.getFullYear()}-${String(hoje.getMonth() + 1).padStart(2, "0")}`;
  let [a, m] = primeiro.slice(0, 7).split("-").map(Number);
  for (;;) {
    const k = `${a}-${String(m).padStart(2, "0")}`;
    if (k > fim) break;
    if (!meses.has(k)) out.push(MESES[m - 1]);
    m += 1; if (m > 12) { m = 1; a += 1; }
  }
  return out;
}

function agruparPorMes(baixas: Baixa[]) {
  const g = new Map<string, Baixa[]>();
  for (const b of [...baixas].sort((x, y) => (y.data ?? "").localeCompare(x.data ?? ""))) {
    const k = (b.data ?? "").slice(0, 7);
    g.set(k, [...(g.get(k) ?? []), b]);
  }
  return [...g];
}
