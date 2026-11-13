import { useMemo, useState } from "react";
import { Link } from "react-router-dom";
import { useMutation, useQuery } from "@tanstack/react-query";
import { toast } from "sonner";
import { format, subDays } from "date-fns";
import { supabase, type Views } from "@/integrations/supabase/client";
import { fetchAll } from "@/lib/fetchAll";
import { useEntidade } from "@/hooks/useEntidade";
import { useAuth } from "@/hooks/useAuth";
import { useCategorias, useContas } from "@/hooks/useCadastros";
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
import { categoriasDoEscopo } from "@/client/pf/dados";

type Lanc = Views<"vw_lancamento">;
type Natureza = "pagar" | "receber";

const ABERTOS = ["aberto", "parcial", "vencido", "parcial_vencido"];
const SITUACOES: Record<string, string[] | null> = {
  abertos: ABERTOS, todos: null, aberto: ["aberto"], parcial: ["parcial"], vencido: ["vencido"],
  parcial_vencido: ["parcial_vencido"], quitado: ["quitado"], cancelado: ["cancelado"],
};
const SIT_LABEL: Record<string, string> = {
  abertos: "Em aberto (todas)", todos: "Todas", aberto: "Aberto", parcial: "Parcial", vencido: "Vencido",
  parcial_vencido: "Parcial · vencido", quitado: "Quitado", cancelado: "Cancelado",
};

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
  const [natureza, setNatureza] = useState<Natureza>("pagar");
  const [situacao, setSituacao] = useState("abertos");
  const [vencDe, setVencDe] = useState("");
  const [vencAte, setVencAte] = useState("");
  const [categoria, setCategoria] = useState("todas");
  const [faixa, setFaixa] = useState<string | null>(null);
  const [busca, setBusca] = useState("");
  const [baixar, setBaixar] = useState<Lanc | null>(null);
  // null = fechado; "" = novo; id = editar
  const [editar, setEditar] = useState<string | null>(null);
  const [cancelar, setCancelar] = useState<Lanc | null>(null);

  const categorias = useCategorias();

  // O card de aging, quando clicado, manda no vencimento; senão vale o período do filtro.
  const de = faixa ? vencDe : periodo.de ?? "";
  const ate = faixa ? vencAte : periodo.ate ?? "";

  const lancamentos = useQuery({
    queryKey: ["lancamentos", entidadeId, natureza, situacao, de, ate, categoria],
    enabled: !!entidadeId,
    queryFn: () =>
      fetchAll<Lanc>((f, t) => {
        let q = supabase.from("vw_lancamento").select("*").eq("entidade_id", entidadeId).eq("natureza", natureza);
        const sits = SITUACOES[situacao];
        if (sits) q = q.in("situacao", sits);
        if (de) q = q.gte("vencimento", de);
        if (ate) q = q.lte("vencimento", ate);
        if (categoria !== "todas") q = q.eq("categoria_id", categoria);
        return q.order("vencimento").order("id").range(f, t);
      }),
  });

  // Título em aberto que vence fora do período não pode sumir em silêncio (13/11/2026:
  // as NFs da Aurora de novembro vencem em dezembro e não apareciam em "Novembro").
  const abertosFora = useQuery({
    queryKey: ["lancamentos", "abertos_fora", entidadeId, natureza, periodo.de, periodo.ate],
    enabled: !!entidadeId && !faixa && !!(periodo.de || periodo.ate),
    queryFn: async () => {
      let q = supabase.from("vw_lancamento").select("vencimento").eq("entidade_id", entidadeId).eq("natureza", natureza).in("situacao", ABERTOS);
      const fora = [periodo.de && `vencimento.lt.${periodo.de}`, periodo.ate && `vencimento.gt.${periodo.ate}`].filter(Boolean).join(",");
      q = q.or(fora);
      const { data, error } = await q.order("vencimento").limit(1000);
      if (error) throw error;
      return data.map((l) => l.vencimento!).filter(Boolean);
    },
  });
  const fora = situacao === "abertos" && !faixa ? abertosFora.data ?? [] : [];

  const aging = useQuery({
    queryKey: ["aging", entidadeId, natureza],
    enabled: !!entidadeId,
    queryFn: async () => {
      const { data, error } = await supabase.from("vw_aging").select("*").eq("entidade_id", entidadeId).eq("natureza", natureza);
      if (error) throw error;
      return data;
    },
  });

  const agingPorFaixa = useMemo(() => Object.fromEntries((aging.data ?? []).map((a) => [a.faixa, a])), [aging.data]);
  const totalVencido = FAIXAS.filter((f) => f.key !== "a_vencer").reduce((s, f) => s + (agingPorFaixa[f.key]?.total ?? 0), 0);

  function clicarFaixa(key: string) {
    const h = new Date();
    if (faixa === key) {
      setFaixa(null); setVencDe(""); setVencAte("");
      return;
    }
    const f = FAIXAS.find((x) => x.key === key)!;
    setFaixa(key); setSituacao("abertos"); setVencDe(f.de(h) ?? ""); setVencAte(f.ate(h) ?? "");
  }

  // Busca no que já veio (descrição, documento, categoria): sem ida ao banco a cada tecla.
  const termo = normalizar(busca.trim());
  const linhas = (lancamentos.data ?? []).filter((l) =>
    !termo || [l.descricao, l.documento, l.categoria_nome, l.categoria_codigo].some((v) => normalizar(v).includes(termo)));
  const pag = usePagina(linhas, 50);
  const soma = (k: "valor" | "valor_baixado" | "saldo") => linhas.reduce((s, l) => s + (l[k] ?? 0), 0);
  const verbo = natureza === "pagar" ? "a pagar" : "a receber";

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div className="space-y-2">
          <h1 className="titulo-pagina">Pagar / Receber</h1>
          <Tabs value={natureza} onValueChange={(v) => { setNatureza(v as Natureza); setFaixa(null); setCategoria("todas"); }}>
            <TabsList>
              <TabsTrigger value="pagar">A pagar</TabsTrigger>
              <TabsTrigger value="receber">A receber</TabsTrigger>
            </TabsList>
          </Tabs>
        </div>
        {!somenteLeitura && (
          <div className="flex gap-2">
            <Button variant="outline" asChild><Link to="/transferencias">Transferências</Link></Button>
            <Button onClick={() => setEditar("")} disabled={!entidadeId}>Novo lançamento</Button>
          </div>
        )}
      </div>

      {/* Situação dos títulos em aberto: clicar filtra a lista por aquela faixa de vencimento. */}
      <div className="rounded-md border bg-background p-3">
        <div className="mb-2 flex flex-wrap items-baseline gap-x-4 gap-y-1 text-sm">
          <span className="font-medium">Em aberto {verbo}</span>
          <span className={cn("tabular-nums", totalVencido > 0 ? "text-amber-700 dark:text-amber-400" : "text-muted-foreground")}>
            Vencido: <b>{brl(totalVencido)}</b>
          </span>
          <span className="tabular-nums text-muted-foreground">A vencer: <b className="text-foreground">{brl(agingPorFaixa.a_vencer?.total ?? 0)}</b></span>
          {faixa && (
            <button type="button" className="ml-auto text-xs underline-offset-2 hover:underline" onClick={() => clicarFaixa(faixa)}>
              limpar faixa
            </button>
          )}
        </div>
        <div className="grid grid-cols-2 gap-2 sm:grid-cols-5">
          {FAIXAS.map((f) => {
            const a = agingPorFaixa[f.key];
            const vencido = f.key !== "a_vencer" && (a?.total ?? 0) > 0;
            return (
              <button
                key={f.key}
                type="button"
                onClick={() => clicarFaixa(f.key)}
                aria-pressed={faixa === f.key}
                className={cn("rounded-md border px-3 py-2 text-left transition-colors hover:bg-accent",
                  faixa === f.key && "border-primary bg-accent ring-1 ring-primary",
                  vencido && faixa !== f.key && "border-amber-300 dark:border-amber-800")}
              >
                <div className="text-xs text-muted-foreground">{f.label}</div>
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
          <Input value={busca} onChange={(e) => setBusca(e.target.value)} placeholder="Buscar descrição, documento…" aria-label="Buscar lançamento" className="pl-8" />
        </div>
        <Select value={situacao} onValueChange={setSituacao}>
          <SelectTrigger className="w-44" aria-label="Situação"><SelectValue /></SelectTrigger>
          <SelectContent>{Object.keys(SITUACOES).map((k) => <SelectItem key={k} value={k}>{SIT_LABEL[k]}</SelectItem>)}</SelectContent>
        </Select>
        {faixa ? (
          <div className="flex h-9 items-center gap-2 rounded-md border px-3 text-sm">
            Vencimento: <b>{FAIXAS.find((f) => f.key === faixa)?.label}</b>
          </div>
        ) : <FiltroPeriodo datasAcima />}
        <Select value={categoria} onValueChange={setCategoria}>
          <SelectTrigger className="w-56" aria-label="Categoria"><SelectValue /></SelectTrigger>
          <SelectContent>
            <SelectItem value="todas">Todas as categorias</SelectItem>
            {categoriasDoEscopo(categorias.data, false).filter((c) => c.natureza === natureza).map((c) => (
              <SelectItem key={c.id} value={c.id}>{c.codigo} · {c.nome}</SelectItem>
            ))}
          </SelectContent>
        </Select>
      </div>

      {fora.length > 0 && (
        <div role="status" className="flex flex-wrap items-center gap-x-3 gap-y-1 rounded-md border border-amber-200 bg-amber-50 px-3 py-2 text-sm text-amber-900 dark:border-amber-900 dark:bg-amber-950 dark:text-amber-200">
          <span>
            <b className="tabular-nums">{fora.length}</b> {fora.length === 1 ? "título em aberto vence" : "títulos em aberto vencem"} fora do período
            {" "}({fmtData(fora[0])} a {fmtData(fora[fora.length - 1])}).
          </span>
          <Button size="sm" variant="outline" className="h-7" onClick={() => periodo.setPeriodo({
            tipo: "intervalo",
            de: periodo.de && periodo.de < fora[0] ? periodo.de : fora[0],
            ate: periodo.ate && periodo.ate > fora[fora.length - 1] ? periodo.ate : fora[fora.length - 1],
          })}>Incluir essas datas</Button>
        </div>
      )}

      <div className="rounded-md border bg-background">
        <Table>
          <TableHeader>
            <TableRow>
              <TableHead>Vencimento</TableHead>
              <TableHead>Descrição</TableHead>
              <TableHead className="hidden md:table-cell">Categoria</TableHead>
              <TableHead className="text-right">Valor</TableHead>
              <TableHead className="hidden text-right sm:table-cell">Baixado</TableHead>
              <TableHead className="text-right">Saldo</TableHead>
              <TableHead>Situação</TableHead>
              <TableHead />
            </TableRow>
          </TableHeader>
          <TableBody>
            {lancamentos.isLoading && <TableRow><TableCell colSpan={8} className="text-center text-muted-foreground">Carregando…</TableCell></TableRow>}
            {!lancamentos.isLoading && linhas.length === 0 && (
              <TableRow><TableCell colSpan={8} className="text-center text-muted-foreground">{termo ? `Nada encontrado para “${busca.trim()}”.` : "Nenhum lançamento com esses filtros."}</TableCell></TableRow>
            )}
            {pag.visiveis.map((l) => (
              <TableRow key={l.id} className={l.cancelado ? "text-muted-foreground" : undefined}>
                <TableCell className="whitespace-nowrap tabular-nums">
                  {fmtData(l.vencimento)}
                  {!!l.dias_atraso && <div className="text-xs text-amber-700 dark:text-amber-400">{l.dias_atraso} d de atraso</div>}
                </TableCell>
                <TableCell>
                  <div>{l.descricao}</div>
                  {l.automatico && <div className="text-xs text-muted-foreground">automático · {l.documento ?? ""}</div>}
                  {!l.automatico && ((l.parcela_total ?? 1) > 1 || l.documento) && (
                    <div className="text-xs text-muted-foreground">
                      {[(l.parcela_total ?? 1) > 1 ? `parcela ${l.parcela}/${l.parcela_total}` : null, l.documento].filter(Boolean).join(" · ")}
                    </div>
                  )}
                </TableCell>
                <TableCell className="hidden text-sm text-muted-foreground md:table-cell">{l.categoria_codigo} {l.categoria_nome}</TableCell>
                <TableCell className="text-right tabular-nums">{brl(l.valor)}</TableCell>
                <TableCell className="hidden text-right tabular-nums text-muted-foreground sm:table-cell">{brl(l.valor_baixado)}</TableCell>
                <TableCell className="text-right font-medium tabular-nums">{brl(l.saldo)}</TableCell>
                <TableCell><SituacaoBadge situacao={l.situacao} /></TableCell>
                <TableCell>
                  <div className="flex justify-end gap-1">
                    {!somenteLeitura && !l.cancelado && (l.saldo ?? 0) > 0 && (
                      <Button size="sm" onClick={() => setBaixar(l)}>{natureza === "pagar" ? "Pagar" : "Receber"}</Button>
                    )}
                    {/* Automático se altera na origem; as regras estão no trigger da 9023. */}
                    {!somenteLeitura && !l.automatico && !l.cancelado && (
                      <Button size="sm" variant="ghost" onClick={() => setEditar(l.id!)}>Editar</Button>
                    )}
                    {!somenteLeitura && !l.automatico && !l.cancelado && (l.valor_baixado ?? 0) === 0 && (
                      <Button size="sm" variant="ghost" className="text-destructive" onClick={() => setCancelar(l)}>Cancelar</Button>
                    )}
                  </div>
                </TableCell>
              </TableRow>
            ))}
            {linhas.length > 0 && (
              <TableRow className="bg-muted/40 font-medium hover:bg-muted/40">
                <TableCell colSpan={2}>Total · {linhas.length} lançamento{linhas.length === 1 ? "" : "s"}</TableCell>
                <TableCell className="hidden md:table-cell" />
                <TableCell className="text-right tabular-nums">{brl(soma("valor"))}</TableCell>
                <TableCell className="hidden text-right tabular-nums sm:table-cell">{brl(soma("valor_baixado"))}</TableCell>
                <TableCell className="text-right tabular-nums">{brl(soma("saldo"))}</TableCell>
                <TableCell colSpan={2} />
              </TableRow>
            )}
          </TableBody>
        </Table>
        <Paginacao {...pag} />
      </div>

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

  const salvar = useMutation({
    mutationFn: async () => {
      const { error } = await supabase.from("baixa").insert({
        lancamento_id: lanc.id!,
        conta_id: conta,
        data,
        valor: Number(valor),
        juros: Number(juros) || 0,
        desconto: Number(desconto) || 0,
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
          <div className="space-y-1"><Label>Juros</Label><Input type="number" step="0.01" min="0" value={juros} onChange={(e) => setJuros(e.target.value)} /></div>
          <div className="space-y-1"><Label>Desconto</Label><Input type="number" step="0.01" min="0" value={desconto} onChange={(e) => setDesconto(e.target.value)} /></div>
        </div>
        <p className="text-xs text-muted-foreground">O que quita o lançamento é valor − juros + desconto. Juros e desconto entram no caixa, não no principal.</p>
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
