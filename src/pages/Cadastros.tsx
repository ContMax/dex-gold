import { useState, type Dispatch, type ReactNode, type SetStateAction } from "react";
import { useMutation, useQuery } from "@tanstack/react-query";
import { useSearchParams } from "react-router-dom";
import { toast } from "sonner";
import { supabase, type Tables } from "@/integrations/supabase/client";
import { queryClient } from "@/lib/queryClient";
import { fetchAll } from "@/lib/fetchAll";
import { brl, data as fmtData, documento as fmtDocumento, hoje, num, telefone as fmtTelefone } from "@/lib/format";
import { NATUREZAS_JURIDICAS, REGIMES, rotuloNaturezaJuridica, rotuloRegime } from "@/lib/entidade";
import { CONTRIBUINTE } from "@/lib/fornecedor";
import { mensagemErro } from "@/lib/erros";
import { CamposEndereco } from "@/components/CamposEndereco";
import { ConfirmarExclusao } from "@/components/ConfirmarExclusao";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import IntegracoesBling from "@/client/Integracoes";
import Usuarios from "@/client/Usuarios";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { Dialog, DialogContent, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";

// CRUD mínimo: uma tabela e um dialog por aba. Só o suficiente para operar.

function useLista<T>(key: string, fn: () => PromiseLike<{ data: T[] | null; error: { message: string } | null }>) {
  return useQuery({ queryKey: [key], queryFn: async () => { const { data, error } = await fn(); if (error) throw new Error(error.message); return data ?? []; } });
}

// Cadastro que cresce sozinho (cliente vem da importação de NF) passa de 1000
// linhas: lista por fetchAll, com id de desempate para a paginação não pular ninguém.
function useListaToda<T>(key: string, tabela: "cliente" | "fornecedor") {
  return useQuery({ queryKey: [key], queryFn: () => fetchAll<T>((de, ate) => supabase.from(tabela).select("*").order("nome").order("id").range(de, ate) as never) });
}

function useSalvar(key: string, fn: (v: Record<string, unknown>) => PromiseLike<{ error: { message: string } | null }>, onOk: () => void) {
  return useMutation({
    mutationFn: async (v: Record<string, unknown>) => { const { error } = await fn(v); if (error) throw new Error(error.message); },
    onSuccess: () => { toast.success("Salvo."); queryClient.invalidateQueries({ queryKey: [key] }); queryClient.invalidateQueries({ queryKey: ["entidades"] }); onOk(); },
    onError: (e: Error) => toast.error(e.message),
  });
}

/**
 * Excluir com o erro traduzido. Sem isto, a violacao de chave estrangeira chega
 * ao usuario como `violates foreign key constraint "conta_entidade_id_fkey"`.
 */
function useExcluir(chave: string, tabela: "entidade" | "fornecedor" | "cliente", oQue: string) {
  return useMutation({
    mutationFn: async (id: string) => {
      const { error } = await supabase.from(tabela).delete().eq("id", id);
      if (error) throw error;
    },
    onSuccess: () => {
      toast.success("Excluido.");
      queryClient.invalidateQueries({ queryKey: [chave] });
      // O seletor do cabecalho le esta chave: excluir uma entidade tem que
      // tira-la de la sem recarregar a pagina.
      queryClient.invalidateQueries({ queryKey: ["entidades"] });
    },
    onError: (e) => toast.error(mensagemErro(e, oQue)),
  });
}

function Campo({ label, children }: { label: string; children: ReactNode }) {
  return <div className="space-y-1"><Label>{label}</Label>{children}</div>;
}

/**
 * Limpa e SÓ DEPOIS corta. ⚠ Não usar `maxLength` nesses inputs: ele conta
 * caracteres, e colar "54.589.103/0001-99" virava "54.589.103/000" — 11 dígitos
 * num CNPJ, recusado por entidade_documento_formato.
 */
const soDigitos = (v: string, max: number) => v.replace(/\D/g, "").slice(0, max) || null;

/** Documento pela metade: avisa na tela em vez de deixar a constraint responder. */
function avisoDocumento(documento: string | null | undefined, ehPJ: boolean) {
  const esperado = ehPJ ? 14 : 11;
  if (!documento || documento.length === esperado) return null;
  return `${ehPJ ? "CNPJ" : "CPF"} incompleto: ${documento.length} de ${esperado} dígitos`;
}

function AvisoCampo({ texto }: { texto: string | null }) {
  return texto ? <p className="text-xs text-destructive">{texto}</p> : null;
}

function Entidades() {
  const lista = useLista<Tables<"entidade">>("cad_entidades", () => supabase.from("entidade").select("*").order("tipo", { ascending: false }).order("nome"));
  const [edit, setEdit] = useState<Partial<Tables<"entidade">> | null>(null);
  const salvar = useSalvar("cad_entidades", (v) => (v.id ? supabase.from("entidade").update(v as never).eq("id", v.id as string) : supabase.from("entidade").insert(v as never)), () => setEdit(null));
  const [excluir, setExcluir] = useState<Tables<"entidade"> | null>(null);
  const remover = useExcluir("cad_entidades", "entidade", "esta empresa");
  const f = edit ?? {};
  const ehPJ = (f.tipo ?? "pj") === "pj";

  // Trocar para PF zera o regime junto. Sem isso o salvamento bateria na
  // constraint entidade_regime_so_pj e o toast mostraria o erro cru do Postgres.
  // PF também não tem razão social: se só ela estava preenchida, vira o nome.
  function trocarTipo(v: "pf" | "pj") {
    const nome = v === "pf" && !f.nome?.trim() ? (f.razao_social ?? f.nome) : f.nome;
    setEdit({
      ...f, tipo: v, nome,
      regime: v === "pj" ? (f.regime ?? null) : null,
      natureza_juridica: v === "pj" ? (f.natureza_juridica ?? null) : null,
    });
  }

  const aviso = avisoDocumento(f.documento, ehPJ);

  return (
    <>
      <div className="mb-2 flex justify-end"><Button size="sm" onClick={() => setEdit({ tipo: "pj", ativa: true })}>Cadastrar</Button></div>
      <Table>
        <TableHeader><TableRow><TableHead>Pessoa</TableHead><TableHead>Nome</TableHead><TableHead>Razão social</TableHead><TableHead>Documento</TableHead><TableHead>Regime</TableHead><TableHead>Cidade/UF</TableHead><TableHead>Ativa</TableHead><TableHead /></TableRow></TableHeader>
        <TableBody>
          {(lista.data ?? []).map((e) => (
            <TableRow key={e.id} className="cursor-pointer" onClick={() => setEdit(e)}>
              <TableCell className="whitespace-nowrap">
                {e.tipo.toUpperCase()}
                {e.tipo === "pj" && e.natureza_juridica && <span className="text-xs text-muted-foreground"> · {rotuloNaturezaJuridica(e.natureza_juridica)}</span>}
              </TableCell>
              <TableCell>{e.nome}</TableCell>
              {/* PF antiga pode ter razao_social gravada (cópia do nome): não é dela, não mostra. */}
              <TableCell className="text-xs text-muted-foreground">{e.tipo === "pj" && e.razao_social ? e.razao_social : "—"}</TableCell>
              <TableCell className="font-mono text-xs">{e.documento ? fmtDocumento(e.documento) : "—"}</TableCell>
              <TableCell>{e.regime ? rotuloRegime(e.regime) : "—"}</TableCell>
              <TableCell className="text-xs">{e.cidade ? e.cidade + (e.uf ? "/" + e.uf : "") : "—"}</TableCell>
              <TableCell>{e.ativa ? "sim" : "não"}</TableCell>
              <TableCell className="text-right">
                <Button variant="ghost" size="sm" className="h-7 px-2" onClick={(ev) => { ev.stopPropagation(); setExcluir(e); }}>Excluir</Button>
              </TableCell>
            </TableRow>
          ))}
        </TableBody>
      </Table>
      <Dialog open={!!edit} onOpenChange={(o) => !o && setEdit(null)}>
        <DialogContent className="max-h-[85vh] overflow-y-auto sm:max-w-2xl">
          <DialogHeader><DialogTitle>{f.id ? "Editar entidade" : "Nova entidade"}</DialogTitle></DialogHeader>
          <div className="grid grid-cols-6 gap-3">
            {/* "Pessoa" é PF/PJ. "Tipo de empresa" é a natureza jurídica da PJ. */}
            <div className="col-span-2"><Campo label="Pessoa">
              <Select value={f.tipo ?? "pj"} onValueChange={(v) => trocarTipo(v as "pf" | "pj")}>
                <SelectTrigger><SelectValue /></SelectTrigger>
                <SelectContent><SelectItem value="pf">Física</SelectItem><SelectItem value="pj">Jurídica</SelectItem></SelectContent>
              </Select>
            </Campo></div>
            {/* Natureza jurídica e regime só existem para empresa — é constraint no banco. */}
            {ehPJ && (
              <div className="col-span-2"><Campo label="Tipo de empresa">
                <Select value={f.natureza_juridica ?? ""} onValueChange={(v) => setEdit({ ...f, natureza_juridica: v })}>
                  <SelectTrigger><SelectValue placeholder="Selecione" /></SelectTrigger>
                  <SelectContent>{NATUREZAS_JURIDICAS.map((n) => <SelectItem key={n.valor} value={n.valor}>{n.rotulo} — {n.descricao}</SelectItem>)}</SelectContent>
                </Select>
              </Campo></div>
            )}
            <div className={ehPJ ? "col-span-2" : "col-span-4"}><Campo label={ehPJ ? "CNPJ (só dígitos)" : "CPF (só dígitos)"}>
              <Input value={f.documento ?? ""} inputMode="numeric" onChange={(e) => setEdit({ ...f, documento: soDigitos(e.target.value, ehPJ ? 14 : 11) })} />
              <AvisoCampo texto={aviso} />
            </Campo></div>

            {/* Apelido e razão social são coisa de empresa. Pessoa física tem um
                nome só, gravado em `nome`; `razao_social` vai nula. */}
            {ehPJ ? (
              <>
                <div className="col-span-3"><Campo label="Nome (apelido interno)"><Input value={f.nome ?? ""} onChange={(e) => setEdit({ ...f, nome: e.target.value })} /></Campo></div>
                <div className="col-span-3"><Campo label="Razão social"><Input value={f.razao_social ?? ""} onChange={(e) => setEdit({ ...f, razao_social: e.target.value || null })} /></Campo></div>
              </>
            ) : (
              <div className="col-span-6"><Campo label="Nome completo"><Input value={f.nome ?? ""} onChange={(e) => setEdit({ ...f, nome: e.target.value })} /></Campo></div>
            )}

            {ehPJ && (
              <>
                <div className="col-span-2"><Campo label="Regime tributário">
                  <Select value={f.regime ?? ""} onValueChange={(v) => setEdit({ ...f, regime: v })}>
                    <SelectTrigger><SelectValue placeholder="Selecione" /></SelectTrigger>
                    <SelectContent>{REGIMES.map((r) => <SelectItem key={r.valor} value={r.valor}>{r.rotulo}</SelectItem>)}</SelectContent>
                  </Select>
                </Campo></div>
                <div className="col-span-2"><Campo label="Inscrições estaduais (vírgula)">
                  <Input value={(f.inscricoes_estaduais ?? []).join(", ")} onChange={(e) => setEdit({ ...f, inscricoes_estaduais: e.target.value.split(",").map((x) => x.trim()).filter(Boolean) })} />
                </Campo></div>
                <div className="col-span-2"><Campo label="CNAE principal"><Input value={f.cnae ?? ""} onChange={(e) => setEdit({ ...f, cnae: e.target.value || null })} placeholder="47.83-1-01" /></Campo></div>
              </>
            )}

            <div className="col-span-3"><Campo label="E-mail"><Input type="email" value={f.email ?? ""} onChange={(e) => setEdit({ ...f, email: e.target.value || null })} /></Campo></div>
            <div className="col-span-3"><Campo label="Telefone (só dígitos)"><Input value={f.telefone ?? ""} inputMode="numeric" onChange={(e) => setEdit({ ...f, telefone: soDigitos(e.target.value, 11) })} /></Campo></div>

            {/* Updater funcional: a busca de CEP chama onChange depois de um await. */}
            <CamposEndereco valor={f} onChange={(patch) => setEdit((p) => ({ ...p, ...patch }))} />

            <div className="col-span-6"><Campo label="Observação"><Input value={f.observacao ?? ""} onChange={(e) => setEdit({ ...f, observacao: e.target.value || null })} placeholder="anotação operacional" /></Campo></div>
            <div className="col-span-6 flex items-center gap-2"><input type="checkbox" checked={f.ativa ?? true} onChange={(e) => setEdit({ ...f, ativa: e.target.checked })} /><Label>Ativa</Label></div>
          </div>
          <DialogFooter>
            <Button disabled={!f.nome || !!aviso || salvar.isPending} onClick={() => salvar.mutate({
              id: f.id, tipo: f.tipo, nome: f.nome, razao_social: ehPJ ? (f.razao_social ?? null) : null,
              documento: f.documento ?? null, regime: ehPJ ? (f.regime ?? null) : null,
              natureza_juridica: ehPJ ? (f.natureza_juridica ?? null) : null,
              inscricoes_estaduais: f.inscricoes_estaduais ?? [], cnae: ehPJ ? (f.cnae ?? null) : null,
              email: f.email ?? null, telefone: f.telefone ?? null,
              cep: f.cep ?? null, logradouro: f.logradouro ?? null, numero: f.numero ?? null,
              complemento: f.complemento ?? null, bairro: f.bairro ?? null, cidade: f.cidade ?? null, uf: f.uf ?? null,
              ativa: f.ativa ?? true, observacao: f.observacao ?? null,
            })}>Salvar</Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      <ConfirmarExclusao
        aberto={!!excluir}
        onFechar={() => setExcluir(null)}
        onConfirmar={() => { if (excluir) remover.mutate(excluir.id, { onSuccess: () => setExcluir(null) }); }}
        oQue="a empresa"
        nome={excluir ? `${excluir.tipo.toUpperCase()} · ${(excluir.tipo === "pj" && excluir.razao_social) || excluir.nome}` : ""}
        processando={remover.isPending}
        aviso="Empresa com conta, lançamento ou compra não sai — nesse caso, desmarque Ativa em vez de excluir."
      />
    </>
  );
}

function Contas() {
  const entidades = useLista<Tables<"entidade">>("cad_entidades", () => supabase.from("entidade").select("*").order("nome"));
  const lista = useLista<Tables<"conta">>("cad_contas", () => supabase.from("conta").select("*").order("created_at"));
  const [edit, setEdit] = useState<Partial<Tables<"conta">> | null>(null);
  const salvar = useSalvar("cad_contas", (v) => (v.id ? supabase.from("conta").update(v as never).eq("id", v.id as string) : supabase.from("conta").insert(v as never)), () => { setEdit(null); queryClient.invalidateQueries({ queryKey: ["contas"] }); });
  const f = edit ?? {};
  const nomeEnt = (id: string) => entidades.data?.find((e) => e.id === id)?.nome ?? id;
  return (
    <>
      <div className="mb-2 flex justify-end"><Button size="sm" onClick={() => setEdit({ ativa: true, saldo_inicial: 0, data_inicial: hoje() })}>Nova conta</Button></div>
      <Table>
        <TableHeader><TableRow><TableHead>Entidade</TableHead><TableHead>Nome</TableHead><TableHead>Banco</TableHead><TableHead>Ag / Nº</TableHead><TableHead className="text-right">Saldo inicial</TableHead><TableHead>Em</TableHead><TableHead>Ativa</TableHead></TableRow></TableHeader>
        <TableBody>
          {(lista.data ?? []).map((c) => (
            <TableRow key={c.id} className="cursor-pointer" onClick={() => setEdit(c)}>
              <TableCell>{nomeEnt(c.entidade_id)}</TableCell><TableCell>{c.nome}</TableCell><TableCell>{c.banco}</TableCell><TableCell>{c.agencia} / {c.numero}</TableCell>
              <TableCell className="text-right">{brl(c.saldo_inicial)}</TableCell><TableCell>{fmtData(c.data_inicial)}</TableCell><TableCell>{c.ativa ? "sim" : "não"}</TableCell>
            </TableRow>
          ))}
        </TableBody>
      </Table>
      <Dialog open={!!edit} onOpenChange={(o) => !o && setEdit(null)}>
        <DialogContent>
          <DialogHeader><DialogTitle>{f.id ? "Editar conta" : "Nova conta"}</DialogTitle></DialogHeader>
          <div className="grid grid-cols-2 gap-3">
            <div className="col-span-2"><Campo label="Entidade">
              <Select value={f.entidade_id ?? ""} onValueChange={(v) => setEdit({ ...f, entidade_id: v })}>
                <SelectTrigger><SelectValue placeholder="Entidade" /></SelectTrigger>
                <SelectContent>{(entidades.data ?? []).map((e) => <SelectItem key={e.id} value={e.id}>{e.nome}</SelectItem>)}</SelectContent>
              </Select>
            </Campo></div>
            <Campo label="Nome"><Input value={f.nome ?? ""} onChange={(e) => setEdit({ ...f, nome: e.target.value })} /></Campo>
            <Campo label="Banco"><Input value={f.banco ?? ""} onChange={(e) => setEdit({ ...f, banco: e.target.value || null })} /></Campo>
            <Campo label="Agência"><Input value={f.agencia ?? ""} onChange={(e) => setEdit({ ...f, agencia: e.target.value || null })} /></Campo>
            <Campo label="Número"><Input value={f.numero ?? ""} onChange={(e) => setEdit({ ...f, numero: e.target.value || null })} /></Campo>
            <Campo label="Saldo inicial"><Input type="number" step="0.01" value={f.saldo_inicial ?? 0} onChange={(e) => setEdit({ ...f, saldo_inicial: Number(e.target.value) })} /></Campo>
            <Campo label="Data do saldo inicial"><Input type="date" value={f.data_inicial ?? ""} onChange={(e) => setEdit({ ...f, data_inicial: e.target.value })} /></Campo>
            <div className="col-span-2 flex items-center gap-2"><input type="checkbox" checked={f.ativa ?? true} onChange={(e) => setEdit({ ...f, ativa: e.target.checked })} /><Label>Ativa</Label></div>
          </div>
          <p className="text-xs text-muted-foreground">O saldo corrente nunca é gravado: é saldo inicial + baixas (vw_saldo_conta).</p>
          <DialogFooter><Button disabled={!f.nome || !f.entidade_id || !f.data_inicial || salvar.isPending} onClick={() => salvar.mutate({ id: f.id, entidade_id: f.entidade_id, nome: f.nome, banco: f.banco ?? null, agencia: f.agencia ?? null, numero: f.numero ?? null, saldo_inicial: f.saldo_inicial ?? 0, data_inicial: f.data_inicial, ativa: f.ativa ?? true })}>Salvar</Button></DialogFooter>
        </DialogContent>
      </Dialog>
    </>
  );
}

// ---------------------------------------------------------------- categorias
function Categorias() {
  const lista = useLista<Tables<"categoria">>("cad_categorias", () => supabase.from("categoria").select("*").order("codigo"));
  const [edit, setEdit] = useState<Partial<Tables<"categoria">> | null>(null);
  const salvar = useSalvar("cad_categorias", (v) => (v.id ? supabase.from("categoria").update(v as never).eq("id", v.id as string) : supabase.from("categoria").insert(v as never)), () => { setEdit(null); queryClient.invalidateQueries({ queryKey: ["categorias"] }); });
  const f = edit ?? {};
  return (
    <>
      <div className="mb-2 flex justify-end"><Button size="sm" onClick={() => setEdit({ natureza: "pagar", operacional: true, ativa: true })}>Nova categoria</Button></div>
      <Table>
        <TableHeader><TableRow><TableHead>Código</TableHead><TableHead>Nome</TableHead><TableHead>Natureza</TableHead><TableHead>Operacional (DRE)</TableHead><TableHead>Ativa</TableHead></TableRow></TableHeader>
        <TableBody>
          {(lista.data ?? []).map((c) => (
            <TableRow key={c.id} className="cursor-pointer" onClick={() => setEdit(c)}>
              <TableCell className="font-mono">{c.codigo}</TableCell><TableCell className={c.codigo.includes(".") ? "pl-6" : "font-medium"}>{c.nome}</TableCell>
              <TableCell>{c.natureza}</TableCell><TableCell>{c.operacional ? "sim" : "não — só caixa"}</TableCell><TableCell>{c.ativa ? "sim" : "não"}</TableCell>
            </TableRow>
          ))}
        </TableBody>
      </Table>
      <Dialog open={!!edit} onOpenChange={(o) => !o && setEdit(null)}>
        <DialogContent>
          <DialogHeader><DialogTitle>{f.id ? "Editar categoria" : "Nova categoria"}</DialogTitle></DialogHeader>
          <div className="grid grid-cols-2 gap-3">
            <Campo label="Código"><Input value={f.codigo ?? ""} onChange={(e) => setEdit({ ...f, codigo: e.target.value })} placeholder="2.6" /></Campo>
            <Campo label="Natureza">
              <Select value={f.natureza ?? "pagar"} onValueChange={(v) => setEdit({ ...f, natureza: v as "pagar" | "receber" })}>
                <SelectTrigger><SelectValue /></SelectTrigger>
                <SelectContent><SelectItem value="pagar">pagar</SelectItem><SelectItem value="receber">receber</SelectItem></SelectContent>
              </Select>
            </Campo>
            <div className="col-span-2"><Campo label="Nome"><Input value={f.nome ?? ""} onChange={(e) => setEdit({ ...f, nome: e.target.value })} /></Campo></div>
            <div className="flex items-center gap-2"><input type="checkbox" checked={f.operacional ?? true} onChange={(e) => setEdit({ ...f, operacional: e.target.checked })} /><Label>Operacional (entra no DRE)</Label></div>
            <div className="flex items-center gap-2"><input type="checkbox" checked={f.ativa ?? true} onChange={(e) => setEdit({ ...f, ativa: e.target.checked })} /><Label>Ativa</Label></div>
          </div>
          <DialogFooter><Button disabled={!f.codigo || !f.nome || salvar.isPending} onClick={() => salvar.mutate({ id: f.id, codigo: f.codigo, nome: f.nome, natureza: f.natureza, operacional: f.operacional ?? true, ativa: f.ativa ?? true })}>Salvar</Button></DialogFooter>
        </DialogContent>
      </Dialog>
    </>
  );
}

// ---------------------------------------------------------------- cotação
function Cotacao() {
  const lista = useLista<Tables<"cotacao">>("cad_cotacao", () => supabase.from("cotacao").select("*").eq("metal", "ouro").order("data", { ascending: false }).limit(60));
  const [dataC, setDataC] = useState(hoje());
  const [valor, setValor] = useState("");
  const [fonte, setFonte] = useState("");
  const salvar = useSalvar("cad_cotacao", (v) => supabase.from("cotacao").upsert(v as never, { onConflict: "metal,data" }), () => setValor(""));
  return (
    <>
      <div className="mb-3 flex items-end gap-3 rounded-md border p-3">
        <Campo label="Data"><Input type="date" value={dataC} onChange={(e) => setDataC(e.target.value)} /></Campo>
        <Campo label="R$ por grama fina"><Input type="number" step="0.01" value={valor} onChange={(e) => setValor(e.target.value)} /></Campo>
        <Campo label="Fonte"><Input value={fonte} onChange={(e) => setFonte(e.target.value)} placeholder="ex.: BM&F / refinaria" /></Campo>
        <Button disabled={!dataC || !(Number(valor) > 0) || salvar.isPending} onClick={() => salvar.mutate({ metal: "ouro", data: dataC, valor_grama_fina: Number(valor), fonte: fonte || null })}>Registrar</Button>
      </div>
      <p className="mb-2 text-xs text-muted-foreground">Sem cotação, as regras de preço por grama fina não avaliam nada (silenciam de propósito). Últimos 60 registros.</p>
      <Table>
        <TableHeader><TableRow><TableHead>Data</TableHead><TableHead className="text-right">R$ / g fina</TableHead><TableHead>Fonte</TableHead></TableRow></TableHeader>
        <TableBody>{(lista.data ?? []).map((c) => <TableRow key={c.id}><TableCell>{fmtData(c.data)}</TableCell><TableCell className="text-right">{brl(c.valor_grama_fina)}</TableCell><TableCell>{c.fonte}</TableCell></TableRow>)}</TableBody>
      </Table>
    </>
  );
}

// ---------------------------------------------------------------- fornecedores
export function Fornecedores() {
  const lista = useListaToda<Tables<"fornecedor">>("cad_fornecedores", "fornecedor");
  const [edit, setEdit] = useState<Partial<Tables<"fornecedor">> | null>(null);
  const salvar = useSalvar("cad_fornecedores", (v) => (v.id ? supabase.from("fornecedor").update(v as never).eq("id", v.id as string) : supabase.from("fornecedor").insert(v as never)), () => setEdit(null));
  const [excluir, setExcluir] = useState<Tables<"fornecedor"> | null>(null);
  const remover = useExcluir("cad_fornecedores", "fornecedor", "este fornecedor");
  const f = edit ?? {};
  const ehPF = f.tipo_pessoa === "pf";
  const aviso = avisoDocumento(f.documento, !ehPF);

  // Trocar para PJ zera RG e nascimento. Sem isso o salvamento bateria nas
  // constraints fornecedor_rg_so_pf / fornecedor_nascimento_so_pf e o toast
  // mostraria erro cru do Postgres.
  function trocarTipo(v: "pf" | "pj") {
    setEdit({ ...f, tipo_pessoa: v, documento: null, rg: v === "pf" ? (f.rg ?? null) : null, data_nascimento: v === "pf" ? (f.data_nascimento ?? null) : null });
  }

  return (
    <>
      <div className="mb-2 flex justify-end"><Button size="sm" onClick={() => setEdit({ tipo_pessoa: "pj", ativo: true })}>Novo fornecedor</Button></div>
      <Table>
        <TableHeader><TableRow><TableHead>Código</TableHead><TableHead>Nome</TableHead><TableHead>Fantasia</TableHead><TableHead>Documento</TableHead><TableHead>Cidade/UF</TableHead><TableHead>Situação</TableHead><TableHead /></TableRow></TableHeader>
        <TableBody>
          {(lista.data ?? []).map((x) => (
            <TableRow key={x.id} className="cursor-pointer" onClick={() => setEdit(x)}>
              <TableCell className="font-mono text-xs">{x.codigo}</TableCell>
              <TableCell>{x.nome}</TableCell>
              <TableCell className="text-xs text-muted-foreground">{x.nome_fantasia ?? "—"}</TableCell>
              <TableCell className="font-mono text-xs">{x.documento ? fmtDocumento(x.documento) : "—"}</TableCell>
              <TableCell className="text-xs">{x.cidade ? x.cidade + (x.uf ? "/" + x.uf : "") : "—"}</TableCell>
              <TableCell>{x.ativo ? "ativo" : "inativo"}</TableCell>
              <TableCell className="text-right">
                <Button variant="ghost" size="sm" className="h-7 px-2" onClick={(e) => { e.stopPropagation(); setExcluir(x); }}>Excluir</Button>
              </TableCell>
            </TableRow>
          ))}
          {lista.data?.length === 0 && <TableRow><TableCell colSpan={7} className="text-sm text-muted-foreground">Nenhum fornecedor cadastrado.</TableCell></TableRow>}
        </TableBody>
      </Table>

      <Dialog open={!!edit} onOpenChange={(o) => !o && setEdit(null)}>
        <DialogContent className="max-h-[85vh] overflow-y-auto sm:max-w-3xl">
          <DialogHeader><DialogTitle>{f.id ? "Editar fornecedor" : "Novo fornecedor"}</DialogTitle></DialogHeader>
          <FornecedorCampos f={f} setEdit={setEdit} ehPF={ehPF} trocarTipo={trocarTipo} />
          {f.id && <ContatosFornecedor fornecedorId={f.id} />}
          <DialogFooter>
            <Button disabled={!f.nome || !!aviso || salvar.isPending} onClick={() => salvar.mutate(payloadFornecedor(f, ehPF))}>Salvar</Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      <ConfirmarExclusao
        aberto={!!excluir}
        onFechar={() => setExcluir(null)}
        onConfirmar={() => { if (excluir) remover.mutate(excluir.id, { onSuccess: () => setExcluir(null) }); }}
        oQue="o fornecedor"
        nome={excluir ? `${excluir.codigo} · ${excluir.nome}` : ""}
        processando={remover.isPending}
      />
    </>
  );
}

/** O que vai para o banco. Os campos de PF são zerados em PJ, e vice-versa. */
export function payloadFornecedor(f: Partial<Tables<"fornecedor">>, ehPF: boolean) {
  return {
    id: f.id,
    // `codigo` vazio é de propósito: o trigger do banco preenche. Mandar "" em
    // vez de null faria o trigger achar que veio valor.
    codigo: f.codigo?.trim() || null,
    tipo_pessoa: f.tipo_pessoa ?? "pj",
    nome: f.nome, nome_fantasia: f.nome_fantasia ?? null,
    documento: f.documento ?? null,
    inscricao_estadual: f.inscricao_estadual ?? null,
    contribuinte: f.contribuinte ?? null,
    rg: ehPF ? (f.rg ?? null) : null,
    data_nascimento: ehPF ? (f.data_nascimento ?? null) : null,
    cep: f.cep ?? null, logradouro: f.logradouro ?? null, numero: f.numero ?? null,
    complemento: f.complemento ?? null, bairro: f.bairro ?? null, cidade: f.cidade ?? null, uf: f.uf ?? null,
    email: f.email ?? null, email_nfe: f.email_nfe ?? null, celular: f.celular ?? null, fone: f.fone ?? null,
    ativo: f.ativo ?? true, observacao: f.observacao ?? null,
  };
}

/** Os campos do fornecedor. Fora do dialog para o cadastro rápido reusar. */
export function FornecedorCampos({ f, setEdit, ehPF, trocarTipo }: {
  f: Partial<Tables<"fornecedor">>;
  setEdit: Dispatch<SetStateAction<Partial<Tables<"fornecedor">> | null>>;
  ehPF: boolean;
  trocarTipo: (v: "pf" | "pj") => void;
}) {
  return (
    <div className="grid grid-cols-6 gap-3">
      <div className="col-span-1"><Campo label="Código"><Input value={f.codigo ?? ""} onChange={(e) => setEdit({ ...f, codigo: e.target.value })} placeholder="auto" /></Campo></div>
      <div className="col-span-2"><Campo label="Tipo de pessoa">
        <Select value={f.tipo_pessoa ?? "pj"} onValueChange={(v) => trocarTipo(v as "pf" | "pj")}>
          <SelectTrigger><SelectValue /></SelectTrigger>
          <SelectContent><SelectItem value="pf">Pessoa Física</SelectItem><SelectItem value="pj">Pessoa Jurídica</SelectItem></SelectContent>
        </Select>
      </Campo></div>
      <div className="col-span-3"><Campo label={ehPF ? "CPF (só dígitos)" : "CNPJ (só dígitos)"}>
        <Input value={f.documento ?? ""} inputMode="numeric" onChange={(e) => setEdit({ ...f, documento: soDigitos(e.target.value, ehPF ? 11 : 14) })} />
        <AvisoCampo texto={avisoDocumento(f.documento, !ehPF)} />
      </Campo></div>

      <div className="col-span-3"><Campo label={ehPF ? "Nome completo" : "Razão social"}><Input value={f.nome ?? ""} onChange={(e) => setEdit({ ...f, nome: e.target.value })} /></Campo></div>
      <div className="col-span-3"><Campo label="Nome fantasia"><Input value={f.nome_fantasia ?? ""} onChange={(e) => setEdit({ ...f, nome_fantasia: e.target.value || null })} /></Campo></div>

      <div className="col-span-2"><Campo label="Inscrição estadual"><Input value={f.inscricao_estadual ?? ""} onChange={(e) => setEdit({ ...f, inscricao_estadual: e.target.value || null })} placeholder="ou ISENTO" /></Campo></div>
      <div className="col-span-4"><Campo label="Contribuinte de ICMS">
        <Select value={f.contribuinte ?? ""} onValueChange={(v) => setEdit({ ...f, contribuinte: v })}>
          <SelectTrigger><SelectValue placeholder="Selecione" /></SelectTrigger>
          <SelectContent>{CONTRIBUINTE.map((c) => <SelectItem key={c.valor} value={c.valor}>{c.rotulo}</SelectItem>)}</SelectContent>
        </Select>
      </Campo></div>

      {/* RG e nascimento só existem para pessoa física — é constraint no banco. */}
      {ehPF && (
        <>
          <div className="col-span-3"><Campo label="RG"><Input value={f.rg ?? ""} onChange={(e) => setEdit({ ...f, rg: e.target.value || null })} /></Campo></div>
          <div className="col-span-3"><Campo label="Data de nascimento"><Input type="date" value={f.data_nascimento ?? ""} onChange={(e) => setEdit({ ...f, data_nascimento: e.target.value || null })} /></Campo></div>
        </>
      )}

      <CamposEndereco valor={f} onChange={(patch) => setEdit((p) => ({ ...p, ...patch }))} />

      <div className="col-span-3"><Campo label="E-mail"><Input type="email" value={f.email ?? ""} onChange={(e) => setEdit({ ...f, email: e.target.value || null })} /></Campo></div>
      <div className="col-span-3"><Campo label="E-mail para envio da NF-e"><Input type="email" value={f.email_nfe ?? ""} onChange={(e) => setEdit({ ...f, email_nfe: e.target.value || null })} /></Campo></div>
      <div className="col-span-3"><Campo label="Celular (só dígitos)"><Input value={f.celular ?? ""} inputMode="numeric" onChange={(e) => setEdit({ ...f, celular: soDigitos(e.target.value, 11) })} /></Campo></div>
      <div className="col-span-3"><Campo label="Fone (só dígitos)"><Input value={f.fone ?? ""} inputMode="numeric" onChange={(e) => setEdit({ ...f, fone: soDigitos(e.target.value, 11) })} /></Campo></div>

      <div className="col-span-6"><Campo label="Observações"><Input value={f.observacao ?? ""} onChange={(e) => setEdit({ ...f, observacao: e.target.value || null })} /></Campo></div>
      <div className="col-span-6 flex items-center gap-2"><input type="checkbox" checked={f.ativo ?? true} onChange={(e) => setEdit({ ...f, ativo: e.target.checked })} /><Label>Ativo</Label></div>
    </div>
  );
}

/** Contatos adicionais. O principal fica na própria linha do fornecedor. */
function ContatosFornecedor({ fornecedorId }: { fornecedorId: string }) {
  const chave = `cad_fornecedor_contatos_${fornecedorId}`;
  const lista = useLista<Tables<"fornecedor_contato">>(chave, () => supabase.from("fornecedor_contato").select("*").eq("fornecedor_id", fornecedorId).order("created_at"));
  const [novo, setNovo] = useState<Partial<Tables<"fornecedor_contato">> | null>(null);
  const salvar = useSalvar(chave, (v) => (v.id ? supabase.from("fornecedor_contato").update(v as never).eq("id", v.id as string) : supabase.from("fornecedor_contato").insert(v as never)), () => setNovo(null));
  const remover = useSalvar(chave, (v) => supabase.from("fornecedor_contato").delete().eq("id", v.id as string), () => {});
  const c = novo ?? {};

  return (
    <div className="mt-2 rounded-md border p-3">
      <div className="mb-2 flex items-center justify-between">
        <Label>Contatos adicionais</Label>
        <Button type="button" size="sm" variant="outline" onClick={() => setNovo({ fornecedor_id: fornecedorId })}>Adicionar contato</Button>
      </div>
      {(lista.data ?? []).length === 0 && !novo && <p className="text-xs text-muted-foreground">Nenhum contato adicional.</p>}
      {(lista.data ?? []).map((x) => (
        <div key={x.id} className="flex items-center justify-between border-b py-1.5 text-sm last:border-0">
          <div className="min-w-0">
            <span className="font-medium">{x.nome}</span>
            {x.tipo && <span className="ml-2 text-xs text-muted-foreground">{x.tipo}</span>}
            <div className="truncate text-xs text-muted-foreground">{[x.email, x.telefone && fmtTelefone(x.telefone), x.observacao].filter(Boolean).join(" · ")}</div>
          </div>
          <div className="flex shrink-0 gap-1">
            <Button type="button" variant="ghost" size="sm" className="h-7 px-2" onClick={() => setNovo(x)}>Editar</Button>
            <Button type="button" variant="ghost" size="sm" className="h-7 px-2" onClick={() => remover.mutate({ id: x.id })}>Remover</Button>
          </div>
        </div>
      ))}
      {novo && (
        <div className="mt-2 grid grid-cols-6 gap-2 rounded-md bg-muted/40 p-2">
          <div className="col-span-2"><Campo label="Tipo"><Input value={c.tipo ?? ""} onChange={(e) => setNovo({ ...c, tipo: e.target.value || null })} placeholder="financeiro" /></Campo></div>
          <div className="col-span-4"><Campo label="Nome"><Input value={c.nome ?? ""} onChange={(e) => setNovo({ ...c, nome: e.target.value })} /></Campo></div>
          <div className="col-span-3"><Campo label="E-mail"><Input type="email" value={c.email ?? ""} onChange={(e) => setNovo({ ...c, email: e.target.value || null })} /></Campo></div>
          <div className="col-span-3"><Campo label="Telefone (só dígitos)"><Input value={c.telefone ?? ""} inputMode="numeric" onChange={(e) => setNovo({ ...c, telefone: soDigitos(e.target.value, 11) })} /></Campo></div>
          <div className="col-span-6"><Campo label="Informações do contato"><Input value={c.observacao ?? ""} onChange={(e) => setNovo({ ...c, observacao: e.target.value || null })} /></Campo></div>
          <div className="col-span-6 flex gap-2">
            <Button type="button" size="sm" disabled={!c.nome || salvar.isPending} onClick={() => salvar.mutate({ id: c.id, fornecedor_id: fornecedorId, tipo: c.tipo ?? null, nome: c.nome, email: c.email ?? null, telefone: c.telefone ?? null, observacao: c.observacao ?? null })}>Salvar contato</Button>
            <Button type="button" size="sm" variant="ghost" onClick={() => setNovo(null)}>Cancelar</Button>
          </div>
        </div>
      )}
    </div>
  );
}

// ---------------------------------------------------------------- clientes
// Quem COMPRA da Dex Gold. Não confundir com `pessoa`, que é quem VENDE ouro no
// balcão — cadastros separados de propósito: pessoa tem CPF obrigatório e a
// regra do teto de isenção, e cliente PJ não caberia lá.
function Clientes() {
  const lista = useListaToda<Tables<"cliente">>("cad_clientes", "cliente");
  const [edit, setEdit] = useState<Partial<Tables<"cliente">> | null>(null);
  const [excluir, setExcluir] = useState<Tables<"cliente"> | null>(null);
  const salvar = useSalvar("cad_clientes", (v) => (v.id ? supabase.from("cliente").update(v as never).eq("id", v.id as string) : supabase.from("cliente").insert(v as never)), () => setEdit(null));
  const remover = useExcluir("cad_clientes", "cliente", "este cliente");
  const f = edit ?? {};
  const ehPF = (f.tipo_pessoa ?? "pf") === "pf";
  const aviso = avisoDocumento(f.documento, !ehPF);

  function trocarTipo(v: "pf" | "pj") {
    setEdit({ ...f, tipo_pessoa: v, documento: null, rg: v === "pf" ? (f.rg ?? null) : null, data_nascimento: v === "pf" ? (f.data_nascimento ?? null) : null });
  }

  return (
    <>
      <div className="mb-2 flex justify-end"><Button size="sm" onClick={() => setEdit({ tipo_pessoa: "pf", ativo: true })}>Novo cliente</Button></div>
      <Table>
        <TableHeader><TableRow><TableHead>Código</TableHead><TableHead>Nome</TableHead><TableHead>Documento</TableHead><TableHead>Cidade/UF</TableHead><TableHead>Contato</TableHead><TableHead>Situação</TableHead><TableHead /></TableRow></TableHeader>
        <TableBody>
          {(lista.data ?? []).map((x) => (
            <TableRow key={x.id} className="cursor-pointer" onClick={() => setEdit(x)}>
              <TableCell className="font-mono text-xs">{x.codigo}</TableCell>
              <TableCell>{x.nome}</TableCell>
              <TableCell className="font-mono text-xs">{x.documento ? fmtDocumento(x.documento) : "—"}</TableCell>
              <TableCell className="text-xs">{x.cidade ? x.cidade + (x.uf ? "/" + x.uf : "") : "—"}</TableCell>
              <TableCell className="text-xs text-muted-foreground">{x.celular ? fmtTelefone(x.celular) : (x.email ?? "—")}</TableCell>
              <TableCell>{x.ativo ? "ativo" : "inativo"}</TableCell>
              <TableCell className="text-right">
                <Button variant="ghost" size="sm" className="h-7 px-2" onClick={(e) => { e.stopPropagation(); setExcluir(x); }}>Excluir</Button>
              </TableCell>
            </TableRow>
          ))}
          {lista.data?.length === 0 && <TableRow><TableCell colSpan={7} className="text-sm text-muted-foreground">Nenhum cliente cadastrado.</TableCell></TableRow>}
        </TableBody>
      </Table>

      <Dialog open={!!edit} onOpenChange={(o) => !o && setEdit(null)}>
        <DialogContent className="max-h-[85vh] overflow-y-auto sm:max-w-3xl">
          <DialogHeader><DialogTitle>{f.id ? "Editar cliente" : "Novo cliente"}</DialogTitle></DialogHeader>
          <div className="grid grid-cols-6 gap-3">
            <div className="col-span-1"><Campo label="Código"><Input value={f.codigo ?? ""} onChange={(e) => setEdit({ ...f, codigo: e.target.value })} placeholder="auto" /></Campo></div>
            <div className="col-span-2"><Campo label="Tipo de pessoa">
              <Select value={f.tipo_pessoa ?? "pf"} onValueChange={(v) => trocarTipo(v as "pf" | "pj")}>
                <SelectTrigger><SelectValue /></SelectTrigger>
                <SelectContent><SelectItem value="pf">Pessoa Física</SelectItem><SelectItem value="pj">Pessoa Jurídica</SelectItem></SelectContent>
              </Select>
            </Campo></div>
            <div className="col-span-3"><Campo label={ehPF ? "CPF (só dígitos)" : "CNPJ (só dígitos)"}>
              <Input value={f.documento ?? ""} inputMode="numeric" onChange={(e) => setEdit({ ...f, documento: soDigitos(e.target.value, ehPF ? 11 : 14) })} />
              <AvisoCampo texto={aviso} />
            </Campo></div>

            <div className="col-span-3"><Campo label={ehPF ? "Nome completo" : "Razão social"}><Input value={f.nome ?? ""} onChange={(e) => setEdit({ ...f, nome: e.target.value })} /></Campo></div>
            <div className="col-span-3"><Campo label="Nome fantasia"><Input value={f.nome_fantasia ?? ""} onChange={(e) => setEdit({ ...f, nome_fantasia: e.target.value || null })} /></Campo></div>

            {/* RG e nascimento só existem para pessoa física — é constraint no banco. */}
            {ehPF ? (
              <>
                <div className="col-span-3"><Campo label="RG"><Input value={f.rg ?? ""} onChange={(e) => setEdit({ ...f, rg: e.target.value || null })} /></Campo></div>
                <div className="col-span-3"><Campo label="Data de nascimento"><Input type="date" value={f.data_nascimento ?? ""} onChange={(e) => setEdit({ ...f, data_nascimento: e.target.value || null })} /></Campo></div>
              </>
            ) : (
              <>
                <div className="col-span-2"><Campo label="Inscrição estadual"><Input value={f.inscricao_estadual ?? ""} onChange={(e) => setEdit({ ...f, inscricao_estadual: e.target.value || null })} placeholder="ou ISENTO" /></Campo></div>
                <div className="col-span-4"><Campo label="Contribuinte de ICMS">
                  <Select value={f.contribuinte ?? ""} onValueChange={(v) => setEdit({ ...f, contribuinte: v })}>
                    <SelectTrigger><SelectValue placeholder="Selecione" /></SelectTrigger>
                    <SelectContent>{CONTRIBUINTE.map((c) => <SelectItem key={c.valor} value={c.valor}>{c.rotulo}</SelectItem>)}</SelectContent>
                  </Select>
                </Campo></div>
              </>
            )}

            <CamposEndereco valor={f} onChange={(patch) => setEdit((p) => ({ ...p, ...patch }))} />

            <div className="col-span-3"><Campo label="E-mail"><Input type="email" value={f.email ?? ""} onChange={(e) => setEdit({ ...f, email: e.target.value || null })} /></Campo></div>
            <div className="col-span-3"><Campo label="E-mail para envio da NF-e"><Input type="email" value={f.email_nfe ?? ""} onChange={(e) => setEdit({ ...f, email_nfe: e.target.value || null })} /></Campo></div>
            <div className="col-span-3"><Campo label="Celular (só dígitos)"><Input value={f.celular ?? ""} inputMode="numeric" onChange={(e) => setEdit({ ...f, celular: soDigitos(e.target.value, 11) })} /></Campo></div>
            <div className="col-span-3"><Campo label="Fone (só dígitos)"><Input value={f.fone ?? ""} inputMode="numeric" onChange={(e) => setEdit({ ...f, fone: soDigitos(e.target.value, 11) })} /></Campo></div>

            <div className="col-span-6"><Campo label="Observações"><Input value={f.observacao ?? ""} onChange={(e) => setEdit({ ...f, observacao: e.target.value || null })} /></Campo></div>
            <div className="col-span-6 flex items-center gap-2"><input type="checkbox" checked={f.ativo ?? true} onChange={(e) => setEdit({ ...f, ativo: e.target.checked })} /><Label>Ativo</Label></div>
          </div>
          <DialogFooter>
            <Button disabled={!f.nome || !!aviso || salvar.isPending} onClick={() => salvar.mutate({
              id: f.id, codigo: f.codigo?.trim() || null, tipo_pessoa: f.tipo_pessoa ?? "pf",
              nome: f.nome, nome_fantasia: f.nome_fantasia ?? null, documento: f.documento ?? null,
              inscricao_estadual: ehPF ? null : (f.inscricao_estadual ?? null),
              contribuinte: ehPF ? null : (f.contribuinte ?? null),
              rg: ehPF ? (f.rg ?? null) : null, data_nascimento: ehPF ? (f.data_nascimento ?? null) : null,
              cep: f.cep ?? null, logradouro: f.logradouro ?? null, numero: f.numero ?? null,
              complemento: f.complemento ?? null, bairro: f.bairro ?? null, cidade: f.cidade ?? null, uf: f.uf ?? null,
              email: f.email ?? null, email_nfe: f.email_nfe ?? null, celular: f.celular ?? null, fone: f.fone ?? null,
              ativo: f.ativo ?? true, observacao: f.observacao ?? null,
            })}>Salvar</Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      <ConfirmarExclusao
        aberto={!!excluir}
        onFechar={() => setExcluir(null)}
        onConfirmar={() => { if (excluir) remover.mutate(excluir.id, { onSuccess: () => setExcluir(null) }); }}
        oQue="o cliente"
        nome={excluir ? `${excluir.codigo} · ${excluir.nome}` : ""}
        processando={remover.isPending}
      />
    </>
  );
}

// ---------------------------------------------------------------- parâmetros (leitura)
function Parametros() {
  const lista = useLista<Tables<"parametro">>("cad_parametros", () => supabase.from("parametro").select("*").order("chave").order("vigencia_ini", { ascending: false }));
  return (
    <Table>
      <TableHeader><TableRow><TableHead>Chave</TableHead><TableHead className="text-right">Valor</TableHead><TableHead>Vigência</TableHead><TableHead>De onde vem o número</TableHead></TableRow></TableHeader>
      <TableBody>
        {(lista.data ?? []).map((p) => (
          <TableRow key={p.id}>
            <TableCell className="font-mono text-xs">{p.chave}</TableCell>
            <TableCell className="text-right font-medium">{num(p.valor, p.valor % 1 === 0 ? 0 : 2)}</TableCell>
            <TableCell className="whitespace-nowrap">{fmtData(p.vigencia_ini)} → {p.vigencia_fim ? fmtData(p.vigencia_fim) : "aberta"}</TableCell>
            <TableCell className="text-sm text-muted-foreground">{p.observacao}</TableCell>
          </TableRow>
        ))}
      </TableBody>
    </Table>
  );
}

export default function Cadastros() {
  // A aba vai na URL (?aba=): o retorno do Bling cai direto em Integrações.
  const [params, setParams] = useSearchParams();
  const aba = params.get("aba") ?? "entidades";
  return (
    <div className="space-y-4">
      <h1 className="titulo-pagina">Cadastros</h1>
      <Tabs value={aba} onValueChange={(v) => setParams({ aba: v }, { replace: true })}>
        <TabsList>
          <TabsTrigger value="entidades">Empresas e sócios</TabsTrigger>
          <TabsTrigger value="contas">Contas</TabsTrigger>
          <TabsTrigger value="categorias">Categorias</TabsTrigger><TabsTrigger value="fornecedores">Fornecedores</TabsTrigger><TabsTrigger value="clientes">Clientes</TabsTrigger>
          <TabsTrigger value="cotacao">Cotação do ouro</TabsTrigger>
          <TabsTrigger value="parametros">Parâmetros</TabsTrigger>
          <TabsTrigger value="integracoes">Integrações</TabsTrigger>
          <TabsTrigger value="usuarios">Usuários</TabsTrigger>
        </TabsList>
        <div className="mt-3 rounded-md border bg-background p-4">
          <TabsContent value="entidades"><Entidades /></TabsContent>
          <TabsContent value="contas"><Contas /></TabsContent>
          <TabsContent value="categorias"><Categorias /></TabsContent>
          <TabsContent value="fornecedores">
            <Fornecedores />
          </TabsContent>
          <TabsContent value="clientes">
            <Clientes />
          </TabsContent>
          <TabsContent value="cotacao"><Cotacao /></TabsContent>
          <TabsContent value="parametros"><Parametros /></TabsContent>
          <TabsContent value="integracoes"><IntegracoesBling /></TabsContent>
          <TabsContent value="usuarios"><Usuarios /></TabsContent>
        </div>
      </Tabs>
    </div>
  );
}
