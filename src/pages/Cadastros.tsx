import { useEffect, useState, type ReactNode } from "react";
import { keepPreviousData, useMutation, useQuery } from "@tanstack/react-query";
import { useSearchParams } from "react-router-dom";
import { toast } from "sonner";
import { supabase, type Tables } from "@/integrations/supabase/client";
import { queryClient } from "@/lib/queryClient";
import { brl, data as fmtData, documento as fmtDocumento, hoje, telefone as fmtTelefone } from "@/lib/format";
import { NATUREZAS_JURIDICAS, REGIMES, rotuloNaturezaJuridica, rotuloRegime } from "@/lib/entidade";
import { CONTRIBUINTE } from "@/lib/fornecedor";
import { mensagemErro } from "@/lib/erros";
import { useAuth } from "@/hooks/useAuth";
import { CamposEndereco } from "@/components/CamposEndereco";
import { ConfirmarExclusao } from "@/components/ConfirmarExclusao";
import { Tabs, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { BolinhaCor, SeletorCor } from "@/client/aurora/SeletorCor";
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

// Cliente vem da importação de NF e cresce sozinho: a lista é paginada no banco
// (50 por página, com busca), não carregada inteira (13/11/2026).
const POR_PAGINA = 50;

function useClientesPagina(busca: string, pagina: number, tipo: "pf" | "pj") {
  return useQuery({
    queryKey: ["cad_clientes", tipo, busca, pagina],
    placeholderData: keepPreviousData,
    queryFn: async () => {
      let q = supabase.from("cliente").select("*", { count: "exact" }).eq("tipo_pessoa", tipo);
      const termo = busca.trim().replace(/[%,()]/g, " ");
      if (termo) {
        const digitos = termo.replace(/\D/g, "");
        q = q.or([`nome.ilike.%${termo}%`, `nome_fantasia.ilike.%${termo}%`, `codigo.ilike.%${termo}%`, ...(digitos.length >= 3 ? [`documento.ilike.%${digitos}%`] : [])].join(","));
      }
      const de = pagina * POR_PAGINA;
      const { data, error, count } = await q.order("nome").order("id").range(de, de + POR_PAGINA - 1);
      if (error) throw new Error(error.message);
      return { linhas: data ?? [], total: count ?? 0 };
    },
  });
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
                <Button variant="ghost" size="sm" className="alvo-toque h-7 px-2" onClick={(ev) => { ev.stopPropagation(); setExcluir(e); }}>Excluir</Button>
              </TableCell>
            </TableRow>
          ))}
        </TableBody>
      </Table>
      <Dialog open={!!edit} onOpenChange={(o) => !o && setEdit(null)}>
        <DialogContent className="max-h-[85dvh] overflow-y-auto sm:max-w-2xl">
          <DialogHeader><DialogTitle>{f.id ? "Editar entidade" : "Nova entidade"}</DialogTitle></DialogHeader>
          <div className="grid grid-cols-6 gap-3 max-sm:[&>*]:!col-span-6">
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
  // "Paga as compras" é uma por empresa (9070): marcar esta desmarca as outras antes de gravar.
  const salvar = useSalvar("cad_contas", async (v) => {
    if (v.paga_compras) {
      let q = supabase.from("conta").update({ paga_compras: false }).eq("entidade_id", v.entidade_id as string).eq("paga_compras", true);
      if (v.id) q = q.neq("id", v.id as string);
      const { error } = await q;
      if (error) return { error };
    }
    return v.id ? supabase.from("conta").update(v as never).eq("id", v.id as string) : supabase.from("conta").insert(v as never);
  }, () => { setEdit(null); queryClient.invalidateQueries({ queryKey: ["contas"] }); });
  const f = edit ?? {};
  const nomeEnt = (id: string) => entidades.data?.find((e) => e.id === id)?.nome ?? id;
  return (
    <>
      <div className="mb-2 flex justify-end"><Button size="sm" onClick={() => setEdit({ ativa: true, saldo_inicial: 0, data_inicial: hoje() })}>Nova conta</Button></div>
      <Table>
        <TableHeader><TableRow><TableHead>Entidade</TableHead><TableHead>Nome</TableHead><TableHead>Banco</TableHead><TableHead>Ag / Nº</TableHead><TableHead className="text-right">Saldo inicial</TableHead><TableHead>Em</TableHead><TableHead>Paga compras</TableHead><TableHead>Ativa</TableHead></TableRow></TableHeader>
        <TableBody>
          {(lista.data ?? []).map((c) => (
            <TableRow key={c.id} className="cursor-pointer" onClick={() => setEdit(c)}>
              <TableCell>{nomeEnt(c.entidade_id)}</TableCell><TableCell>{c.nome}</TableCell><TableCell>{c.banco}</TableCell><TableCell>{c.agencia} / {c.numero}</TableCell>
              <TableCell className="text-right">{brl(c.saldo_inicial)}</TableCell><TableCell>{fmtData(c.data_inicial)}</TableCell><TableCell>{c.paga_compras ? "sim" : ""}</TableCell><TableCell>{c.ativa ? "sim" : "não"}</TableCell>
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
            <div className="col-span-2 space-y-1">
              <label className="flex items-center gap-2 text-sm font-medium">
                <input type="checkbox" checked={f.paga_compras ?? false} onChange={(e) => setEdit({ ...f, paga_compras: e.target.checked })} />
                Paga as compras de ouro
              </label>
              <p className="text-xs text-muted-foreground">As compras novas desta empresa saem desta conta. Só uma por empresa; as compras já feitas não mudam.</p>
            </div>
          </div>
          <p className="text-xs text-muted-foreground">O saldo corrente nunca é gravado: é saldo inicial + baixas (vw_saldo_conta).</p>
          <DialogFooter><Button disabled={!f.nome || !f.entidade_id || !f.data_inicial || salvar.isPending} onClick={() => salvar.mutate({ id: f.id, entidade_id: f.entidade_id, nome: f.nome, banco: f.banco ?? null, agencia: f.agencia ?? null, numero: f.numero ?? null, saldo_inicial: f.saldo_inicial ?? 0, data_inicial: f.data_inicial, ativa: f.ativa ?? true, paga_compras: (f.ativa ?? true) && (f.paga_compras ?? false) })}>Salvar</Button></DialogFooter>
        </DialogContent>
      </Dialog>
    </>
  );
}

// ---------------------------------------------------------------- clientes
// Quem COMPRA da Dex Gold. Não confundir com `pessoa`, que é quem VENDE ouro no
// balcão — cadastros separados de propósito: pessoa tem CPF obrigatório e a
// regra do teto de isenção, e cliente PJ não caberia lá.
function Clientes({ somenteLeitura }: { somenteLeitura: boolean }) {
  const [buscaDigitada, setBuscaDigitada] = useState("");
  const [busca, setBusca] = useState("");
  const [pagina, setPagina] = useState(0);
  const [tipoLista, setTipoLista] = useState<"pf" | "pj">("pj");
  useEffect(() => {
    const t = setTimeout(() => { setBusca(buscaDigitada); setPagina(0); }, 300);
    return () => clearTimeout(t);
  }, [buscaDigitada]);
  const lista = useClientesPagina(busca, pagina, tipoLista);
  const total = lista.data?.total ?? 0;
  const ultimaPagina = Math.max(0, Math.ceil(total / POR_PAGINA) - 1);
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
      <Tabs value={tipoLista} onValueChange={(v) => { setTipoLista(v as "pf" | "pj"); setPagina(0); }} className="mb-3">
        <TabsList>
          <TabsTrigger value="pj">Pessoa Jurídica</TabsTrigger>
          <TabsTrigger value="pf">Pessoa Física</TabsTrigger>
        </TabsList>
      </Tabs>
      <div className="mb-3 flex flex-wrap items-center gap-2">
        <Input className="w-full sm:w-80" value={buscaDigitada} onChange={(e) => setBuscaDigitada(e.target.value)} placeholder="Buscar por nome, código ou CPF/CNPJ…" aria-label="Buscar cliente" />
        <span className="text-sm tabular-nums text-muted-foreground" aria-live="polite">{lista.isSuccess ? `${total} cliente${total === 1 ? "" : "s"}` : "Carregando…"}</span>
        {!somenteLeitura && <Button size="sm" className="ml-auto" onClick={() => setEdit({ tipo_pessoa: tipoLista, ativo: true })}>Novo cliente</Button>}
      </div>
      <Table>
        <TableHeader><TableRow><TableHead>Código</TableHead><TableHead>Nome</TableHead><TableHead>Documento</TableHead><TableHead>Cidade/UF</TableHead><TableHead>Contato</TableHead><TableHead>Situação</TableHead>{!somenteLeitura && <TableHead />}</TableRow></TableHeader>
        <TableBody>
          {(lista.data?.linhas ?? []).map((x) => (
            <TableRow key={x.id} className="cursor-pointer" onClick={() => setEdit(x)}>
              <TableCell className="font-mono text-xs">{x.codigo}</TableCell>
              <TableCell>{x.compra_ouro && <BolinhaCor cor={x.cor} className="mr-2" />}{x.nome}</TableCell>
              <TableCell className="font-mono text-xs">{x.documento ? fmtDocumento(x.documento) : "—"}</TableCell>
              <TableCell className="text-xs">{x.cidade ? x.cidade + (x.uf ? "/" + x.uf : "") : "—"}</TableCell>
              <TableCell className="text-xs text-muted-foreground">{x.celular ? fmtTelefone(x.celular) : (x.email ?? "—")}</TableCell>
              <TableCell>
                {x.ativo ? "ativo" : "inativo"}
                {x.compra_ouro && <div className="text-xs text-muted-foreground">compra nosso ouro</div>}
              </TableCell>
              {!somenteLeitura && (
                <TableCell className="text-right">
                  <Button variant="ghost" size="sm" className="alvo-toque h-7 px-2" onClick={(e) => { e.stopPropagation(); setExcluir(x); }}>Excluir</Button>
                </TableCell>
              )}
            </TableRow>
          ))}
          {lista.isSuccess && total === 0 && <TableRow><TableCell colSpan={7} className="text-sm text-muted-foreground">{busca ? `Nenhum cliente encontrado para “${busca}”.` : "Nenhum cliente cadastrado."}</TableCell></TableRow>}
        </TableBody>
      </Table>
      {total > POR_PAGINA && (
        <div className="mt-3 flex items-center justify-end gap-2 text-sm">
          <span className="tabular-nums text-muted-foreground">{pagina * POR_PAGINA + 1}–{Math.min(total, (pagina + 1) * POR_PAGINA)} de {total}</span>
          <Button size="sm" variant="outline" disabled={pagina === 0} onClick={() => setPagina((n) => n - 1)}>Anterior</Button>
          <Button size="sm" variant="outline" disabled={pagina >= ultimaPagina} onClick={() => setPagina((n) => n + 1)}>Próxima</Button>
        </div>
      )}

      <Dialog open={!!edit} onOpenChange={(o) => !o && setEdit(null)}>
        <DialogContent className="max-h-[85dvh] overflow-y-auto sm:max-w-3xl">
          <DialogHeader><DialogTitle>{somenteLeitura ? "Cliente" : f.id ? "Editar cliente" : "Novo cliente"}</DialogTitle></DialogHeader>
          <fieldset disabled={somenteLeitura} className="grid grid-cols-6 gap-3 max-sm:[&>*]:!col-span-6">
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
            {/* Empresa que compra o nosso ouro: aparece no "Vendido para" de Compras (9077). */}
            {!ehPF && (
              <div className="col-span-6 flex items-center gap-2">
                <input id="compra-ouro" type="checkbox" checked={f.compra_ouro ?? false} onChange={(e) => setEdit({ ...f, compra_ouro: e.target.checked })} />
                <Label htmlFor="compra-ouro">Compra nosso ouro</Label>
                <span className="text-xs text-muted-foreground">aparece em "Vendido para" nas Compras</span>
              </div>
            )}
            {/* Cor da linha das compras enviadas a esta empresa (9082). */}
            {!ehPF && f.compra_ouro && (
              <div className="col-span-6 space-y-1">
                <Label>Cor nas Compras</Label>
                <SeletorCor valor={f.cor ?? null} onChange={(cor) => setEdit({ ...f, cor })} />
                <p className="text-xs text-muted-foreground">Pinta a linha das compras vendidas a esta empresa. Sem cor, a linha fica sem destaque.</p>
              </div>
            )}
          </fieldset>
          {!somenteLeitura && <DialogFooter>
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
              compra_ouro: ehPF ? false : (f.compra_ouro ?? false),
              cor: !ehPF && f.compra_ouro ? (f.cor ?? null) : null,
            })}>Salvar</Button>
          </DialogFooter>}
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

// Abas por papel (13/11/2026). Categorias, Fornecedores, Cotação do ouro e
// Parâmetros saíram do front: as tabelas continuam no banco, só não aparecem.
// Admin: o que sobrou. Dono: Clientes (só leitura) e Usuários.
const ABAS: { valor: string; rotulo: string; papeis: string[] }[] = [
  { valor: "entidades", rotulo: "Empresas e sócios", papeis: ["admin"] },
  { valor: "contas", rotulo: "Contas bancárias", papeis: ["admin"] },
  { valor: "clientes", rotulo: "Clientes", papeis: ["admin", "dono"] },
  { valor: "integracoes", rotulo: "Integrações", papeis: ["admin"] },
  { valor: "usuarios", rotulo: "Usuários", papeis: ["admin", "dono"] },
];

export default function Cadastros() {
  // A aba vai na URL (?aba=): o retorno do Bling cai direto em Integrações.
  const [params, setParams] = useSearchParams();
  const { papel, ehAdmin } = useAuth();
  const abas = ABAS.filter((a) => !!papel && a.papeis.includes(papel));
  const pedida = params.get("aba");
  const aba = abas.find((a) => a.valor === pedida)?.valor ?? abas[0]?.valor ?? "usuarios";
  return (
    <div className="space-y-4">
      <h1 className="titulo-pagina">Cadastros</h1>
      <Tabs value={aba} onValueChange={(v) => setParams({ aba: v }, { replace: true })}>
        <TabsList>
          {abas.map((a) => <TabsTrigger key={a.valor} value={a.valor}>{a.rotulo}</TabsTrigger>)}
        </TabsList>
        <div className="mt-3 rounded-md border bg-background p-4">
          {aba === "entidades" && <Entidades />}
          {aba === "contas" && <Contas />}
          {aba === "clientes" && <Clientes somenteLeitura={!ehAdmin} />}
          {aba === "integracoes" && <IntegracoesBling />}
          {aba === "usuarios" && <Usuarios />}
        </div>
      </Tabs>
    </div>
  );
}
