import { useEffect, useMemo, useState } from "react";
import { useMutation, useQuery } from "@tanstack/react-query";
import { toast } from "sonner";
import { addMonths, format, parseISO } from "date-fns";
import { supabase } from "@/integrations/supabase/client";
import type { TablesInsert } from "@/integrations/supabase/types";
import { useCategorias, useContas } from "@/hooks/useCadastros";
import { invalidarFinanceiro } from "@/lib/queryClient";
import { brl, data as fmtData, documento, hoje } from "@/lib/format";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { BuscaCadastro, type ItemBusca } from "@/components/BuscaCadastro";
import { useEntidade } from "@/hooks/useEntidade";
import { categoriasDoEscopo } from "@/client/pf/dados";

type Natureza = "pagar" | "receber";
type Repeticao = "unica" | "parcelado" | "recorrente";

const SEM_CONTA = "__nenhuma__";

const REPETICOES: { value: Repeticao; label: string; ajuda: string }[] = [
  { value: "unica", label: "Única", ajuda: "" },
  { value: "parcelado", label: "Parcelado", ajuda: "O valor é dividido entre as parcelas, com vencimentos mês a mês e a mesma competência." },
  { value: "recorrente", label: "Recorrente", ajuda: "O mesmo valor todo mês — aluguel, salário, mensalidade. Emissão, vencimento e competência avançam juntos." },
];

const mais = (iso: string, meses: number) => format(addMonths(parseISO(iso), meses), "yyyy-MM-dd");
const mesDe = (iso: string) => iso.slice(0, 7);

type Parcela = { parcela: number; emissao: string; vencimento: string; competencia: string; valor: number };

/**
 * O que a tela vai gravar, enquanto se digita. É pré-visualização do formulário,
 * não saldo: o banco grava exatamente estas linhas, e o trigger da 9023 ainda
 * normaliza a competência para o dia 1.
 */
function gerarParcelas(repeticao: Repeticao, n: number, valor: number, emissao: string, vencimento: string, competenciaMes: string): Parcela[] {
  const competencia = `${competenciaMes}-01`;
  if (repeticao === "unica" || n < 2) return [{ parcela: 1, emissao, vencimento, competencia, valor }];

  // Recorrente: cada mês é uma cobrança nova, então a emissão anda junto (18/11/2026).
  // Antes ficava a do 1º mês em todas, e o filtro por emissão mostrava os 12 meses em dezembro.
  if (repeticao === "recorrente") {
    return Array.from({ length: n }, (_, i) => ({
      parcela: i + 1, emissao: mais(emissao, i), vencimento: mais(vencimento, i), competencia: mais(competencia, i), valor,
    }));
  }

  // Parcelado: uma compra só, dividida — a emissão é a mesma em todas.
  // Centavos que sobram da divisão vão para a última parcela.
  const centavos = Math.round(valor * 100);
  const base = Math.floor(centavos / n);
  return Array.from({ length: n }, (_, i) => ({
    parcela: i + 1,
    emissao,
    vencimento: mais(vencimento, i),
    competencia,
    valor: (i === n - 1 ? centavos - base * (n - 1) : base) / 100,
  }));
}

type Props = {
  natureza: Natureza;
  entidadeId: string;
  userId: string | null;
  /** Com id, edita um lançamento manual existente; sem, cria. */
  lancamentoId?: string;
  onClose: () => void;
};

const CATEGORIAS_DESPESA_PJ = ["2", "2.9"];

export function LancamentoDialog({ natureza, entidadeId, userId, lancamentoId, onClose }: Props) {
  const editando = !!lancamentoId;
  const categorias = useCategorias();
  const contas = useContas(entidadeId);
  const { entidades } = useEntidade();
  const ehPF = entidades.find((e) => e.id === entidadeId)?.tipo === "pf";

  const [descricao, setDescricao] = useState("");
  const [categoriaId, setCategoriaId] = useState("");
  const [documentoNum, setDocumentoNum] = useState("");
  const [emissao, setEmissao] = useState(hoje());
  // Vazio de propósito: com hoje nas duas datas, emissão e vencimento saíam iguais (13/11/2026).
  const [vencimento, setVencimento] = useState("");
  const [competenciaMes, setCompetenciaMes] = useState(mesDe(hoje()));
  const [competenciaTocada, setCompetenciaTocada] = useState(false);
  const [valor, setValor] = useState("");
  const [contaPrevista, setContaPrevista] = useState(SEM_CONTA);
  const [repeticao, setRepeticao] = useState<Repeticao>("unica");
  const [vezes, setVezes] = useState("2");
  const [busca, setBusca] = useState("");
  const [vinculo, setVinculo] = useState<ItemBusca | null>(null);

  // Quem paga a despesa é fornecedor; quem paga a receita é cliente.
  const tabela = natureza === "pagar" ? "fornecedor" : "cliente";
  const rotuloVinculo = natureza === "pagar" ? "fornecedor" : "cliente";

  const existente = useQuery({
    queryKey: ["lancamento_edicao", lancamentoId],
    enabled: editando,
    queryFn: async () => {
      const { data, error } = await supabase.from("lancamento").select("*").eq("id", lancamentoId!).single();
      if (error) throw error;
      const vinculoId = natureza === "pagar" ? data.fornecedor_id : data.cliente_id;
      let item: ItemBusca | null = null;
      if (vinculoId) {
        const { data: v } = await supabase.from(tabela).select("id, nome, documento, codigo").eq("id", vinculoId).maybeSingle();
        if (v) item = { id: v.id, titulo: v.nome, detalhe: documento(v.documento) || v.codigo };
      }
      return { lanc: data, vinculo: item };
    },
  });

  useEffect(() => {
    const e = existente.data;
    if (!e) return;
    setDescricao(e.lanc.descricao);
    setCategoriaId(e.lanc.categoria_id ?? "");
    setDocumentoNum(e.lanc.documento ?? "");
    setEmissao(e.lanc.emissao);
    setVencimento(e.lanc.vencimento);
    setCompetenciaMes(mesDe(e.lanc.competencia));
    setCompetenciaTocada(true);
    setValor(String(e.lanc.valor));
    setContaPrevista(e.lanc.conta_prevista_id ?? SEM_CONTA);
    setVinculo(e.vinculo);
  }, [existente.data]);

  const vinculos = useQuery({
    queryKey: [`${tabela}_busca`, busca],
    queryFn: async () => {
      let q = supabase.from(tabela).select("id, codigo, nome, documento").eq("ativo", true).order("nome").limit(20);
      if (busca) q = /^\d+$/.test(busca) ? q.like("documento", `${busca}%`) : q.ilike("nome_busca", `%${busca}%`);
      const { data, error } = await q;
      if (error) throw error;
      return data;
    },
  });

  // Competência acompanha a emissão até alguém mexer nela.
  function handleEmissao(v: string) {
    setEmissao(v);
    if (!competenciaTocada && v) setCompetenciaMes(mesDe(v));
  }

  // Só as categorias do tipo da entidade (9059); a atual fica, mesmo de outro escopo, para a edição não perdê-la.
  // Despesa da PJ: só "Custos e despesas" e "Outros" (13/11/2026, 9069).
  const enxuta = !ehPF && natureza === "pagar";
  const doEscopo = new Set(categoriasDoEscopo(categorias.data, ehPF)
    .filter((c) => !enxuta || CATEGORIAS_DESPESA_PJ.includes(c.codigo)).map((c) => c.id));
  const categoriasDaNatureza = (categorias.data ?? []).filter((c) => c.natureza === natureza && (doEscopo.has(c.id) || c.id === categoriaId));

  // Conta prevista: com uma conta só, é ela; com mais, começa na primeira e dá para trocar.
  const listaContas = contas.data ?? [];
  useEffect(() => {
    if (!editando && contaPrevista === SEM_CONTA && listaContas.length > 0) setContaPrevista((listaContas.find((c) => c.paga_compras) ?? listaContas[0]).id);
  }, [editando, contaPrevista, listaContas]);
  const valorNum = Number(valor) || 0;
  const n = repeticao === "unica" ? 1 : Math.max(2, Math.min(60, Math.trunc(Number(vezes) || 0)));
  const parcelas = useMemo(
    () => (emissao && vencimento && competenciaMes && valorNum > 0 ? gerarParcelas(editando ? "unica" : repeticao, n, valorNum, emissao, vencimento, competenciaMes) : []),
    [editando, repeticao, n, valorNum, emissao, vencimento, competenciaMes],
  );
  const parcelaZerada = parcelas.some((p) => p.valor <= 0);
  const valido = descricao.trim() !== "" && !!categoriaId && !!emissao && !!vencimento && !!competenciaMes && valorNum > 0 && !parcelaZerada;

  const salvar = useMutation({
    mutationFn: async () => {
      const comum = {
        descricao: descricao.trim(),
        categoria_id: categoriaId,
        documento: documentoNum.trim() || null,
        emissao,
        conta_prevista_id: contaPrevista === SEM_CONTA ? null : contaPrevista,
        fornecedor_id: natureza === "pagar" ? (vinculo?.id ?? null) : null,
        cliente_id: natureza === "receber" ? (vinculo?.id ?? null) : null,
      };

      if (editando) {
        const { error } = await supabase.from("lancamento").update({
          ...comum,
          vencimento,
          competencia: `${competenciaMes}-01`,
          valor: valorNum,
        }).eq("id", lancamentoId!);
        if (error) throw error;
        return;
      }

      // Um insert só: as N parcelas entram juntas ou nenhuma entra.
      const linhas: TablesInsert<"lancamento">[] = parcelas.map((p) => ({
        ...comum,
        entidade_id: entidadeId,
        natureza,
        emissao: p.emissao,
        vencimento: p.vencimento,
        competencia: p.competencia,
        valor: p.valor,
        parcela: p.parcela,
        parcela_total: parcelas.length,
        criado_por: userId,
      }));
      const { error } = await supabase.from("lancamento").insert(linhas);
      if (error) throw error;
    },
    onSuccess: () => {
      toast.success(editando ? "Lançamento alterado." : parcelas.length > 1 ? `${parcelas.length} lançamentos criados.` : "Lançamento criado.");
      invalidarFinanceiro();
      onClose();
    },
    // Regras da 9023 chegam do trigger já em português.
    onError: (e: Error) => toast.error(e.message),
  });

  const titulo = `${editando ? "Editar" : "Novo"} lançamento a ${natureza}`;
  const ajudaRepeticao = REPETICOES.find((r) => r.value === repeticao)?.ajuda;

  return (
    <Dialog open onOpenChange={(o) => !o && onClose()}>
      <DialogContent className="max-w-2xl">
        <DialogHeader>
          <DialogTitle>{titulo}</DialogTitle>
          <DialogDescription>
            {natureza === "pagar" ? "Aluguel, salário, imposto, tarifa, qualquer despesa." : "Qualquer receita que não venha de compra ou venda."}{" "}
            A baixa é feita depois, na lista, quando o dinheiro andar.
          </DialogDescription>
        </DialogHeader>

        {editando && existente.isLoading ? (
          <p className="text-sm text-muted-foreground">Carregando…</p>
        ) : (
          <div className="grid grid-cols-2 gap-3">
            <div className="col-span-2 space-y-1">
              <Label>Descrição</Label>
              <Input value={descricao} onChange={(e) => setDescricao(e.target.value)} placeholder={natureza === "pagar" ? "Ex.: Aluguel da loja" : "Ex.: Reembolso de frete"} />
            </div>

            <div className="col-span-2 space-y-1">
              <Label>Categoria</Label>
              <Select value={categoriaId} onValueChange={setCategoriaId}>
                <SelectTrigger><SelectValue placeholder="Escolha a categoria" /></SelectTrigger>
                <SelectContent>
                  {categoriasDaNatureza.map((c) => (
                    <SelectItem key={c.id} value={c.id}>{enxuta ? c.nome : `${c.codigo} · ${c.nome}`}{c.operacional ? "" : " (fora do DRE)"}</SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>

            <div className="col-span-2">
              <BuscaCadastro
                label={rotuloVinculo}
                placeholder="Buscar por nome, CPF ou CNPJ"
                itens={(vinculos.data ?? []).map((v) => ({ id: v.id, titulo: v.nome, detalhe: documento(v.documento) || v.codigo }))}
                carregando={vinculos.isFetching}
                selecionado={vinculo}
                onSelecionar={setVinculo}
                onBuscar={setBusca}
                ajuda={<p className="text-xs text-muted-foreground">Opcional. Cadastro novo se faz em Cadastros › {natureza === "pagar" ? "Fornecedores" : "Clientes"}.</p>}
              />
            </div>

            <div className="space-y-1"><Label>Documento</Label><Input value={documentoNum} onChange={(e) => setDocumentoNum(e.target.value)} placeholder="NF, boleto, contrato" /></div>
            <div className="space-y-1">
              <Label>Conta</Label>
              {listaContas.length === 1 && contaPrevista === listaContas[0].id ? (
                <div className="flex h-9 items-center rounded-md border bg-muted/40 px-3 text-sm">{listaContas[0].nome}{listaContas[0].banco ? ` · ${listaContas[0].banco}` : ""}</div>
              ) : (
                <Select value={contaPrevista} onValueChange={setContaPrevista}>
                  <SelectTrigger><SelectValue /></SelectTrigger>
                  <SelectContent>
                    <SelectItem value={SEM_CONTA}>Nenhuma</SelectItem>
                    {listaContas.map((c) => <SelectItem key={c.id} value={c.id}>{c.nome}{c.banco ? ` · ${c.banco}` : ""}</SelectItem>)}
                  </SelectContent>
                </Select>
              )}
            </div>

            <div className="space-y-1"><Label>Emissão</Label><Input type="date" value={emissao} onChange={(e) => handleEmissao(e.target.value)} /></div>
            <div className="space-y-1">
              <Label>Competência</Label>
              <Input type="month" value={competenciaMes} onChange={(e) => { setCompetenciaMes(e.target.value); setCompetenciaTocada(true); }} />
            </div>
            <div className="space-y-1">
              <Label>{!editando && repeticao !== "unica" ? "1º vencimento" : "Vencimento"}</Label>
              <Input type="date" value={vencimento} onChange={(e) => setVencimento(e.target.value)} aria-describedby="ajuda-vencimento" />
              <p id="ajuda-vencimento" className="text-xs text-muted-foreground">Quando vence o boleto ou a conta.</p>
            </div>
            <div className="space-y-1">
              <Label>{!editando && repeticao === "parcelado" ? "Valor total" : !editando && repeticao === "recorrente" ? "Valor por mês" : "Valor"}</Label>
              <Input type="number" step="0.01" min="0.01" value={valor} onChange={(e) => setValor(e.target.value)} />
            </div>

            {!editando && (
              <>
                <div className="space-y-1">
                  <Label>Repetição</Label>
                  <Select value={repeticao} onValueChange={(v) => setRepeticao(v as Repeticao)}>
                    <SelectTrigger><SelectValue /></SelectTrigger>
                    <SelectContent>{REPETICOES.map((r) => <SelectItem key={r.value} value={r.value}>{r.label}</SelectItem>)}</SelectContent>
                  </Select>
                </div>
                {repeticao !== "unica" && (
                  <div className="space-y-1"><Label>{repeticao === "parcelado" ? "Parcelas" : "Meses"}</Label><Input type="number" min="2" max="60" step="1" value={vezes} onChange={(e) => setVezes(e.target.value)} /></div>
                )}
                {ajudaRepeticao && <p className="col-span-2 text-xs text-muted-foreground">{ajudaRepeticao}</p>}
              </>
            )}

            {!editando && parcelas.length > 1 && (
              <div className="col-span-2 max-h-40 overflow-y-auto rounded-md border text-sm">
                {parcelas.map((p) => (
                  <div key={p.parcela} className="flex flex-wrap justify-between gap-x-3 border-b px-3 py-1 tabular-nums last:border-b-0">
                    <span className="text-muted-foreground">{p.parcela}/{parcelas.length}</span>
                    {repeticao === "recorrente" && <span className="text-muted-foreground">emis. {fmtData(p.emissao)}</span>}
                    <span>venc. {fmtData(p.vencimento)}</span>
                    <span className="text-muted-foreground">comp. {fmtData(p.competencia).slice(3)}</span>
                    <span className="font-medium">{brl(p.valor)}</span>
                  </div>
                ))}
              </div>
            )}
            {parcelaZerada && <p className="col-span-2 text-xs text-destructive">Valor pequeno demais para dividir em {n} parcelas.</p>}
          </div>
        )}

        <DialogFooter>
          <Button variant="outline" onClick={onClose}>Fechar</Button>
          <Button disabled={!valido || salvar.isPending} onClick={() => salvar.mutate()}>
            {editando ? "Salvar alterações" : parcelas.length > 1 ? `Criar ${parcelas.length} lançamentos` : "Criar lançamento"}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
