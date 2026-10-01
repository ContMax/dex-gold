import { useRef, useState } from "react";
import { Link } from "react-router-dom";
import { toast } from "sonner";
import { supabase } from "@/integrations/supabase/client";
import { useEntidade } from "@/hooks/useEntidade";
import { invalidarFinanceiro, queryClient } from "@/lib/queryClient";
import { mensagemErro } from "@/lib/erros";
import { emLotes } from "@/lib/emLotes";
import { addDays, format, parseISO } from "date-fns";
import { formaRecebimentoDoTPag, lerXmlNfe, rotuloTPag, type NotaLida } from "@/lib/nfe";
import { ehRefinaria, PRAZO_REFINARIA_DIAS, REFINARIAS } from "@/client/refinaria";
import { FORMAS_RECEBIMENTO, type FormaRecebimento } from "@/lib/venda";
import { brl, cnpj as fmtCnpj, data as fmtData, documento as fmtDocumento } from "@/lib/format";
import { cn } from "@/lib/utils";
import { Button } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { BuscarNoBling, type NotaBaixada } from "@/client/BuscarNoBling";

// NF-e de saída → venda de balcão confirmada (9032). Mesmo desenho da importação de
// compras: a nota é lida, cada linha diz se está pronta, e a importação cria tudo
// numa função só no banco — cliente pelo CPF/CNPJ, venda, itens e título a receber.

type ItemVenda = { descricao: string; quantidade: number; valor_unitario: number };
type Mapeada = { itens: ItemVenda[]; total: number; aPrazo: boolean; vencimento: string | null; avisos: string[] };
type Resultado = { tipo: "importada" } | { tipo: "erro"; mensagem: string };

type Linha = {
  id: string;
  arquivo: string;
  nota: NotaLida | null;
  erroLeitura: string | null;
  forma: FormaRecebimento;
  aPrazo: boolean;
  vencimento: string | null; // aaaa-mm-dd, só a prazo
  marcada: boolean;
  resultado: Resultado | null;
};

type Situacao = { pronta: boolean; rotulo: string; detalhe?: string };

const FINALIDADE: Record<string, string> = { "2": "complementar", "3": "de ajuste", "4": "de devolução", "5": "de crédito", "6": "de débito" };
const arred2 = (n: number) => Math.round(n * 100) / 100;
const casas = (n: number, max: number) => Math.abs(Math.round(n * 10 ** max) - n * 10 ** max) < 1e-6;

/** Itens e condição da venda a partir da nota. O total tem de fechar com o vNF. */
function mapear(n: NotaLida): Mapeada {
  const avisos: string[] = [];
  const itens: ItemVenda[] = [];
  for (const it of n.itens) {
    if (it.valorTotal <= 0) {
      avisos.push(`Item sem valor ignorado: ${it.descricao}.`);
      continue;
    }
    // A venda guarda quantidade com 3 casas e preço com 2. Quando a nota não cabe
    // nisso sem mudar o total do item, entra como 1 × total, com a quantidade na descrição.
    const cabe = it.quantidade > 0 && it.valorUnitario > 0 && casas(it.quantidade, 3) && casas(it.valorUnitario, 2)
      && arred2(it.quantidade * it.valorUnitario) === arred2(it.valorTotal);
    itens.push(cabe
      ? { descricao: it.descricao, quantidade: it.quantidade, valor_unitario: it.valorUnitario }
      : { descricao: `${it.descricao} (${it.quantidade} ${it.unidade ?? "un"})`, quantidade: 1, valor_unitario: arred2(it.valorTotal) });
  }
  if (n.acrescimos > 0) itens.push({ descricao: "Frete e acréscimos da NF-e", quantidade: 1, valor_unitario: n.acrescimos });

  const total = arred2(itens.reduce((s, i) => s + arred2(i.quantidade * i.valor_unitario), 0) - n.desconto);
  const futuras = n.parcelas.filter((p) => n.dataEmissao && p.vencimento > n.dataEmissao).map((p) => p.vencimento).sort();
  if (futuras.length > 1) avisos.push(`${futuras.length} parcelas na nota: a venda guarda um vencimento, o da primeira.`);
  return { itens, total, aPrazo: futuras.length > 0, vencimento: futuras[0] ?? null, avisos };
}

export default function VendaImportar() {
  const { entidades, entidadeId } = useEntidade();
  const entidade = entidades.find((e) => e.id === entidadeId);
  const fileRef = useRef<HTMLInputElement>(null);

  const [linhas, setLinhas] = useState<Linha[]>([]);
  const [chavesExistentes, setChavesExistentes] = useState<Set<string>>(new Set());
  const [lendo, setLendo] = useState(false);
  const [importando, setImportando] = useState(false);
  const [arrastando, setArrastando] = useState(false);

  function situacao(l: Linha, todas: Linha[], m: Mapeada | null): Situacao {
    const n = l.nota;
    if (!n || !m) return { pronta: false, rotulo: "Ilegível", detalhe: l.erroLeitura ?? undefined };
    if (!n.chave) return { pronta: false, rotulo: "Sem chave de acesso" };
    if (todas.find((o) => o.nota?.chave === n.chave)?.id !== l.id) return { pronta: false, rotulo: "Repetida neste envio" };
    if (chavesExistentes.has(n.chave)) return { pronta: false, rotulo: "Já importada" };
    if (n.tipo !== "saida") return { pronta: false, rotulo: "Não é nota de saída", detalhe: n.tipo === "entrada" ? "Nota de entrada: importe em Compras." : "Tipo não identificado." };
    if (n.emitCnpj !== entidade?.documento) {
      const outra = entidades.find((e) => e.documento === n.emitCnpj);
      return { pronta: false, rotulo: "Outra empresa", detalhe: outra ? `Emitida por ${outra.nome}: troque a empresa no seletor.` : `Emitente ${fmtCnpj(n.emitCnpj)} não é esta empresa.` };
    }
    // Complementar de valor (o acerto da refinaria depois do teor) é receita; a só de imposto não.
    if (n.finalidade === "2" && !n.itens.some((i) => i.valorTotal > 0)) {
      return { pronta: false, rotulo: "Não é venda", detalhe: "Nota complementar só de imposto: sem valor de produto." };
    }
    if (n.finalidade && n.finalidade !== "1" && n.finalidade !== "2") return { pronta: false, rotulo: "Não é venda", detalhe: `Nota ${FINALIDADE[n.finalidade] ?? `de finalidade ${n.finalidade}`}.` };
    if (!m.itens.length) return { pronta: false, rotulo: "Sem itens" };
    if (!n.valor || n.valor <= 0) return { pronta: false, rotulo: "Sem valor" };
    if (!n.dataEmissao) return { pronta: false, rotulo: "Sem data de emissão" };
    if (l.aPrazo && (!l.vencimento || l.vencimento < n.dataEmissao)) return { pronta: false, rotulo: "Vencimento antes da emissão", detalhe: "Ajuste a data em Condição." };
    if (Math.abs(m.total - n.valor) > 0.01) return { pronta: false, rotulo: "Valor não fecha", detalhe: `Itens − desconto + acréscimos dão ${brl(m.total)}; a nota diz ${brl(n.valor)}.` };
    return { pronta: true, rotulo: "Pronta" };
  }

  function novaLinha(id: string, arquivo: string, nota: NotaLida | null, erroLeitura: string | null): Linha {
    const base = { id, arquivo, nota, erroLeitura, marcada: true, resultado: null };
    if (!nota) return { ...base, forma: "pix", aPrazo: false, vencimento: null };
    const m = mapear(nota);
    let forma: FormaRecebimento = formaRecebimentoDoTPag(nota.tPags);
    let { aPrazo, vencimento } = m;
    // Refinaria: a nota não diz como nem quando ela paga; o padrão é TED em 30 dias.
    if (ehRefinaria(nota.destDocumento) && !aPrazo && nota.dataEmissao) {
      aPrazo = true;
      vencimento = format(addDays(parseISO(nota.dataEmissao), PRAZO_REFINARIA_DIAS), "yyyy-MM-dd");
      if (forma === "outro") forma = "ted";
    }
    return { ...base, forma, aPrazo, vencimento };
  }

  async function chavesJaImportadas(chaves: string[]) {
    if (!chaves.length) return new Set<string>();
    const data = await emLotes(chaves, (lote) => supabase.from("venda_balcao").select("nf_saida_chave").in("nf_saida_chave", lote).neq("situacao", "cancelada"))
      .catch((e) => { throw new Error(mensagemErro(e)); });
    return new Set(data.map((v) => v.nf_saida_chave!));
  }

  async function adicionarLinhas(novas: Linha[]) {
    try {
      const ja = await chavesJaImportadas(novas.map((l) => l.nota?.chave).filter((c): c is string => !!c));
      setChavesExistentes((prev) => new Set([...prev, ...ja]));
      setLinhas((ls) => {
        const ids = new Set(ls.map((l) => l.id));
        return [...ls.filter((l) => !l.resultado), ...novas.filter((n) => !ids.has(n.id))];
      });
    } catch (e) {
      toast.error(mensagemErro(e));
    }
  }

  async function adicionarArquivos(lista: FileList | File[]) {
    const arquivos = Array.from(lista).filter((f) => /\.xml$/i.test(f.name));
    if (!arquivos.length) {
      toast.error("Envie o XML da nota (.xml). O PDF da DANFE não traz os itens com segurança.");
      return;
    }
    setLendo(true);
    const novas: Linha[] = [];
    for (const [i, f] of arquivos.entries()) {
      const id = `${Date.now()}-${i}-${f.name}`;
      try {
        novas.push(novaLinha(id, f.name, lerXmlNfe(await f.text()), null));
      } catch (e) {
        novas.push(novaLinha(id, f.name, null, (e as Error).message));
      }
    }
    await adicionarLinhas(novas);
    setLendo(false);
  }

  async function adicionarDoBling(docs: NotaBaixada[]) {
    await adicionarLinhas(docs.map((d) => {
      const rotulo = `Bling nº ${d.numero}`;
      if (!d.xml) return novaLinha(`bling-${d.chave}`, rotulo, null, d.erro ?? "Sem XML.");
      try {
        return novaLinha(`bling-${d.chave}`, rotulo, lerXmlNfe(d.xml), null);
      } catch (e) {
        return novaLinha(`bling-${d.chave}`, rotulo, null, (e as Error).message);
      }
    }));
  }

  const mudar = (id: string, patch: Partial<Linha>) => setLinhas((ls) => ls.map((l) => (l.id === id ? { ...l, ...patch } : l)));

  async function importarUma(l: Linha, m: Mapeada): Promise<Resultado> {
    const n = l.nota!;
    const e = n.endereco;
    const { error } = await supabase.rpc("fn_importar_venda_nfe", {
      p_entidade: entidadeId,
      p_cliente: n.destDocumento
        ? { documento: n.destDocumento, nome: n.destNome, cep: e.cep, logradouro: e.logradouro, numero: e.numero, complemento: e.complemento, bairro: e.bairro, cidade: e.cidade, uf: e.uf }
        : null,
      p_venda: {
        data: n.dataEmissao, forma_recebimento: l.forma, a_prazo: l.aPrazo, vencimento: l.aPrazo ? l.vencimento : null,
        desconto: n.desconto, nf_saida: n.numero, nf_saida_chave: n.chave,
        observacao: `Importada da NF-e ${n.finalidade === "2" ? "complementar " : ""}nº ${n.numero}`,
      },
      p_itens: m.itens,
    });
    if (!error) return { tipo: "importada" };
    const jaExiste = error.code === "23505" && /venda_balcao_nf/.test(error.message);
    return { tipo: "erro", mensagem: jaExiste ? "Esta nota já foi importada." : mensagemErro(error) };
  }

  const avaliadas = linhas.map((l) => {
    const m = l.nota ? mapear(l.nota) : null;
    return { l, m, s: situacao(l, linhas, m) };
  });
  const prontas = avaliadas.filter(({ l, s }) => s.pronta && l.marcada && !l.resultado);
  const totalValor = prontas.reduce((s, { l }) => s + (l.nota?.valor ?? 0), 0);

  async function importar() {
    if (!prontas.length) return;
    setImportando(true);
    let ok = 0;
    for (const { l, m } of prontas) {
      const r = await importarUma(l, m!);
      if (r.tipo === "importada") ok++;
      mudar(l.id, { resultado: r });
    }
    setImportando(false);
    invalidarFinanceiro();
    queryClient.invalidateQueries({ queryKey: ["vendas"] });
    const falhas = prontas.length - ok;
    if (falhas) toast.warning(`${ok} de ${prontas.length} venda(s) importada(s). ${falhas} com erro.`);
    else toast.success(`${ok} venda(s) importada(s). Títulos a receber gerados.`);
  }

  return (
    <div className="space-y-4">
      <div className="flex items-center justify-between">
        <h1 className="titulo-pagina">Importar NF-e de venda</h1>
        <Button variant="outline" asChild><Link to="/vendas">Voltar para Vendas</Link></Button>
      </div>

      <Card>
        <CardContent className="pt-6">
          <BuscarNoBling tipo={1} entidadeId={entidadeId} disabled={importando} jaImportadas={chavesJaImportadas} onDocumentos={adicionarDoBling} />
        </CardContent>
      </Card>

      <p className="text-sm text-muted-foreground">
        Busque as notas de saída no Bling ou envie o XML. Cada nota vira uma venda confirmada de {entidade?.nome ?? "…"}: o cliente
        é achado ou cadastrado pelo CPF/CNPJ, os itens vêm da nota e o título a receber é gerado — à vista já entra baixado. A forma
        de recebimento vem da nota e pode ser trocada antes de importar.
      </p>

      <Card>
        <CardContent className="pt-6">
          <input ref={fileRef} type="file" multiple accept=".xml,text/xml,application/xml" className="hidden"
            onChange={(e) => { if (e.target.files?.length) adicionarArquivos(e.target.files); e.target.value = ""; }} />
          <div
            onDragOver={(e) => { e.preventDefault(); setArrastando(true); }}
            onDragLeave={() => setArrastando(false)}
            onDrop={(e) => { e.preventDefault(); setArrastando(false); adicionarArquivos(e.dataTransfer.files); }}
            className={cn("flex flex-col items-center justify-center gap-2 rounded-md border-2 border-dashed p-6 text-center transition-colors",
              arrastando ? "border-primary bg-accent" : "border-muted")}
          >
            <div className="text-sm">{lendo ? "Lendo as notas…" : "Ou arraste os arquivos .xml aqui"}</div>
            <Button variant="outline" disabled={lendo || !entidadeId} onClick={() => fileRef.current?.click()}>Escolher arquivos</Button>
          </div>
        </CardContent>
      </Card>

      {linhas.length > 0 && (
        <>
          <div className="flex flex-wrap items-center gap-4 rounded-md border bg-background p-3 text-sm">
            <span>{linhas.length} nota(s) lida(s)</span>
            <span className="text-muted-foreground">·</span>
            <span><b className="tabular-nums">{prontas.length}</b> para importar</span>
            <span className="tabular-nums">{brl(totalValor)}</span>
            <div className="ml-auto flex gap-2">
              <Button variant="ghost" disabled={importando} onClick={() => setLinhas([])}>Limpar</Button>
              <Button disabled={!prontas.length || importando} onClick={importar}>
                {importando ? "Importando…" : `Importar ${prontas.length} venda(s)`}
              </Button>
            </div>
          </div>

          <div className="rounded-md border bg-background">
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead className="w-8" />
                  <TableHead>NF</TableHead>
                  <TableHead>Data</TableHead>
                  <TableHead>Cliente</TableHead>
                  <TableHead>Itens</TableHead>
                  <TableHead>Condição</TableHead>
                  <TableHead className="text-right">Valor</TableHead>
                  <TableHead>Forma</TableHead>
                  <TableHead>Situação</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {avaliadas.map(({ l, m, s }) => {
                  const n = l.nota;
                  const r = l.resultado;
                  const avisos = [
                    ...(n?.finalidade === "2" && s.pronta ? ["Nota complementar de valor."] : []),
                    ...(n && ehRefinaria(n.destDocumento) ? [`Refinaria (${REFINARIAS[n.destDocumento!]}): padrão TED a prazo em ${PRAZO_REFINARIA_DIAS} dias.`] : []),
                    ...(n?.avisos ?? []),
                    ...(m?.avisos ?? []),
                  ];
                  return (
                    <TableRow key={l.id} className={cn(!s.pronta && !r && "text-muted-foreground")}>
                      <TableCell>
                        <input type="checkbox" aria-label={`Importar ${l.arquivo}`} checked={l.marcada && s.pronta} disabled={!s.pronta || !!r || importando}
                          onChange={(e) => mudar(l.id, { marcada: e.target.checked })} />
                      </TableCell>
                      <TableCell>
                        <div className="font-mono text-xs">{n?.numero ?? "—"}</div>
                        <div className="max-w-40 truncate text-xs text-muted-foreground" title={l.arquivo}>{l.arquivo}</div>
                      </TableCell>
                      <TableCell>{n?.dataEmissao ? fmtData(n.dataEmissao) : "—"}</TableCell>
                      <TableCell>
                        <div>{n?.destNome ?? (n ? "Consumidor final" : "—")}</div>
                        <div className="text-xs text-muted-foreground">{n?.destDocumento ? fmtDocumento(n.destDocumento) : ""}</div>
                      </TableCell>
                      <TableCell className="max-w-56">
                        <div className="truncate text-xs" title={m?.itens.map((i) => i.descricao).join(" · ")}>
                          {m?.itens.length ? `${m.itens.length} · ${m.itens.map((i) => i.descricao).join(" · ")}` : "—"}
                        </div>
                      </TableCell>
                      <TableCell className="text-xs">
                        {n ? (
                          <div className="flex flex-col gap-1">
                            <Select value={l.aPrazo ? "prazo" : "vista"} disabled={!!r || importando}
                              onValueChange={(v) => mudar(l.id, v === "prazo"
                                ? { aPrazo: true, vencimento: l.vencimento ?? (n.dataEmissao ? format(addDays(parseISO(n.dataEmissao), PRAZO_REFINARIA_DIAS), "yyyy-MM-dd") : null) }
                                : { aPrazo: false })}>
                              <SelectTrigger className="h-8 w-28"><SelectValue /></SelectTrigger>
                              <SelectContent>
                                <SelectItem value="vista">À vista</SelectItem>
                                <SelectItem value="prazo">A prazo</SelectItem>
                              </SelectContent>
                            </Select>
                            {l.aPrazo && (
                              <Input type="date" aria-label="Vencimento" className="h-8 w-36" value={l.vencimento ?? ""} min={n.dataEmissao ?? undefined}
                                disabled={!!r || importando} onChange={(e) => mudar(l.id, { vencimento: e.target.value || null })} />
                            )}
                          </div>
                        ) : "—"}
                      </TableCell>
                      <TableCell className="whitespace-nowrap text-right font-medium tabular-nums">{n?.valor != null ? brl(n.valor) : "—"}</TableCell>
                      <TableCell>
                        <Select value={l.forma} onValueChange={(v) => mudar(l.id, { forma: v as FormaRecebimento })} disabled={!s.pronta || !!r || importando}>
                          <SelectTrigger className="h-8 w-40"><SelectValue /></SelectTrigger>
                          <SelectContent>{FORMAS_RECEBIMENTO.map((f) => <SelectItem key={f.valor} value={f.valor}>{f.rotulo}</SelectItem>)}</SelectContent>
                        </Select>
                        {n && (
                          <div className="mt-1 text-xs text-muted-foreground">
                            {n.tPags.length ? `Nota: ${n.tPags.map(rotuloTPag).join(", ")}` : "Nota sem meio de pagamento"}
                          </div>
                        )}
                      </TableCell>
                      <TableCell className="min-w-56 text-xs">
                        {r ? (
                          r.tipo === "importada"
                            ? <span className="font-medium text-emerald-700">Importada</span>
                            : <span className="font-medium text-rose-700">Erro: {r.mensagem}</span>
                        ) : (
                          <div className="space-y-1">
                            <span className={cn("font-medium", s.pronta ? "text-emerald-700" : "text-amber-700")}>{s.rotulo}</span>
                            {s.detalhe && <div className="text-muted-foreground">{s.detalhe}</div>}
                            {avisos.map((a) => <div key={a} className="text-amber-700">{a}</div>)}
                          </div>
                        )}
                      </TableCell>
                    </TableRow>
                  );
                })}
              </TableBody>
            </Table>
          </div>
        </>
      )}
    </div>
  );
}
