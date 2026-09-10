import { useState, type ReactNode } from "react";
import { useMutation, useQuery } from "@tanstack/react-query";
import { toast } from "sonner";
import { supabase, type Tables } from "@/integrations/supabase/client";
import { queryClient } from "@/lib/queryClient";
import { brl, data as fmtData, documento as fmtDocumento, hoje, num } from "@/lib/format";
import { REGIMES, rotuloRegime } from "@/lib/entidade";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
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

function useSalvar(key: string, fn: (v: Record<string, unknown>) => PromiseLike<{ error: { message: string } | null }>, onOk: () => void) {
  return useMutation({
    mutationFn: async (v: Record<string, unknown>) => { const { error } = await fn(v); if (error) throw new Error(error.message); },
    onSuccess: () => { toast.success("Salvo."); queryClient.invalidateQueries({ queryKey: [key] }); queryClient.invalidateQueries({ queryKey: ["entidades"] }); onOk(); },
    onError: (e: Error) => toast.error(e.message),
  });
}

function Campo({ label, children }: { label: string; children: ReactNode }) {
  return <div className="space-y-1"><Label>{label}</Label>{children}</div>;
}

// ---------------------------------------------------------------- entidades
function Entidades() {
  const lista = useLista<Tables<"entidade">>("cad_entidades", () => supabase.from("entidade").select("*").order("tipo", { ascending: false }).order("nome"));
  const [edit, setEdit] = useState<Partial<Tables<"entidade">> | null>(null);
  const salvar = useSalvar("cad_entidades", (v) => (v.id ? supabase.from("entidade").update(v as never).eq("id", v.id as string) : supabase.from("entidade").insert(v as never)), () => setEdit(null));
  const f = edit ?? {};
  const ehPJ = (f.tipo ?? "pj") === "pj";

  // Trocar para PF zera o regime junto. Sem isso o salvamento bateria na
  // constraint entidade_regime_so_pj e o toast mostraria o erro cru do Postgres.
  function trocarTipo(v: "pf" | "pj") {
    setEdit({ ...f, tipo: v, regime: v === "pj" ? (f.regime ?? null) : null });
  }

  const soDigitos = (v: string) => v.replace(/\D/g, "") || null;

  return (
    <>
      <div className="mb-2 flex justify-end"><Button size="sm" onClick={() => setEdit({ tipo: "pj", ativa: true })}>Nova entidade</Button></div>
      <Table>
        <TableHeader><TableRow><TableHead>Tipo</TableHead><TableHead>Nome</TableHead><TableHead>Razão social</TableHead><TableHead>Documento</TableHead><TableHead>Regime</TableHead><TableHead>Cidade/UF</TableHead><TableHead>Ativa</TableHead></TableRow></TableHeader>
        <TableBody>
          {(lista.data ?? []).map((e) => (
            <TableRow key={e.id} className="cursor-pointer" onClick={() => setEdit(e)}>
              <TableCell className="uppercase">{e.tipo}</TableCell><TableCell>{e.nome}</TableCell>
              <TableCell className="text-xs text-muted-foreground">{e.razao_social ?? "—"}</TableCell>
              <TableCell className="font-mono text-xs">{e.documento ? fmtDocumento(e.documento) : "—"}</TableCell>
              <TableCell>{e.regime ? rotuloRegime(e.regime) : "—"}</TableCell>
              <TableCell className="text-xs">{e.cidade ? e.cidade + (e.uf ? "/" + e.uf : "") : "—"}</TableCell>
              <TableCell>{e.ativa ? "sim" : "não"}</TableCell>
            </TableRow>
          ))}
        </TableBody>
      </Table>
      <Dialog open={!!edit} onOpenChange={(o) => !o && setEdit(null)}>
        <DialogContent className="max-h-[85vh] overflow-y-auto sm:max-w-2xl">
          <DialogHeader><DialogTitle>{f.id ? "Editar entidade" : "Nova entidade"}</DialogTitle></DialogHeader>
          <div className="grid grid-cols-6 gap-3">
            <div className="col-span-2"><Campo label="Tipo">
              <Select value={f.tipo ?? "pj"} onValueChange={(v) => trocarTipo(v as "pf" | "pj")}>
                <SelectTrigger><SelectValue /></SelectTrigger>
                <SelectContent><SelectItem value="pf">PF</SelectItem><SelectItem value="pj">PJ</SelectItem></SelectContent>
              </Select>
            </Campo></div>
            <div className="col-span-2"><Campo label={ehPJ ? "CNPJ (só dígitos)" : "CPF (só dígitos)"}>
              <Input value={f.documento ?? ""} maxLength={ehPJ ? 14 : 11} onChange={(e) => setEdit({ ...f, documento: soDigitos(e.target.value) })} />
            </Campo></div>
            {/* Regime só existe para empresa — pessoa física não tem regime tributário. */}
            {ehPJ && (
              <div className="col-span-2"><Campo label="Regime tributário">
                <Select value={f.regime ?? ""} onValueChange={(v) => setEdit({ ...f, regime: v })}>
                  <SelectTrigger><SelectValue placeholder="Selecione" /></SelectTrigger>
                  <SelectContent>{REGIMES.map((r) => <SelectItem key={r.valor} value={r.valor}>{r.rotulo}</SelectItem>)}</SelectContent>
                </Select>
              </Campo></div>
            )}

            <div className="col-span-3"><Campo label="Nome (apelido interno)"><Input value={f.nome ?? ""} onChange={(e) => setEdit({ ...f, nome: e.target.value })} /></Campo></div>
            <div className="col-span-3"><Campo label={ehPJ ? "Razão social" : "Nome completo"}><Input value={f.razao_social ?? ""} onChange={(e) => setEdit({ ...f, razao_social: e.target.value || null })} /></Campo></div>

            {ehPJ && (
              <>
                <div className="col-span-4"><Campo label="Inscrições estaduais (separadas por vírgula)">
                  <Input value={(f.inscricoes_estaduais ?? []).join(", ")} onChange={(e) => setEdit({ ...f, inscricoes_estaduais: e.target.value.split(",").map((x) => x.trim()).filter(Boolean) })} />
                </Campo></div>
                <div className="col-span-2"><Campo label="CNAE principal"><Input value={f.cnae ?? ""} onChange={(e) => setEdit({ ...f, cnae: e.target.value || null })} placeholder="47.83-1-01" /></Campo></div>
              </>
            )}

            <div className="col-span-3"><Campo label="E-mail"><Input type="email" value={f.email ?? ""} onChange={(e) => setEdit({ ...f, email: e.target.value || null })} /></Campo></div>
            <div className="col-span-3"><Campo label="Telefone (só dígitos)"><Input value={f.telefone ?? ""} maxLength={11} onChange={(e) => setEdit({ ...f, telefone: soDigitos(e.target.value) })} /></Campo></div>

            <div className="col-span-2"><Campo label="CEP (só dígitos)"><Input value={f.cep ?? ""} maxLength={8} onChange={(e) => setEdit({ ...f, cep: soDigitos(e.target.value) })} /></Campo></div>
            <div className="col-span-3"><Campo label="Logradouro"><Input value={f.logradouro ?? ""} onChange={(e) => setEdit({ ...f, logradouro: e.target.value || null })} /></Campo></div>
            <div className="col-span-1"><Campo label="Número"><Input value={f.numero ?? ""} onChange={(e) => setEdit({ ...f, numero: e.target.value || null })} /></Campo></div>
            <div className="col-span-2"><Campo label="Complemento"><Input value={f.complemento ?? ""} onChange={(e) => setEdit({ ...f, complemento: e.target.value || null })} /></Campo></div>
            <div className="col-span-2"><Campo label="Bairro"><Input value={f.bairro ?? ""} onChange={(e) => setEdit({ ...f, bairro: e.target.value || null })} /></Campo></div>
            <div className="col-span-1"><Campo label="Cidade"><Input value={f.cidade ?? ""} onChange={(e) => setEdit({ ...f, cidade: e.target.value || null })} /></Campo></div>
            {/* uf char(2) maiúsculo — entidade_uf_formato recusa minúscula. */}
            <div className="col-span-1"><Campo label="UF"><Input value={f.uf ?? ""} maxLength={2} onChange={(e) => setEdit({ ...f, uf: e.target.value.toUpperCase().replace(/[^A-Z]/g, "") || null })} /></Campo></div>

            <div className="col-span-6"><Campo label="Observação"><Input value={f.observacao ?? ""} onChange={(e) => setEdit({ ...f, observacao: e.target.value || null })} placeholder="anotação operacional" /></Campo></div>
            <div className="col-span-6 flex items-center gap-2"><input type="checkbox" checked={f.ativa ?? true} onChange={(e) => setEdit({ ...f, ativa: e.target.checked })} /><Label>Ativa</Label></div>
          </div>
          <DialogFooter>
            <Button disabled={!f.nome || salvar.isPending} onClick={() => salvar.mutate({
              id: f.id, tipo: f.tipo, nome: f.nome, razao_social: f.razao_social ?? null,
              documento: f.documento ?? null, regime: ehPJ ? (f.regime ?? null) : null,
              inscricoes_estaduais: f.inscricoes_estaduais ?? [], cnae: ehPJ ? (f.cnae ?? null) : null,
              email: f.email ?? null, telefone: f.telefone ?? null,
              cep: f.cep ?? null, logradouro: f.logradouro ?? null, numero: f.numero ?? null,
              complemento: f.complemento ?? null, bairro: f.bairro ?? null, cidade: f.cidade ?? null, uf: f.uf ?? null,
              ativa: f.ativa ?? true, observacao: f.observacao ?? null,
            })}>Salvar</Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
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
  return (
    <div className="space-y-4">
      <h1 className="text-2xl font-semibold">Cadastros</h1>
      <Tabs defaultValue="entidades">
        <TabsList>
          <TabsTrigger value="entidades">Entidades</TabsTrigger>
          <TabsTrigger value="contas">Contas</TabsTrigger>
          <TabsTrigger value="categorias">Categorias</TabsTrigger>
          <TabsTrigger value="cotacao">Cotação do ouro</TabsTrigger>
          <TabsTrigger value="parametros">Parâmetros</TabsTrigger>
        </TabsList>
        <div className="mt-3 rounded-md border bg-background p-4">
          <TabsContent value="entidades"><Entidades /></TabsContent>
          <TabsContent value="contas"><Contas /></TabsContent>
          <TabsContent value="categorias"><Categorias /></TabsContent>
          <TabsContent value="cotacao"><Cotacao /></TabsContent>
          <TabsContent value="parametros"><Parametros /></TabsContent>
        </div>
      </Tabs>
    </div>
  );
}
