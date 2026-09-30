import { useRef, useState } from "react";
import { Link } from "react-router-dom";
import { toast } from "sonner";
import { supabase, type Enums, type Tables } from "@/integrations/supabase/client";
import type { TablesInsert } from "@/integrations/supabase/types";
import { useEntidade } from "@/hooks/useEntidade";
import { useAuth } from "@/hooks/useAuth";
import { invalidarFinanceiro } from "@/lib/queryClient";
import { mensagemErro } from "@/lib/erros";
import { lerNotaFiscal, lerXmlNfe, type NotaLida } from "@/lib/nfe";
import { BuscarNoBling, type NotaBaixada } from "@/client/BuscarNoBling";
import { brl, cnpj as fmtCnpj, data as fmtData, documento as fmtDocumento, num } from "@/lib/format";
import { cn } from "@/lib/utils";
import { Button } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { SituacaoBadge } from "@/components/SituacaoBadge";

type Forma = Enums<"forma_pagamento">;
const FORMAS: Forma[] = ["pix", "ted", "dinheiro", "pix_dinheiro", "ted_dinheiro"];
const rotuloForma = (f: Forma) => f.replace("_", " + ").toUpperCase();

type Resultado =
  | { tipo: "confirmada" }
  | { tipo: "avisos" }
  | { tipo: "bloqueada" | "erro"; mensagem: string; compraId: string | null; alertas: Tables<"alerta">[] };

type Linha = {
  id: string;
  arquivo: string;
  nota: NotaLida | null;
  erroLeitura: string | null;
  forma: Forma;
  marcada: boolean;
  resultado: Resultado | null;
  justificativa: string;
};

// O que a nota é para esta empresa, antes de importar. Só "pronta" entra.
type Situacao = { pronta: boolean; rotulo: string; detalhe?: string };

export default function CompraImportar() {
  const { entidades, entidadeId } = useEntidade();
  const { userId } = useAuth();
  const entidade = entidades.find((e) => e.id === entidadeId);
  const fileRef = useRef<HTMLInputElement>(null);

  const [linhas, setLinhas] = useState<Linha[]>([]);
  const [chavesExistentes, setChavesExistentes] = useState<Set<string>>(new Set());
  const [cpfsExistentes, setCpfsExistentes] = useState<Map<string, string>>(new Map());
  // Quem vende pode ser empresa (9035): o CNPJ vai para Clientes, sem as regras de PF.
  const [cnpjsExistentes, setCnpjsExistentes] = useState<Set<string>>(new Set());
  const [lendo, setLendo] = useState(false);
  const [importando, setImportando] = useState(false);
  const [arrastando, setArrastando] = useState(false);

  function situacao(l: Linha, todas: Linha[]): Situacao {
    const n = l.nota;
    if (!n) return { pronta: false, rotulo: "Ilegível", detalhe: l.erroLeitura ?? undefined };
    if (!n.chave) return { pronta: false, rotulo: "Sem chave de acesso" };
    if (todas.find((o) => o.nota?.chave === n.chave)?.id !== l.id) return { pronta: false, rotulo: "Repetida neste envio" };
    if (chavesExistentes.has(n.chave)) return { pronta: false, rotulo: "Já importada" };
    if (n.tipo !== "entrada") return { pronta: false, rotulo: "Não é nota de entrada", detalhe: n.tipo === "saida" ? "É uma nota de saída." : "Tipo não identificado." };
    if (n.emitCnpj !== entidade?.documento) {
      const outra = entidades.find((e) => e.documento === n.emitCnpj);
      return { pronta: false, rotulo: "Outra empresa", detalhe: outra ? `Emitida por ${outra.nome}: troque a empresa no seletor.` : `Emitente ${fmtCnpj(n.emitCnpj)} não é esta empresa.` };
    }
    if (!n.destDocumento || ![11, 14].includes(n.destDocumento.length)) return { pronta: false, rotulo: "Destinatário sem CPF ou CNPJ" };
    if (!n.destNome) return { pronta: false, rotulo: "Sem nome do cliente" };
    if (!n.valor || n.valor <= 0) return { pronta: false, rotulo: "Sem valor" };
    if (!n.dataEmissao) return { pronta: false, rotulo: "Sem data de emissão" };
    return { pronta: true, rotulo: "Pronta" };
  }

  const novaLinha = (id: string, arquivo: string, nota: NotaLida | null, erroLeitura: string | null): Linha => ({
    id, arquivo, nota, erroLeitura, forma: nota?.formaPagamento ?? "pix", marcada: true, resultado: null, justificativa: "",
  });

  async function adicionarArquivos(lista: FileList | File[]) {
    const arquivos = Array.from(lista).filter((f) => /\.(xml|pdf)$/i.test(f.name));
    if (!arquivos.length) {
      toast.error("Envie arquivos .xml ou .pdf da nota.");
      return;
    }
    setLendo(true);
    const novas: Linha[] = [];
    for (const [i, f] of arquivos.entries()) {
      try {
        novas.push(novaLinha(`${Date.now()}-${i}-${f.name}`, f.name, await lerNotaFiscal(f), null));
      } catch (e) {
        novas.push(novaLinha(`${Date.now()}-${i}-${f.name}`, f.name, null, e instanceof Error ? e.message : String(e)));
      }
    }
    await adicionarLinhas(novas);
    setLendo(false);
  }

  // Do Bling já vem o XML: mesmo leitor do arquivo, mesma fila.
  async function adicionarDoBling(docs: NotaBaixada[]) {
    const novas = docs.map((d) => {
      const rotulo = `Bling nº ${d.numero}`;
      if (!d.xml) return novaLinha(`bling-${d.chave}`, rotulo, null, d.erro ?? "Sem XML.");
      try {
        return novaLinha(`bling-${d.chave}`, rotulo, lerXmlNfe(d.xml), null);
      } catch (e) {
        return novaLinha(`bling-${d.chave}`, rotulo, null, (e as Error).message);
      }
    });
    await adicionarLinhas(novas);
  }

  async function chavesJaImportadas(chaves: string[]) {
    if (!chaves.length) return new Set<string>();
    const { data, error } = await supabase.from("compra").select("nf_entrada_chave").in("nf_entrada_chave", chaves).neq("situacao", "cancelada");
    if (error) throw new Error(mensagemErro(error));
    return new Set((data ?? []).map((c) => c.nf_entrada_chave!));
  }

  async function adicionarLinhas(novas: Linha[]) {
    try {
      // Uma consulta para as chaves e outra para os CPFs das notas novas; o que já
      // estava na lista já foi consultado. Mescla por função: a busca no Bling pode
      // terminar depois de arquivos soltos no meio dela.
      const chaves = novas.map((l) => l.nota?.chave).filter((c): c is string => !!c);
      const cpfs = novas.map((l) => l.nota?.destDocumento).filter((c): c is string => c?.length === 11);
      const cnpjs = novas.map((l) => l.nota?.destDocumento).filter((c): c is string => c?.length === 14);
      const [rc, rp, rj] = await Promise.all([
        chaves.length ? supabase.from("compra").select("nf_entrada_chave").in("nf_entrada_chave", chaves).neq("situacao", "cancelada") : Promise.resolve({ data: [], error: null }),
        cpfs.length ? supabase.from("pessoa").select("id, cpf").in("cpf", cpfs) : Promise.resolve({ data: [], error: null }),
        cnpjs.length ? supabase.from("cliente").select("documento").in("documento", cnpjs) : Promise.resolve({ data: [], error: null }),
      ]);
      if (rc.error) throw rc.error;
      if (rp.error) throw rp.error;
      if (rj.error) throw rj.error;
      setCnpjsExistentes((prev) => new Set([...prev, ...(rj.data ?? []).map((c) => c.documento!)]));
      setChavesExistentes((prev) => new Set([...prev, ...(rc.data ?? []).map((c) => c.nf_entrada_chave!)]));
      setCpfsExistentes((prev) => new Map([...prev, ...(rp.data ?? []).map((p) => [p.cpf, p.id] as const)]));
      setLinhas((ls) => {
        const ids = new Set(ls.map((l) => l.id));
        return [...ls.filter((l) => !l.resultado), ...novas.filter((n) => !ids.has(n.id))];
      });
    } catch (e) {
      toast.error(mensagemErro(e));
    }
  }

  const mudar = (id: string, patch: Partial<Linha>) => setLinhas((ls) => ls.map((l) => (l.id === id ? { ...l, ...patch } : l)));

  async function alertasDa(compraId: string) {
    const { data, error } = await supabase.from("alerta").select("*").eq("compra_id", compraId).is("tratado_em", null).order("severidade", { ascending: false });
    if (error) throw error;
    return data;
  }

  /** Mesmo fluxo de Nova compra: rascunho → fn_avaliar_compra → confirmada. */
  async function importarUma(l: Linha, pessoas: Map<string, string>): Promise<Resultado> {
    const n = l.nota!;
    let compraId: string | null = null;
    try {
      const e = n.endereco;
      const pj = n.destDocumento!.length === 14;
      let pessoaId: string | null = null;
      let clienteId: string | null = null;
      if (pj) {
        // Empresa: acha ou cadastra em Clientes pelo CNPJ (fn_garantir_cliente, 9035).
        const { data, error } = await supabase.rpc("fn_garantir_cliente", {
          p_cliente: { documento: n.destDocumento, nome: n.destNome, cep: e.cep, logradouro: e.logradouro, numero: e.numero, complemento: e.complemento, bairro: e.bairro, cidade: e.cidade, uf: e.uf },
        });
        if (error) throw error;
        clienteId = data;
      } else {
        pessoaId = pessoas.get(n.destDocumento!) ?? null;
      }
      if (!pj && !pessoaId) {
        const { data: p, error } = await supabase.from("pessoa").insert({
          cpf: n.destDocumento!, nome: n.destNome!.trim(),
          logradouro: e.logradouro, numero: e.numero, complemento: e.complemento,
          bairro: e.bairro, cidade: e.cidade, uf: e.uf, cep: e.cep,
        }).select("id").single();
        if (error) throw error;
        pessoaId = p.id;
        pessoas.set(n.destDocumento!, p.id);
      }

      const compra: TablesInsert<"compra"> = {
        entidade_id: entidadeId, pessoa_id: pessoaId, cliente_id: clienteId, data: n.dataEmissao!, valor_pago: n.valor!,
        forma_pagamento: l.forma, nf_entrada: n.numero, nf_entrada_chave: n.chave,
        peso_bruto_g: n.pesoG, descricao_joias: n.descricao, situacao: "rascunho", criado_por: userId,
      };
      const { data: c, error } = await supabase.from("compra").insert(compra).select("id").single();
      if (error) throw error;
      compraId = c.id;

      const { data: bloqueios, error: ea } = await supabase.rpc("fn_avaliar_compra", { p_compra_id: compraId });
      if (ea) throw ea;
      const lista = await alertasDa(compraId);
      if ((bloqueios ?? 0) > 0) return { tipo: "bloqueada", mensagem: "Bloqueada pelas regras da compra.", compraId, alertas: lista };

      const { error: ec } = await supabase.from("compra").update({ situacao: "confirmada" }).eq("id", compraId);
      if (ec) return { tipo: "erro", mensagem: ec.message, compraId, alertas: lista };
      return { tipo: lista.length ? "avisos" : "confirmada" };
    } catch (e) {
      // Erro do supabase-js não é instanceof Error: vem { code, message }.
      const jaExiste = (e as { code?: string; message?: string })?.code === "23505" && /compra_nf/.test((e as { message?: string }).message ?? "");
      return { tipo: "erro", mensagem: jaExiste ? "Esta nota já foi importada." : mensagemErro(e), compraId, alertas: [] };
    }
  }

  async function importar() {
    const alvo = linhas.filter((l) => l.marcada && !l.resultado && situacao(l, linhas).pronta);
    if (!alvo.length) return;
    setImportando(true);
    const pessoas = new Map(cpfsExistentes);
    let ok = 0;
    // Uma por vez: o teto mensal de uma nota depende das anteriores do mesmo CPF.
    for (const l of alvo) {
      const r = await importarUma(l, pessoas);
      if (r.tipo === "confirmada" || r.tipo === "avisos") ok++;
      mudar(l.id, { resultado: r });
    }
    setCpfsExistentes(pessoas);
    setImportando(false);
    invalidarFinanceiro();
    const pendentes = alvo.length - ok;
    if (pendentes) toast.warning(`${ok} de ${alvo.length} nota(s) importada(s). ${pendentes} precisa(m) de atenção.`);
    else toast.success(`${ok} nota(s) importada(s). Títulos a pagar gerados.`);
  }

  async function confirmarComJustificativa(l: Linha) {
    if (l.resultado?.tipo !== "bloqueada" && l.resultado?.tipo !== "erro") return;
    const compraId = l.resultado.compraId;
    if (!compraId) return;
    const { error } = await supabase.from("compra").update({ situacao: "confirmada", override_motivo: l.justificativa.trim() }).eq("id", compraId);
    if (error) {
      toast.error(error.message);
      return;
    }
    mudar(l.id, { resultado: { tipo: "avisos" } });
    invalidarFinanceiro();
    toast.success("Compra confirmada com justificativa. O alerta fica no histórico.");
  }

  const avaliadas = linhas.map((l) => ({ l, s: situacao(l, linhas) }));
  const prontas = avaliadas.filter(({ l, s }) => s.pronta && l.marcada && !l.resultado);
  const totalValor = prontas.reduce((s, { l }) => s + (l.nota?.valor ?? 0), 0);
  const totalPeso = prontas.reduce((s, { l }) => s + (l.nota?.pesoG ?? 0), 0);

  return (
    <div className="space-y-4">
      <div className="flex items-center justify-between">
        <h1 className="titulo-pagina">Importar NF-e de compra</h1>
        <Button variant="outline" asChild><Link to="/compras">Voltar para Compras</Link></Button>
      </div>
      <Card>
        <CardContent className="pt-6">
          <BuscarNoBling tipo={0} entidadeId={entidadeId} disabled={importando} jaImportadas={chavesJaImportadas} onDocumentos={adicionarDoBling} />
        </CardContent>
      </Card>

      <p className="text-sm text-muted-foreground">
        Busque as notas de entrada direto no Bling ou envie o XML ou o PDF da DANFE, uma ou várias de uma vez. Cada nota vira uma compra
        confirmada de {entidade?.nome ?? "…"}, com o cliente cadastrado pelo CPF (pessoa física) ou pelo CNPJ (empresa, em Clientes) e o título a pagar gerado. A nota não informa
        teor nem forma de pagamento: a forma vem como PIX e pode ser trocada antes de importar.
      </p>

      <Card>
        <CardContent className="pt-6">
          <input ref={fileRef} type="file" multiple accept=".xml,.pdf,application/pdf,text/xml,application/xml" className="hidden"
            onChange={(e) => { if (e.target.files?.length) adicionarArquivos(e.target.files); e.target.value = ""; }} />
          <div
            onDragOver={(e) => { e.preventDefault(); setArrastando(true); }}
            onDragLeave={() => setArrastando(false)}
            onDrop={(e) => { e.preventDefault(); setArrastando(false); adicionarArquivos(e.dataTransfer.files); }}
            className={cn("flex flex-col items-center justify-center gap-2 rounded-md border-2 border-dashed p-8 text-center transition-colors",
              arrastando ? "border-primary bg-accent" : "border-muted")}
          >
            <div className="text-sm">{lendo ? "Lendo as notas…" : "Arraste os arquivos .xml ou .pdf aqui"}</div>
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
            {totalPeso > 0 && <span className="tabular-nums">{num(totalPeso, 1)} g</span>}
            <div className="ml-auto flex gap-2">
              <Button variant="ghost" disabled={importando} onClick={() => setLinhas([])}>Limpar</Button>
              <Button disabled={!prontas.length || importando} onClick={importar}>
                {importando ? "Importando…" : `Importar ${prontas.length} nota(s)`}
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
                  <TableHead className="text-right">Peso</TableHead>
                  <TableHead className="text-right">Valor</TableHead>
                  <TableHead>Forma</TableHead>
                  <TableHead>Situação</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {avaliadas.map(({ l, s }) => {
                  const n = l.nota;
                  const r = l.resultado;
                  return (
                    <TableRow key={l.id} className={cn(!s.pronta && !r && "text-muted-foreground")}>
                      <TableCell>
                        <input type="checkbox" aria-label={`Importar ${l.arquivo}`} checked={l.marcada && s.pronta} disabled={!s.pronta || !!r || importando}
                          onChange={(e) => mudar(l.id, { marcada: e.target.checked })} />
                      </TableCell>
                      <TableCell>
                        <div className="font-mono text-xs">{n?.numero ?? "—"}</div>
                        <div className="max-w-40 truncate text-xs text-muted-foreground" title={l.arquivo}>{n?.origem.toUpperCase()} · {l.arquivo}</div>
                      </TableCell>
                      <TableCell>{n?.dataEmissao ? fmtData(n.dataEmissao) : "—"}</TableCell>
                      <TableCell>
                        <div>{n?.destNome ?? "—"}</div>
                        <div className="text-xs text-muted-foreground">
                          {n?.destDocumento ? fmtDocumento(n.destDocumento) : ""}
                          {n?.destDocumento?.length === 14 && " · empresa"}
                          {s.pronta && !r && n?.destDocumento && !cpfsExistentes.has(n.destDocumento) && !cnpjsExistentes.has(n.destDocumento) && " · cliente novo"}
                        </div>
                      </TableCell>
                      <TableCell className="whitespace-nowrap text-right tabular-nums">{n?.pesoG != null ? `${num(n.pesoG, 1)} g` : "—"}</TableCell>
                      <TableCell className="whitespace-nowrap text-right font-medium tabular-nums">{n?.valor != null ? brl(n.valor) : "—"}</TableCell>
                      <TableCell>
                        <Select value={l.forma} onValueChange={(v) => mudar(l.id, { forma: v as Forma })} disabled={!s.pronta || !!r || importando}>
                          <SelectTrigger className="h-8 w-36"><SelectValue /></SelectTrigger>
                          <SelectContent>{FORMAS.map((f) => <SelectItem key={f} value={f}>{rotuloForma(f)}</SelectItem>)}</SelectContent>
                        </Select>
                      </TableCell>
                      <TableCell className="min-w-56">
                        <ResultadoCelula linha={l} situacao={s} onJustificar={(t) => mudar(l.id, { justificativa: t })} onConfirmar={() => confirmarComJustificativa(l)} />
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

function ResultadoCelula({ linha, situacao, onJustificar, onConfirmar }: { linha: Linha; situacao: Situacao; onJustificar: (t: string) => void; onConfirmar: () => void }) {
  const r = linha.resultado;
  const avisos = linha.nota?.avisos ?? [];

  if (!r) {
    return (
      <div className="space-y-1 text-xs">
        <span className={cn("font-medium", situacao.pronta ? "text-emerald-700" : "text-amber-700")}>{situacao.rotulo}</span>
        {situacao.detalhe && <div className="text-muted-foreground">{situacao.detalhe}</div>}
        {avisos.map((a) => <div key={a} className="text-amber-700">{a}</div>)}
      </div>
    );
  }
  if (r.tipo === "confirmada") return <span className="text-xs font-medium text-emerald-700">Importada</span>;
  if (r.tipo === "avisos") return <span className="text-xs font-medium text-emerald-700">Importada, com avisos nos alertas</span>;

  // Bloqueada ou erro: a mensagem vem crua do Postgres, já em português.
  return (
    <div className="space-y-2 text-xs">
      <div className="font-medium text-rose-700">{r.tipo === "bloqueada" ? "Bloqueada" : "Erro"}: {r.mensagem}</div>
      {r.alertas.map((a) => (
        <div key={a.id} className="flex items-start gap-1"><SituacaoBadge situacao={a.severidade} /><span>{a.mensagem}</span></div>
      ))}
      {r.compraId && (
        <div className="flex gap-1">
          <Input className="h-8" placeholder="Justificativa" value={linha.justificativa} onChange={(e) => onJustificar(e.target.value)} />
          <Button size="sm" disabled={!linha.justificativa.trim()} onClick={onConfirmar}>Confirmar</Button>
        </div>
      )}
      {r.compraId && <div className="text-muted-foreground">Sem justificativa, fica como rascunho em Compras.</div>}
    </div>
  );
}
