import { useMemo, useState } from "react";
import { Link, useSearchParams } from "react-router-dom";
import { useMutation, useQuery } from "@tanstack/react-query";
import { toast } from "sonner";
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
import { ClassificarExtrato } from "@/client/pf/ClassificarExtrato";
import { ContasFixas } from "@/client/pf/ContasFixas";
import { TransferenciasLista } from "@/pages/Transferencias";

type Lanc = Views<"vw_lancamento">;
type Natureza = "pagar" | "receber";
type Aba = Natureza | "transferencias" | "classificar" | "fixas";
// Em aberto, Pagos e Todos (13/11/2026).
type Situacao = "abertos" | "pagos" | "todos";

// "Em aberto" junta os estados de título não pago (parcial continua existindo no banco).
const ABERTOS = ["aberto", "parcial", "vencido", "parcial_vencido"];

/** Aviso do vencimento na própria célula: vencido em vermelho, até 7 dias em âmbar. */
function avisoVencimento(venc: string | null | undefined, hojeIso: string) {
  if (!venc) return null;
  const dias = Math.round((new Date(`${venc}T12:00:00`).getTime() - new Date(`${hojeIso}T12:00:00`).getTime()) / 864e5);
  if (dias < 0) return { cor: "text-rose-700 dark:text-rose-400", texto: `vencido há ${-dias} d` };
  if (dias === 0) return { cor: "text-amber-700 dark:text-amber-400", texto: "vence hoje" };
  if (dias <= 7) return { cor: "text-amber-700 dark:text-amber-400", texto: `vence em ${dias} d` };
  return null;
}

const normalizar = (v: string | null | undefined) => (v ?? "").normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase();

// Pessoa física (17/11/2026): a mesma tela de títulos da empresa, mais "A
// classificar" (importar extrato e fatura do cartão, e lançar cada linha) e
// "Contas fixas". Os gastos por categoria ficam no Painel. A empresa não muda.
const MESES = ["jan", "fev", "mar", "abr", "mai", "jun", "jul", "ago", "set", "out", "nov", "dez"];
/** "parcela 2/12 · até abr/2027": o vencimento da última parcela que não foi cancelada. */
function textoParcela(l: { parcela: number | null; parcela_total: number | null; vencimento: string | null }, ultimo?: string) {
  const base = `parcela ${l.parcela}/${l.parcela_total}`;
  if (!ultimo) return base;
  const [ano, mes] = ultimo.split("-");
  if (ultimo === l.vencimento) return `${base} · última`;
  return `${base} · até ${MESES[Number(mes) - 1]}/${ano}`;
}

export default function Lancamentos() {
  const { entidades, entidadeId } = useEntidade();
  const ehPF = entidades.find((e) => e.id === entidadeId)?.tipo === "pf";
  return <LancamentosEmpresa ehPF={ehPF} />;
}

function LancamentosEmpresa({ ehPF }: { ehPF: boolean }) {
  const { entidadeId } = useEntidade();
  const periodo = usePeriodo();
  const { userId, somenteLeitura } = useAuth();
  const [params, setParams] = useSearchParams();
  const pedida = params.get("aba");
  const aba: Aba = pedida === "receber" ? "receber"
    : pedida === "transferencias" && !somenteLeitura ? "transferencias"
    : (pedida === "classificar" || pedida === "fixas") && ehPF && !somenteLeitura ? pedida
    : "pagar";
  const ehLista = aba === "pagar" || aba === "receber";
  const natureza: Natureza = aba === "receber" ? "receber" : "pagar";
  const [situacao, setSituacao] = useState<Situacao>("abertos");
  const [categoria, setCategoria] = useState("todas");
  const [busca, setBusca] = useState("");
  const [baixar, setBaixar] = useState<Lanc | null>(null);
  // null = fechado; "" = novo; id = editar
  const [editar, setEditar] = useState<string | null>(null);
  const [cancelar, setCancelar] = useState<Lanc | null>(null);

  function trocarAba(v: string) {
    setParams(v === "pagar" ? {} : { aba: v }, { replace: true });
    setCategoria("todas"); setBusca("");
  }

  // Período (o mesmo das outras telas, 13/11/2026): Em aberto e Todos pela data de
  // emissão — a NF da Aurora de 09/11 aparece em novembro, mesmo vencendo em dezembro;
  // em Em aberto, o que já venceu aparece sempre, de qualquer mês. Antes: Em aberto
  // = o que ainda não foi pago, vencido ou a vencer, sem corte de data
  // (13/11/2026: as NFs da Aurora de novembro vencem em dezembro e sumiam).
  // Pagos = pela data do pagamento, no período escolhido.
  // Compra de ouro paga na hora não é conta a pagar: está em Compras. Só volta
  // aqui se ainda estiver em aberto.
  const pagos = situacao === "pagos";
  const lancamentos = useQuery({
    queryKey: ["lancamentos", entidadeId, natureza, situacao, periodo.de, periodo.ate],
    enabled: !!entidadeId && ehLista,
    queryFn: () =>
      fetchAll<Lanc>((f, t) => {
        let q = supabase.from("vw_lancamento").select("*").eq("entidade_id", entidadeId).eq("natureza", natureza);
        if (pagos) {
          q = q.eq("situacao", "quitado").is("compra_id", null);
          if (periodo.de) q = q.gte("ultima_baixa", periodo.de);
          if (periodo.ate) q = q.lte("ultima_baixa", periodo.ate);
          return q.order("ultima_baixa", { ascending: false }).order("id").range(f, t);
        }
        if (situacao === "todos") {
          // Tudo menos cancelado; compra de ouro paga continua fora.
          q = q.neq("situacao", "cancelado").or("compra_id.is.null,saldo.gt.0");
          if (periodo.de) q = q.gte("emissao", periodo.de);
          if (periodo.ate) q = q.lte("emissao", periodo.ate);
          return q.order("vencimento", { ascending: false }).order("id").range(f, t);
        }
        q = q.in("situacao", ABERTOS);
        if (periodo.de && periodo.ate) q = q.or(`and(emissao.gte.${periodo.de},emissao.lte.${periodo.ate}),vencimento.lt.${hoje()}`);
        return q.order("vencimento").order("id").range(f, t);
      }),
  });

  // Categorias: só as que aparecem na lista (nada de "Compra PF" sem nenhuma linha).
  const todas = lancamentos.data ?? [];
  const categoriasVistas = useMemo(() => {
    const m = new Map<string, string>();
    for (const l of todas) if (l.categoria_id) m.set(l.categoria_id, l.categoria_nome ?? "");
    return [...m].sort((a, b) => a[1].localeCompare(b[1]));
  }, [todas]);

  const termo = normalizar(busca.trim());
  const hojeIso = hoje();
  const linhas = todas.filter((l) =>
    (categoria === "todas" || l.categoria_id === categoria)
    && (!termo || [l.descricao, l.documento, l.categoria_nome].some((v) => normalizar(v).includes(termo))));
  const pag = usePagina(linhas, 50);
  const total = linhas.reduce((s, l) => s + (situacao === "abertos" ? l.saldo ?? 0 : l.valor ?? 0), 0);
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

  // Parcelado/recorrente: até quando vai (18/11/2026). As parcelas de um mesmo
  // lançamento nasceram no mesmo insert — mesma descrição e mesmo created_at
  // (que a vw_lancamento não traz: vem da tabela). Conta só as não canceladas.
  const repetidos = pag.visiveis.filter((l) => (l.parcela_total ?? 1) > 1 && !l.automatico).map((l) => l.id!);
  const ateQuando = useQuery({
    queryKey: ["lancamentos", "ate-quando", entidadeId, repetidos],
    enabled: repetidos.length > 0,
    queryFn: async () => {
      const { data: proprios, error: e1 } = await supabase.from("lancamento").select("id, descricao, created_at").in("id", repetidos);
      if (e1) throw e1;
      const criadosEm = [...new Set(proprios.map((r) => r.created_at))];
      const { data: irmaos, error: e2 } = await supabase.from("lancamento")
        .select("descricao, created_at, vencimento")
        .eq("entidade_id", entidadeId).eq("cancelado", false).in("created_at", criadosEm);
      if (e2) throw e2;
      const ultimo = new Map<string, string>();
      for (const r of irmaos) {
        const k = `${r.descricao}|${r.created_at}`;
        if (!ultimo.has(k) || r.vencimento > ultimo.get(k)!) ultimo.set(k, r.vencimento);
      }
      return new Map(proprios.map((r) => [r.id, ultimo.get(`${r.descricao}|${r.created_at}`)]));
    },
  });

  // Linhas do extrato/fatura esperando classificação (só PF): o número na aba.
  const aClassificar = useQuery({
    queryKey: ["conciliacao", "pf-a-classificar", entidadeId],
    enabled: !!entidadeId && ehPF && !somenteLeitura,
    queryFn: async () => {
      const { count, error } = await supabase.from("vw_extrato_pendente").select("*", { count: "exact", head: true }).eq("entidade_id", entidadeId);
      if (error) throw error;
      return count ?? 0;
    },
  });
  const faltam = aClassificar.data ?? 0;

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div className="min-w-0 max-w-full space-y-2">
          <h1 className="titulo-pagina">Pagar / Receber</h1>
          <Tabs value={aba} onValueChange={trocarAba}>
            <TabsList>
              <TabsTrigger value="pagar">A pagar</TabsTrigger>
              <TabsTrigger value="receber">A receber</TabsTrigger>
              {!somenteLeitura && <TabsTrigger value="transferencias">Transferências</TabsTrigger>}
              {ehPF && !somenteLeitura && (
                <TabsTrigger value="classificar">
                  A classificar
                  {faltam > 0 && <span className="ml-1.5 rounded-full bg-amber-100 px-1.5 text-[11px] font-semibold tabular-nums text-amber-900">{faltam}</span>}
                </TabsTrigger>
              )}
              {ehPF && !somenteLeitura && <TabsTrigger value="fixas">Contas fixas</TabsTrigger>}
            </TabsList>
          </Tabs>
        </div>
        {!somenteLeitura && ehLista && (
          <Button className="w-full sm:w-auto" onClick={() => setEditar("")} disabled={!entidadeId}>Novo lançamento</Button>
        )}
      </div>

      {aba === "classificar" ? <ClassificarExtrato entidadeId={entidadeId} />
        : aba === "fixas" ? <ContasFixas entidadeId={entidadeId} />
        : aba === "transferencias" ? <TransferenciasLista /> : (<>
      <div className="flex flex-wrap items-end gap-3">
        <div className="relative w-full sm:w-64">
          <Search className="pointer-events-none absolute left-2.5 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" aria-hidden />
          <Input value={busca} onChange={(e) => setBusca(e.target.value)} placeholder="Buscar descrição, NF…" aria-label="Buscar lançamento" className="pl-8" />
        </div>
        <Select value={situacao} onValueChange={(v) => { setSituacao(v as Situacao); setCategoria("todas"); }}>
          <SelectTrigger className="w-[calc(50%-0.375rem)] sm:w-40" aria-label="Situação"><SelectValue /></SelectTrigger>
          <SelectContent>
            <SelectItem value="abertos">Em aberto</SelectItem>
            <SelectItem value="pagos">{natureza === "pagar" ? "Pagos" : "Recebidos"}</SelectItem>
            <SelectItem value="todos">Todos</SelectItem>
          </SelectContent>
        </Select>
        {/* No celular: situação e categoria lado a lado, o período na linha de baixo. */}
        <div className="max-sm:order-last max-sm:w-full"><FiltroPeriodo datasAcima /></div>
        <Select value={categoria} onValueChange={setCategoria}>
          <SelectTrigger className="w-[calc(50%-0.375rem)] sm:w-56" aria-label="Categoria"><SelectValue /></SelectTrigger>
          <SelectContent>
            <SelectItem value="todas">Todas as categorias</SelectItem>
            {categoriasVistas.map(([id, nome]) => <SelectItem key={id} value={id}>{nome}</SelectItem>)}
          </SelectContent>
        </Select>
      </div>

      <div className="rounded-md border bg-background">
        {/* Celular: cada título é uma linha de movimento. O que é, quando vence e quanto;
            embaixo, a situação e as ações — pagar/receber à direita, longe do cancelar. */}
        <ul className="divide-y md:hidden">
          {lancamentos.isLoading && <li className="p-4 text-center text-sm text-muted-foreground">Carregando…</li>}
          {!lancamentos.isLoading && linhas.length === 0 && (
            <li className="p-4 text-center text-sm text-muted-foreground">
              {termo ? `Nada encontrado para “${busca.trim()}”.` : pagos ? "Nada pago neste período." : situacao === "todos" ? "Nenhum lançamento." : `Nada ${verbo}.`}
            </li>
          )}
          {pag.visiveis.map((l) => {
            const autor = autores.data?.[l.id!];
            const aberto = (l.saldo ?? 0) > 0 && !pagos;
            const falta = aberto && (l.valor_baixado ?? 0) > 0 ? l.saldo : null;
            const aviso = aberto ? avisoVencimento(l.vencimento, hojeIso) : null;
            const podeEditar = !somenteLeitura && !l.automatico;
            return (
              <li key={l.id} className="px-3 py-3 text-sm">
                <div className="flex items-start justify-between gap-3">
                  <div className="min-w-0">
                    <p className="break-words font-medium leading-snug">{l.descricao}</p>
                    <p className={cn("mt-0.5 text-xs tabular-nums", aviso ? `font-medium ${aviso.cor}` : "text-muted-foreground")}>
                      {pagos ? (natureza === "pagar" ? "Pago em" : "Recebido em") : "Vence"} {fmtData(pagos ? l.ultima_baixa : l.vencimento)}
                      {aviso && ` · ${aviso.texto}`}
                    </p>
                  </div>
                  <div className="shrink-0 text-right">
                    <p className="text-base font-semibold tabular-nums leading-snug">{brl(l.valor)}</p>
                    {falta !== null && <p className="text-xs tabular-nums text-amber-700 dark:text-amber-400">falta {brl(falta)}</p>}
                  </div>
                </div>
                <p className="mt-1 break-words text-xs text-muted-foreground">
                  {[
                    l.categoria_nome,
                    l.automatico ? "gerado pelo sistema" : autor ? `lançado por ${autor.autor ?? "—"} em ${fmtData(autor.lancado_em?.slice(0, 10))}` : "lançado à mão",
                    !l.automatico && (l.parcela_total ?? 1) > 1 ? textoParcela(l, ateQuando.data?.get(l.id!)) : null,
                    !l.automatico ? l.documento : null,
                  ].filter(Boolean).join(" · ")}
                </p>
                <div className="mt-2 flex min-h-9 items-center gap-1">
                  <SituacaoBadge situacao={l.situacao} />
                  {podeEditar && <Button size="sm" variant="ghost" className="ml-1" onClick={() => setEditar(l.id!)}>Editar</Button>}
                  {podeEditar && (l.valor_baixado ?? 0) === 0 && (
                    <Button size="sm" variant="ghost" className="text-destructive" onClick={() => setCancelar(l)}>Cancelar</Button>
                  )}
                  {!somenteLeitura && (l.saldo ?? 0) > 0 && (
                    <Button className="ml-auto" onClick={() => setBaixar(l)}>{natureza === "pagar" ? "Pagar" : "Receber"}</Button>
                  )}
                </div>
              </li>
            );
          })}
          {linhas.length > 0 && (
            <li className="flex items-baseline justify-between gap-3 bg-muted/40 px-3 py-2.5 text-sm font-medium">
              <span>{pagos ? (natureza === "pagar" ? "Total pago" : "Total recebido") : situacao === "todos" ? "Total" : `Total ${verbo}`} · {linhas.length} lançamento{linhas.length === 1 ? "" : "s"}</span>
              <span className="tabular-nums">{brl(total)}</span>
            </li>
          )}
        </ul>
        <div className="hidden md:block">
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
                {termo ? `Nada encontrado para “${busca.trim()}”.` : pagos ? "Nada pago neste período." : situacao === "todos" ? "Nenhum lançamento." : `Nada ${verbo}.`}
              </TableCell></TableRow>
            )}
            {pag.visiveis.map((l) => {
              const autor = autores.data?.[l.id!];
              const aberto = (l.saldo ?? 0) > 0 && !pagos;
              const falta = aberto && (l.valor_baixado ?? 0) > 0 ? l.saldo : null;
              const aviso = aberto ? avisoVencimento(l.vencimento, hojeIso) : null;
              return (
                <TableRow key={l.id}>
                  <TableCell className={cn("whitespace-nowrap tabular-nums", aviso && `font-medium ${aviso.cor}`)}>
                    {fmtData(pagos ? l.ultima_baixa : l.vencimento)}
                    {aviso && <div className="text-xs font-normal">{aviso.texto}</div>}
                  </TableCell>
                  <TableCell>
                    <div>{l.descricao}</div>
                    <div className="text-xs text-muted-foreground">
                      {l.automatico
                        ? "gerado pelo sistema"
                        : [
                          autor ? `lançado por ${autor.autor ?? "—"} em ${fmtData(autor.lancado_em?.slice(0, 10))}` : "lançado à mão",
                          (l.parcela_total ?? 1) > 1 ? textoParcela(l, ateQuando.data?.get(l.id!)) : null,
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
                  {pagos ? (natureza === "pagar" ? "Total pago" : "Total recebido") : situacao === "todos" ? "Total" : `Total ${verbo}`} · {linhas.length} lançamento{linhas.length === 1 ? "" : "s"}
                </TableCell>
                <TableCell className="hidden md:table-cell" />
                <TableCell className="text-right tabular-nums">{brl(total)}</TableCell>
                <TableCell colSpan={2} />
              </TableRow>
            )}
          </TableBody>
        </Table>
        </div>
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

  const conta = contaId || contas.data?.[0]?.id || "";
  // Sem juros nem desconto na tela (13/11/2026, pedido do usuário): a baixa é o valor pago.

  const salvar = useMutation({
    mutationFn: async () => {
      const { error } = await supabase.from("baixa").insert({
        lancamento_id: lanc.id!,
        conta_id: conta,
        data,
        valor: Number(valor),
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
        </div>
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
