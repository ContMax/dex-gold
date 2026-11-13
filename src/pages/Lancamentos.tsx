import { useMemo, useState } from "react";
import { Link, useSearchParams } from "react-router-dom";
import { useMutation, useQuery } from "@tanstack/react-query";
import { toast } from "sonner";
import { format, subDays } from "date-fns";
import { supabase, type Views } from "@/integrations/supabase/client";
import { fetchAll } from "@/lib/fetchAll";
import { useEntidade } from "@/hooks/useEntidade";
import { useAuth } from "@/hooks/useAuth";
import { useContas } from "@/hooks/useCadastros";
import { invalidarFinanceiro } from "@/lib/queryClient";
import { brl, data as fmtData, hoje } from "@/lib/format";
import { cn } from "@/lib/utils";
import { Tabs, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Button } from "@/components/ui/button";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { SituacaoBadge } from "@/components/SituacaoBadge";
import { LancamentoDialog } from "@/components/LancamentoDialog";
import { Textarea } from "@/components/ui/textarea";
import { FiltroPeriodo } from "@/components/FiltroPeriodo";
import { Paginacao, usePagina } from "@/components/Paginacao";
import { Search } from "lucide-react";
import { usePeriodo } from "@/hooks/usePeriodo";
import { GastosPessoaFisica } from "@/client/pf/GastosPessoaFisica";
import { TransferenciasLista } from "@/pages/Transferencias";

type Lanc = Views<"vw_lancamento">;
type Natureza = "pagar" | "receber";
type Aba = Natureza | "transferencias";
// Duas situações só (13/11/2026): o que falta pagar e o que já foi pago.
type Situacao = "abertos" | "pagos";

// "Em aberto" junta os estados de título não pago (parcial continua existindo no banco).
const ABERTOS = ["aberto", "parcial", "vencido", "parcial_vencido"];

const FAIXAS: { key: string; label: string; de: (h: Date) => string | null; ate: (h: Date) => string | null }[] = [
  { key: "a_vencer", label: "A vencer", de: (h) => format(h, "yyyy-MM-dd"), ate: () => null },
  { key: "vencido_1_30", label: "Vencido até 30 dias", de: (h) => format(subDays(h, 30), "yyyy-MM-dd"), ate: (h) => format(subDays(h, 1), "yyyy-MM-dd") },
  { key: "vencido_31_60", label: "Vencido 31 a 60 dias", de: (h) => format(subDays(h, 60), "yyyy-MM-dd"), ate: (h) => format(subDays(h, 31), "yyyy-MM-dd") },
  { key: "vencido_61_90", label: "Vencido 61 a 90 dias", de: (h) => format(subDays(h, 90), "yyyy-MM-dd"), ate: (h) => format(subDays(h, 61), "yyyy-MM-dd") },
  { key: "vencido_90_mais", label: "Vencido há +90 dias", de: () => null, ate: (h) => format(subDays(h, 91), "yyyy-MM-dd") },
];

const normalizar = (v: string | null | undefined) => (v ?? "").normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase();

// A pessoa física não tem aging nem "a pagar / a receber": vê para onde foi o
// dinheiro (Gastos, 9059). A empresa continua com a tela de títulos.
export default function Lancamentos() {
  const { entidades, entidadeId } = useEntidade();
  const ehPF = entidades.find((e) => e.id === entidadeId)?.tipo === "pf";
  return ehPF ? <GastosPessoaFisica /> : <LancamentosEmpresa />;
}

function LancamentosEmpresa() {
  const { entidadeId } = useEntidade();
  const periodo = usePeriodo();
  const { userId, somenteLeitura } = useAuth();
  const [params, setParams] = useSearchParams();
  const aba: Aba = params.get("aba") === "receber" ? "receber" : params.get("aba") === "transferencias" && !somenteLeitura ? "transferencias" : "pagar";
  const natureza: Natureza = aba === "receber" ? "receber" : "pagar";
  const [situacao, setSituacao] = useState<Situacao>("abertos");
  const [categoria, setCategoria] = useState("todas");
  const [faixa, setFaixa] = useState<string | null>(null);
  const [busca, setBusca] = useState("");
  const [baixar, setBaixar] = useState<Lanc | null>(null);
  // null = fechado; "" = novo; id = editar
  const [editar, setEditar] = useState<string | null>(null);
  const [cancelar, setCancelar] = useState<Lanc | null>(null);

  function trocarAba(v: string) {
    setParams(v === "pagar" ? {} : { aba: v }, { replace: true });
    setFaixa(null); setCategoria("todas"); setBusca("");
  }

  // Em aberto = o que ainda não foi pago, vencido ou a vencer, sem corte de data
  // (13/11/2026: as NFs da Aurora de novembro vencem em dezembro e sumiam).
  // Pagos = pela data do pagamento, no período escolhido.
  // Compra de ouro paga na hora não é conta a pagar: está em Compras. Só volta
  // aqui se ainda estiver em aberto.
  const pagos = situacao === "pagos";
  const lancamentos = useQuery({
    queryKey: ["lancamentos", entidadeId, natureza, situacao, pagos ? periodo.de : null, pagos ? periodo.ate : null],
    enabled: !!entidadeId && aba !== "transferencias",
    queryFn: () =>
      fetchAll<Lanc>((f, t) => {
        let q = supabase.from("vw_lancamento").select("*").eq("entidade_id", entidadeId).eq("natureza", natureza);
        if (pagos) {
          q = q.eq("situacao", "quitado").is("compra_id", null);
          if (periodo.de) q = q.gte("ultima_baixa", periodo.de);
          if (periodo.ate) q = q.lte("ultima_baixa", periodo.ate);
          return q.order("ultima_baixa", { ascending: false }).order("id").range(f, t);
        }
        return q.in("situacao", ABERTOS).order("vencimento").order("id").range(f, t);
      }),
  });

  const aging = useQuery({
    queryKey: ["aging", entidadeId, natureza],
    enabled: !!entidadeId && aba !== "transferencias",
    queryFn: async () => {
      const { data, error } = await supabase.from("vw_aging").select("*").eq("entidade_id", entidadeId).eq("natureza", natureza);
      if (error) throw error;
      return data;
    },
  });

  const agingPorFaixa = useMemo(() => Object.fromEntries((aging.data ?? []).map((a) => [a.faixa, a])), [aging.data]);
  const totalVencido = FAIXAS.filter((f) => f.key !== "a_vencer").reduce((s, f) => s + (agingPorFaixa[f.key]?.total ?? 0), 0);

  function clicarFaixa(key: string) {
    if (faixa === key) return setFaixa(null);
    setFaixa(key); setSituacao("abertos");
  }

  // Categorias: só as que aparecem na lista (nada de "Compra PF" sem nenhuma linha).
  const todas = lancamentos.data ?? [];
  const categoriasVistas = useMemo(() => {
    const m = new Map<string, string>();
    for (const l of todas) if (l.categoria_id) m.set(l.categoria_id, l.categoria_nome ?? "");
    return [...m].sort((a, b) => a[1].localeCompare(b[1]));
  }, [todas]);

  const termo = normalizar(busca.trim());
  const h = new Date();
  const f = faixa ? FAIXAS.find((x) => x.key === faixa) : null;
  const fDe = f?.de(h) ?? null;
  const fAte = f?.ate(h) ?? null;
  const linhas = todas.filter((l) =>
    (categoria === "todas" || l.categoria_id === categoria)
    && (!f || ((!fDe || (l.vencimento ?? "") >= fDe) && (!fAte || (l.vencimento ?? "") <= fAte)))
    && (!termo || [l.descricao, l.documento, l.categoria_nome].some((v) => normalizar(v).includes(termo))));
  const pag = usePagina(linhas, 50);
  const total = linhas.reduce((s, l) => s + (pagos ? l.valor ?? 0 : l.saldo ?? 0), 0);
  const verbo = natureza === "pagar" ? "a pagar" : "a receber";

  // Quem lançou à mão (o nome vem por RPC: o RLS de `usuario` não mostra os outros).
  const manuais = pag.visiveis.filter((l) => !l.automatico).map((l) => l.id!);
  const autores = useQuery({
    queryKey: ["lancamentos", "autores", manuais],
    enabled: manuais.length > 0,
    queryFn: async () => {
      const { data, error } = await supabase.rpc("fn_autores_lancamentos", { p_ids: manuais });
      if (error) throw error;
      return Object.fromEntries(data.map((a) => [a.lancamento_id, a]));
    },
  });

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div className="space-y-2">
          <h1 className="titulo-pagina">Pagar / Receber</h1>
          <Tabs value={aba} onValueChange={trocarAba}>
            <TabsList>
              <TabsTrigger value="pagar">A pagar</TabsTrigger>
              <TabsTrigger value="receber">A receber</TabsTrigger>
              {!somenteLeitura && <TabsTrigger value="transferencias">Transferências</TabsTrigger>}
            </TabsList>
          </Tabs>
        </div>
        {!somenteLeitura && aba !== "transferencias" && (
          <Button onClick={() => setEditar("")} disabled={!entidadeId}>Novo lançamento</Button>
        )}
      </div>

      {aba === "transferencias" ? <TransferenciasLista /> : (<>
      {/* O que falta pagar/receber: clicar numa faixa filtra a lista por ela. */}
      <div className="rounded-md border bg-background p-3">
        <div className="mb-2 flex flex-wrap items-baseline gap-x-4 gap-y-1 text-sm">
          <span className="font-medium">Em aberto {verbo}</span>
          <span className={cn("tabular-nums", totalVencido > 0 ? "text-amber-700 dark:text-amber-400" : "text-muted-foreground")}>
            Vencido: <b>{brl(totalVencido)}</b>
          </span>
          <span className="tabular-nums text-muted-foreground">A vencer: <b className="text-foreground">{brl(agingPorFaixa.a_vencer?.total ?? 0)}</b></span>
          {faixa && (
            <button type="button" className="ml-auto text-xs underline-offset-2 hover:underline" onClick={() => setFaixa(null)}>
              limpar faixa
            </button>
          )}
        </div>
        <div className="grid grid-cols-2 gap-2 sm:grid-cols-5">
          {FAIXAS.map((fx) => {
            const a = agingPorFaixa[fx.key];
            const vencido = fx.key !== "a_vencer" && (a?.total ?? 0) > 0;
            return (
              <button
                key={fx.key}
                type="button"
                onClick={() => clicarFaixa(fx.key)}
                aria-pressed={faixa === fx.key}
                className={cn("rounded-md border px-3 py-2 text-left transition-colors hover:bg-accent",
                  faixa === fx.key && "border-primary bg-accent ring-1 ring-primary",
                  vencido && faixa !== fx.key && "border-amber-300 dark:border-amber-800")}
              >
                <div className="text-xs text-muted-foreground">{fx.label}</div>
                <div className="font-semibold tabular-nums">{brl(a?.total ?? 0)}</div>
                <div className="text-xs text-muted-foreground">{a?.titulos ?? 0} título{(a?.titulos ?? 0) === 1 ? "" : "s"}</div>
              </button>
            );
          })}
        </div>
      </div>

      <div className="flex flex-wrap items-end gap-3">
        <div className="relative w-full sm:w-64">
          <Search className="pointer-events-none absolute left-2.5 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" aria-hidden />
          <Input value={busca} onChange={(e) => setBusca(e.target.value)} placeholder="Buscar descrição, NF…" aria-label="Buscar lançamento" className="pl-8" />
        </div>
        <Select value={situacao} onValueChange={(v) => { setSituacao(v as Situacao); setFaixa(null); setCategoria("todas"); }}>
          <SelectTrigger className="w-40" aria-label="Situação"><SelectValue /></SelectTrigger>
          <SelectContent>
            <SelectItem value="abertos">Em aberto</SelectItem>
            <SelectItem value="pagos">{natureza === "pagar" ? "Pagos" : "Recebidos"}</SelectItem>
          </SelectContent>
        </Select>
        {pagos && <FiltroPeriodo datasAcima />}
        {faixa && (
          <div className="flex h-9 items-center gap-2 rounded-md border px-3 text-sm">
            Vencimento: <b>{f?.label}</b>
          </div>
        )}
        <Select value={categoria} onValueChange={setCategoria}>
          <SelectTrigger className="w-56" aria-label="Categoria"><SelectValue /></SelectTrigger>
          <SelectContent>
            <SelectItem value="todas">Todas as categorias</SelectItem>
            {categoriasVistas.map(([id, nome]) => <SelectItem key={id} value={id}>{nome}</SelectItem>)}
          </SelectContent>
        </Select>
      </div>

      <div className="rounded-md border bg-background">
        <Table>
          <TableHeader>
            <TableRow>
              <TableHead>{pagos ? (natureza === "pagar" ? "Pago em" : "Recebido em") : "Vencimento"}</TableHead>
              <TableHead>Descrição</TableHead>
              <TableHead className="hidden md:table-cell">Categoria</TableHead>
              <TableHead className="text-right">Valor</TableHead>
              <TableHead>Situação</TableHead>
              <TableHead />
            </TableRow>
          </TableHeader>
          <TableBody>
            {lancamentos.isLoading && <TableRow><TableCell colSpan={6} className="text-center text-muted-foreground">Carregando…</TableCell></TableRow>}
            {!lancamentos.isLoading && linhas.length === 0 && (
              <TableRow><TableCell colSpan={6} className="text-center text-muted-foreground">
                {termo ? `Nada encontrado para “${busca.trim()}”.` : pagos ? "Nada pago neste período." : `Nada ${verbo}.`}
              </TableCell></TableRow>
            )}
            {pag.visiveis.map((l) => {
              const autor = autores.data?.[l.id!];
              const falta = !pagos && (l.valor_baixado ?? 0) > 0 ? l.saldo : null;
              return (
                <TableRow key={l.id}>
                  <TableCell className="whitespace-nowrap tabular-nums">
                    {fmtData(pagos ? l.ultima_baixa : l.vencimento)}
                    {!pagos && !!l.dias_atraso && <div className="text-xs text-amber-700 dark:text-amber-400">{l.dias_atraso} d de atraso</div>}
                  </TableCell>
                  <TableCell>
                    <div>{l.descricao}</div>
                    <div className="text-xs text-muted-foreground">
                      {l.automatico
                        ? "gerado pelo sistema"
                        : [
                          autor ? `lançado por ${autor.autor ?? "—"} em ${fmtData(autor.lancado_em?.slice(0, 10))}` : "lançado à mão",
                          (l.parcela_total ?? 1) > 1 ? `parcela ${l.parcela}/${l.parcela_total}` : null,
                          l.documento,
                        ].filter(Boolean).join(" · ")}
                    </div>
                  </TableCell>
                  <TableCell className="hidden text-sm text-muted-foreground md:table-cell">{l.categoria_nome}</TableCell>
                  <TableCell className="text-right tabular-nums">
                    {brl(l.valor)}
                    {falta !== null && <div className="text-xs text-amber-700 dark:text-amber-400">falta {brl(falta)}</div>}
                  </TableCell>
                  <TableCell><SituacaoBadge situacao={l.situacao} /></TableCell>
                  <TableCell>
                    <div className="flex justify-end gap-1">
                      {!somenteLeitura && (l.saldo ?? 0) > 0 && (
                        <Button size="sm" onClick={() => setBaixar(l)}>{natureza === "pagar" ? "Pagar" : "Receber"}</Button>
                      )}
                      {/* Automático se altera na origem; as regras estão no trigger da 9023. */}
                      {!somenteLeitura && !l.automatico && (
                        <Button size="sm" variant="ghost" onClick={() => setEditar(l.id!)}>Editar</Button>
                      )}
                      {!somenteLeitura && !l.automatico && (l.valor_baixado ?? 0) === 0 && (
                        <Button size="sm" variant="ghost" className="text-destructive" onClick={() => setCancelar(l)}>Cancelar</Button>
                      )}
                    </div>
                  </TableCell>
                </TableRow>
              );
            })}
            {linhas.length > 0 && (
              <TableRow className="bg-muted/40 font-medium hover:bg-muted/40">
                <TableCell colSpan={2}>
                  {pagos ? "Total pago" : `Total ${verbo}`} · {linhas.length} lançamento{linhas.length === 1 ? "" : "s"}
                </TableCell>
                <TableCell className="hidden md:table-cell" />
                <TableCell className="text-right tabular-nums">{brl(total)}</TableCell>
                <TableCell colSpan={2} />
              </TableRow>
            )}
          </TableBody>
        </Table>
        <Paginacao {...pag} />
      </div>
      </>)}

      {baixar && <BaixaDialog lanc={baixar} userId={userId} onClose={() => setBaixar(null)} />}
      {editar !== null && (
        <LancamentoDialog natureza={natureza} entidadeId={entidadeId} userId={userId} lancamentoId={editar || undefined} onClose={() => setEditar(null)} />
      )}
      {cancelar && <CancelarDialog lanc={cancelar} onClose={() => setCancelar(null)} />}
    </div>
  );
}

function BaixaDialog({ lanc, userId, onClose }: { lanc: Lanc; userId: string | null; onClose: () => void }) {
  const contas = useContas(lanc.entidade_id ?? "");
  const { ehAdmin } = useAuth();
  const [contaId, setContaId] = useState("");
  const [data, setData] = useState(hoje());
  const [valor, setValor] = useState(String(lanc.saldo ?? 0));
  const [juros, setJuros] = useState("0");
  const [desconto, setDesconto] = useState("0");

  const conta = contaId || contas.data?.[0]?.id || "";
  // Recebimento sem juros nem desconto (13/11/2026): a Aurora paga o valor da NF.
  const comAcrescimos = lanc.natureza === "pagar";

  const salvar = useMutation({
    mutationFn: async () => {
      const { error } = await supabase.from("baixa").insert({
        lancamento_id: lanc.id!,
        conta_id: conta,
        data,
        valor: Number(valor),
        juros: comAcrescimos ? Number(juros) || 0 : 0,
        desconto: comAcrescimos ? Number(desconto) || 0 : 0,
        criado_por: userId,
      });
      if (error) throw error;
    },
    onSuccess: () => {
      toast.success("Baixa registrada.");
      invalidarFinanceiro();
      onClose();
    },
    // A mensagem do trigger já vem formatada em português: é ela que o usuário vê.
    onError: (e: Error) => toast.error(e.message),
  });

  return (
    <Dialog open onOpenChange={(o) => !o && onClose()}>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>{lanc.natureza === "pagar" ? "Pagar" : "Receber"} — {lanc.descricao}</DialogTitle>
          <DialogDescription>Valor {brl(lanc.valor)} · já baixado {brl(lanc.valor_baixado)} · saldo {brl(lanc.saldo)}</DialogDescription>
        </DialogHeader>
        <div className="grid grid-cols-2 gap-3">
          <div className="col-span-2 space-y-1">
            <Label>Conta</Label>
            <Select value={conta} onValueChange={setContaId}>
              <SelectTrigger><SelectValue placeholder="Conta" /></SelectTrigger>
              <SelectContent>{(contas.data ?? []).map((c) => <SelectItem key={c.id} value={c.id}>{c.nome} · {c.banco}</SelectItem>)}</SelectContent>
            </Select>
            {contas.data && contas.data.length === 0 && (
              <p className="text-xs text-amber-700">
                Nenhuma conta bancária ativa nesta empresa — sem ela não há de onde baixar.{" "}
                {ehAdmin
                  ? <><Link to="/cadastros?aba=contas" className="underline">Cadastre em Cadastros › Contas bancárias</Link>.</>
                  : "Peça a um administrador para cadastrar em Cadastros › Contas bancárias."}
              </p>
            )}
          </div>
          <div className="space-y-1"><Label>Data</Label><Input type="date" value={data} onChange={(e) => setData(e.target.value)} /></div>
          <div className="space-y-1"><Label>Valor</Label><Input type="number" step="0.01" min="0.01" value={valor} onChange={(e) => setValor(e.target.value)} /></div>
          {comAcrescimos && <>
            <div className="space-y-1"><Label>Juros</Label><Input type="number" step="0.01" min="0" value={juros} onChange={(e) => setJuros(e.target.value)} /></div>
            <div className="space-y-1"><Label>Desconto</Label><Input type="number" step="0.01" min="0" value={desconto} onChange={(e) => setDesconto(e.target.value)} /></div>
          </>}
        </div>
        {comAcrescimos && <p className="text-xs text-muted-foreground">O que quita o lançamento é valor − juros + desconto. Juros e desconto entram no caixa, não no principal.</p>}
        <DialogFooter>
          <Button variant="outline" onClick={onClose}>Cancelar</Button>
          <Button disabled={!conta || !data || Number(valor) <= 0 || salvar.isPending} onClick={() => salvar.mutate()}>Confirmar baixa</Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

function CancelarDialog({ lanc, onClose }: { lanc: Lanc; onClose: () => void }) {
  const [motivo, setMotivo] = useState("");

  const salvar = useMutation({
    mutationFn: async () => {
      const { error } = await supabase.from("lancamento").update({ cancelado: true, cancelado_motivo: motivo.trim() }).eq("id", lanc.id!);
      if (error) throw error;
    },
    onSuccess: () => {
      toast.success("Lançamento cancelado.");
      invalidarFinanceiro();
      onClose();
    },
    onError: (e: Error) => toast.error(e.message),
  });

  return (
    <Dialog open onOpenChange={(o) => !o && onClose()}>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>Cancelar — {lanc.descricao}</DialogTitle>
          <DialogDescription>
            {brl(lanc.valor)} · venc. {fmtData(lanc.vencimento)}
            {(lanc.parcela_total ?? 1) > 1 ? ` · parcela ${lanc.parcela}/${lanc.parcela_total} (as outras parcelas continuam)` : ""}.
            O lançamento não é apagado: fica na lista como cancelado, com o motivo.
          </DialogDescription>
        </DialogHeader>
        <div className="space-y-1">
          <Label>Motivo</Label>
          <Textarea value={motivo} onChange={(e) => setMotivo(e.target.value)} placeholder="Ex.: lançado em duplicidade" />
        </div>
        <DialogFooter>
          <Button variant="outline" onClick={onClose}>Voltar</Button>
          <Button variant="destructive" disabled={!motivo.trim() || salvar.isPending} onClick={() => salvar.mutate()}>Cancelar lançamento</Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
