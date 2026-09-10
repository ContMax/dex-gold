import { useMemo, useState } from "react";
import { useNavigate } from "react-router-dom";
import { useMutation, useQuery } from "@tanstack/react-query";
import { toast } from "sonner";
import { supabase, type Enums, type Tables } from "@/integrations/supabase/client";
import { useEntidade } from "@/hooks/useEntidade";
import { useAuth } from "@/hooks/useAuth";
import { useTeores } from "@/hooks/useCadastros";
import { invalidarFinanceiro, queryClient } from "@/lib/queryClient";
import { brl, cpf as fmtCpf, hoje, num, pct } from "@/lib/format";
import { cn } from "@/lib/utils";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { BuscaCadastro, type ItemBusca } from "@/components/BuscaCadastro";
import { SituacaoBadge } from "@/components/SituacaoBadge";

type Item = { teorId: string; gramas: string };
const FORMAS: Enums<"forma_pagamento">[] = ["pix", "ted", "dinheiro", "pix_dinheiro", "ted_dinheiro"];

export default function CompraNova() {
  const { entidadeId } = useEntidade();
  const { userId } = useAuth();
  const navigate = useNavigate();
  const teores = useTeores();

  const [busca, setBusca] = useState("");
  // O selecionado guarda o rotulo junto, para o resumo nao precisar reconsultar.
  const [pessoaSel, setPessoaSel] = useState<ItemBusca | null>(null);
  const pessoaId = pessoaSel?.id ?? "";
  // null = dialogo fechado. Objeto = dialogo aberto com o que ja foi digitado.
  const [novaPessoa, setNovaPessoa] = useState<Partial<Tables<"pessoa">> | null>(null);
  const np = novaPessoa ?? {};
  const [data, setData] = useState(hoje());
  const [valor, setValor] = useState("");
  const [forma, setForma] = useState<Enums<"forma_pagamento">>("pix");
  const [nf, setNf] = useState("");
  const [descricao, setDescricao] = useState("");
  const [itens, setItens] = useState<Item[]>([{ teorId: "18", gramas: "" }]);

  // estado do fluxo rascunho → confirmada
  const [compraId, setCompraId] = useState<string | null>(null);
  const [alertas, setAlertas] = useState<Tables<"alerta">[] | null>(null);
  const [justificativa, setJustificativa] = useState("");

  const pessoas = useQuery({
    queryKey: ["pessoas", busca],
    queryFn: async () => {
      let q = supabase.from("pessoa").select("id, cpf, nome").order("nome").limit(20);
      if (busca) q = /^\d+$/.test(busca) ? q.like("cpf", `${busca}%`) : q.ilike("nome_busca", `%${busca}%`);
      const { data, error } = await q;
      if (error) throw error;
      return data;
    },
  });

  /** Abre o cadastro rapido ja com o que foi digitado na busca. */
  function abrirCadastro(termo: string) {
    const so = termo.replace(/\D/g, "");
    setNovaPessoa(so.length === 11 ? { cpf: so } : { nome: termo });
  }

  // Cria a pessoa NA HORA. Antes o insert acontecia junto com o da compra, entao
  // cancelar a compra jogava o cadastro fora e nao havia confirmacao nenhuma.
  const criarPessoa = useMutation({
    mutationFn: async () => {
      const { data, error } = await supabase.from("pessoa")
        .insert({ ...np, cpf: np.cpf!, nome: (np.nome ?? "").trim() } as never)
        .select("id, cpf, nome").single();
      if (error) throw error;
      return data;
    },
    onSuccess: (p) => {
      setPessoaSel({ id: p.id, titulo: p.nome, detalhe: fmtCpf(p.cpf) });
      setNovaPessoa(null);
      setBusca("");
      queryClient.invalidateQueries({ queryKey: ["pessoas"] });
      toast.success("Vendedor cadastrado.");
    },
    onError: (e: Error) => toast.error(e.message),
  });

  // --- painel ao vivo -------------------------------------------------
  const valorNum = Number(valor) || 0;
  const finas = useMemo(() => {
    const byId = new Map((teores.data ?? []).map((t) => [String(t.id), t.pureza]));
    return itens.reduce((s, i) => s + (Number(i.gramas) || 0) * (byId.get(i.teorId) ?? 0), 0);
  }, [itens, teores.data]);
  const brutas = itens.reduce((s, i) => s + (Number(i.gramas) || 0), 0);
  const custoFina = finas > 0 && valorNum > 0 ? valorNum / finas : null;

  const cotacao = useQuery({
    queryKey: ["cotacao_dia", data],
    enabled: !!data,
    queryFn: async () => {
      const [c, max, min, teto] = await Promise.all([
        supabase.rpc("fn_cotacao", { p_metal: "ouro", p_data: data }),
        supabase.rpc("fn_parametro", { p_chave: "fator_max_custo_grama_fina", p_data: data }),
        supabase.rpc("fn_parametro", { p_chave: "fator_min_custo_grama_fina", p_data: data }),
        supabase.rpc("fn_parametro", { p_chave: "teto_isencao_mensal", p_data: data }),
      ]);
      for (const r of [c, max, min, teto]) if (r.error) throw r.error;
      return { cotacao: c.data, fatorMax: max.data, fatorMin: min.data, teto: teto.data };
    },
  });

  const acumulado = useQuery({
    queryKey: ["acumulado", pessoaId, data],
    enabled: !!pessoaId && !!data,
    queryFn: async () => {
      const { data: v, error } = await supabase.rpc("fn_acumulado_mes", { p_pessoa_id: pessoaId, p_data: data, p_excluir_compra: compraId ?? undefined });
      if (error) throw error;
      return v ?? 0;
    },
  });

  const cot = cotacao.data;
  const desvio = custoFina != null && cot?.cotacao ? custoFina / cot.cotacao - 1 : null;
  const acimaMax = custoFina != null && cot?.cotacao != null && cot.fatorMax != null && custoFina > cot.cotacao * cot.fatorMax;
  const abaixoMin = custoFina != null && cot?.cotacao != null && cot.fatorMin != null && custoFina < cot.cotacao * cot.fatorMin;
  const jaAcumulado = novaPessoa ? 0 : (acumulado.data ?? 0);
  const comEsta = jaAcumulado + valorNum;
  const teto = cot?.teto ?? null;
  const usoTeto = teto ? comEsta / teto : null;

  // --- fluxo de gravação -----------------------------------------------
  const valido = !!pessoaId && valorNum > 0 && nf.trim() && itens.some((i) => Number(i.gramas) > 0);

  const salvar = useMutation({
    mutationFn: async (override: string | null) => {
      let id = compraId;
      if (!id) {
        const pid = pessoaId;
        const { data: c, error } = await supabase.from("compra").insert({
          entidade_id: entidadeId, pessoa_id: pid, data, valor_pago: valorNum, forma_pagamento: forma,
          nf_entrada: nf.trim(), descricao_joias: descricao || null, situacao: "rascunho", criado_por: userId,
        }).select("id").single();
        if (error) throw error;
        id = c.id;
        setCompraId(id);

        const byId = new Map((teores.data ?? []).map((t) => [String(t.id), t.pureza]));
        const { error: ei } = await supabase.from("compra_item").insert(
          itens.filter((i) => Number(i.gramas) > 0).map((i) => ({ compra_id: id!, teor_id: Number(i.teorId), gramas_brutas: Number(i.gramas), pureza_declarada: byId.get(i.teorId)! })),
        );
        if (ei) throw ei;
      }

      // A exceção do trigger de confirmação desfaz os alertas que ele mesmo gravou.
      // Avaliar antes, por RPC, deixa os alertas persistidos para mostrar ao operador.
      const { data: bloqueios, error: ea } = await supabase.rpc("fn_avaliar_compra", { p_compra_id: id });
      if (ea) throw ea;
      const { data: lista, error: el } = await supabase.from("alerta").select("*").eq("compra_id", id).is("tratado_em", null).order("severidade", { ascending: false });
      if (el) throw el;

      if ((bloqueios ?? 0) > 0 && !override) {
        setAlertas(lista);
        return "bloqueada" as const;
      }

      const { error: ec } = await supabase.from("compra").update({ situacao: "confirmada", override_motivo: override }).eq("id", id);
      if (ec) {
        setAlertas(lista); // o trigger pode recusar mesmo assim: mostra os alertas e pede justificativa
        throw ec;
      }
      return override ? "confirmada_com_justificativa" : lista.length ? "confirmada_com_avisos" : ("confirmada" as const);
    },
    onSuccess: (r) => {
      if (r === "bloqueada") return;
      toast.success(
        r === "confirmada_com_justificativa" ? "Compra confirmada com justificativa. O alerta de bloqueio fica no histórico."
        : r === "confirmada_com_avisos" ? "Compra confirmada. Há avisos registrados nos alertas."
        : "Compra confirmada. Título a pagar gerado e baixado.",
      );
      invalidarFinanceiro();
      navigate("/compras");
    },
    onError: (e: Error) => toast.error(e.message),
  });

  const bloqueios = (alertas ?? []).filter((a) => a.severidade === "bloqueio");

  return (
    <div className="grid grid-cols-3 gap-6">
      <div className="col-span-2 space-y-4">
        <h1 className="text-2xl font-semibold">Nova compra</h1>

        <Card>
          <CardHeader><CardTitle className="text-base">Vendedor (pessoa física)</CardTitle></CardHeader>
          <CardContent>
            <BuscaCadastro
              label="vendedor"
              placeholder="Buscar por nome ou CPF"
              itens={(pessoas.data ?? []).map((p) => ({ id: p.id, titulo: p.nome, detalhe: fmtCpf(p.cpf) }))}
              carregando={pessoas.isFetching}
              selecionado={pessoaSel}
              onSelecionar={(it) => setPessoaSel(it)}
              onBuscar={setBusca}
              onCriar={(termo) => abrirCadastro(termo)}
              desabilitado={!!compraId}
              ajuda={<p className="text-xs text-muted-foreground">Não achou? Digite o CPF e use “Cadastrar” no fim da lista.</p>}
            />
          </CardContent>
        </Card>

        {/* Cadastro rápido de pessoa. Fica num diálogo por cima da compra, e
            grava na hora — antes a pessoa só nascia quando a compra era salva,
            então cancelar a compra perdia o cadastro. */}
        <Dialog open={!!novaPessoa} onOpenChange={(o) => !o && setNovaPessoa(null)}>
          <DialogContent className="max-h-[85vh] overflow-y-auto sm:max-w-2xl">
            <DialogHeader><DialogTitle>Cadastrar vendedor</DialogTitle></DialogHeader>
            <div className="grid grid-cols-6 gap-3">
              <div className="col-span-2"><Label>CPF (só dígitos)</Label>
                <Input value={np.cpf ?? ""} maxLength={11} onChange={(e) => setNovaPessoa({ ...np, cpf: e.target.value.replace(/\D/g, "") })} />
              </div>
              <div className="col-span-4"><Label>Nome</Label>
                <Input value={np.nome ?? ""} onChange={(e) => setNovaPessoa({ ...np, nome: e.target.value })} />
              </div>
              <div className="col-span-3"><Label>Data de nascimento</Label>
                <Input type="date" value={np.data_nascimento ?? ""} onChange={(e) => setNovaPessoa({ ...np, data_nascimento: e.target.value || null })} />
              </div>
              <div className="col-span-3"><Label>Telefone (só dígitos)</Label>
                <Input value={np.telefone ?? ""} maxLength={11} onChange={(e) => setNovaPessoa({ ...np, telefone: e.target.value.replace(/\D/g, "") || null })} />
              </div>
              <div className="col-span-6"><Label>E-mail</Label>
                <Input type="email" value={np.email ?? ""} onChange={(e) => setNovaPessoa({ ...np, email: e.target.value || null })} />
              </div>
              <div className="col-span-2"><Label>CEP (só dígitos)</Label>
                <Input value={np.cep ?? ""} maxLength={8} onChange={(e) => setNovaPessoa({ ...np, cep: e.target.value.replace(/\D/g, "") || null })} />
              </div>
              <div className="col-span-3"><Label>Endereço</Label>
                <Input value={np.logradouro ?? ""} onChange={(e) => setNovaPessoa({ ...np, logradouro: e.target.value || null })} />
              </div>
              <div className="col-span-1"><Label>Número</Label>
                <Input value={np.numero ?? ""} onChange={(e) => setNovaPessoa({ ...np, numero: e.target.value || null })} />
              </div>
              <div className="col-span-2"><Label>Bairro</Label>
                <Input value={np.bairro ?? ""} onChange={(e) => setNovaPessoa({ ...np, bairro: e.target.value || null })} />
              </div>
              <div className="col-span-3"><Label>Cidade</Label>
                <Input value={np.cidade ?? ""} onChange={(e) => setNovaPessoa({ ...np, cidade: e.target.value || null })} />
              </div>
              {/* pessoa_uf_formato recusa minúscula. */}
              <div className="col-span-1"><Label>UF</Label>
                <Input value={np.uf ?? ""} maxLength={2} onChange={(e) => setNovaPessoa({ ...np, uf: e.target.value.toUpperCase().replace(/[^A-Z]/g, "") || null })} />
              </div>
            </div>
            <DialogFooter>
              <Button variant="ghost" onClick={() => setNovaPessoa(null)}>Cancelar</Button>
              <Button disabled={(np.cpf ?? "").length !== 11 || !np.nome?.trim() || criarPessoa.isPending} onClick={() => criarPessoa.mutate()}>
                Salvar vendedor
              </Button>
            </DialogFooter>
          </DialogContent>
        </Dialog>

        <Card>
          <CardHeader><CardTitle className="text-base">Operação</CardTitle></CardHeader>
          <CardContent className="grid grid-cols-4 gap-3">
            <div className="space-y-1"><Label>Data</Label><Input type="date" value={data} onChange={(e) => setData(e.target.value)} disabled={!!compraId} /></div>
            <div className="space-y-1"><Label>Valor pago (R$)</Label><Input type="number" step="0.01" min="0" value={valor} onChange={(e) => setValor(e.target.value)} disabled={!!compraId} /></div>
            <div className="space-y-1">
              <Label>Forma</Label>
              <Select value={forma} onValueChange={(v) => setForma(v as Enums<"forma_pagamento">)} disabled={!!compraId}>
                <SelectTrigger><SelectValue /></SelectTrigger>
                <SelectContent>{FORMAS.map((f) => <SelectItem key={f} value={f}>{f.replace("_", " + ").toUpperCase()}</SelectItem>)}</SelectContent>
              </Select>
            </div>
            <div className="space-y-1"><Label>NF de entrada</Label><Input value={nf} onChange={(e) => setNf(e.target.value.replace(/\D/g, ""))} placeholder="obrigatória p/ confirmar" disabled={!!compraId} /></div>
            <div className="col-span-4 space-y-1"><Label>Descrição das joias</Label><Input value={descricao} onChange={(e) => setDescricao(e.target.value)} disabled={!!compraId} /></div>
          </CardContent>
        </Card>

        <Card>
          <CardHeader><CardTitle className="text-base">Itens por teor</CardTitle></CardHeader>
          <CardContent className="space-y-2">
            {itens.map((it, idx) => (
              <div key={idx} className="flex items-end gap-3">
                <div className="w-48 space-y-1">
                  <Label>Teor</Label>
                  <Select value={it.teorId} onValueChange={(v) => setItens(itens.map((x, i) => (i === idx ? { ...x, teorId: v } : x)))} disabled={!!compraId}>
                    <SelectTrigger><SelectValue /></SelectTrigger>
                    <SelectContent>
                      {(teores.data ?? []).filter((t) => t.metal === "ouro").map((t) => (
                        <SelectItem key={t.id} value={String(t.id)}>{t.rotulo} · {pct(t.pureza, 2)}{t.aproximado ? " (faixa)" : ""}</SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                </div>
                <div className="w-40 space-y-1"><Label>Gramas brutas</Label><Input type="number" step="0.001" min="0" value={it.gramas} onChange={(e) => setItens(itens.map((x, i) => (i === idx ? { ...x, gramas: e.target.value } : x)))} disabled={!!compraId} /></div>
                {itens.length > 1 && <Button variant="ghost" size="sm" disabled={!!compraId} onClick={() => setItens(itens.filter((_, i) => i !== idx))}>Remover</Button>}
              </div>
            ))}
            <Button variant="outline" size="sm" disabled={!!compraId} onClick={() => setItens([...itens, { teorId: "14", gramas: "" }])}>Adicionar teor</Button>
          </CardContent>
        </Card>

        <div className="flex gap-2">
          <Button variant="outline" onClick={() => navigate("/compras")}>Cancelar</Button>
          <Button disabled={!valido || salvar.isPending} onClick={() => salvar.mutate(null)}>
            {compraId ? "Confirmar compra" : "Salvar e confirmar"}
          </Button>
        </div>
      </div>

      <aside className="space-y-4">
        <Card className="sticky top-4">
          <CardHeader><CardTitle className="text-base">Ao vivo</CardTitle></CardHeader>
          <CardContent className="space-y-4 text-sm">
            <div>
              <div className="text-xs text-muted-foreground">Peso bruto</div>
              <div className="text-lg font-semibold">{num(brutas, 3)} g</div>
            </div>
            <div>
              <div className="text-xs text-muted-foreground">Gramas finas projetadas (Σ bruto × pureza)</div>
              <div className="text-lg font-semibold">{num(finas, 3)} g</div>
            </div>
            <div>
              <div className="text-xs text-muted-foreground">Custo por grama fina</div>
              <div className={cn("text-2xl font-semibold", acimaMax && "text-rose-700", abaixoMin && "text-amber-700")}>{brl(custoFina)}</div>
              <div className="text-xs text-muted-foreground">
                cotação do dia {brl(cot?.cotacao)}
                {desvio != null && <> · desvio <span className={cn("font-medium", desvio > 0 ? "text-rose-700" : "text-emerald-700")}>{desvio > 0 ? "+" : ""}{pct(desvio)}</span></>}
              </div>
              {acimaMax && <div className="mt-1 text-xs text-rose-700">Acima de {pct(cot?.fatorMax, 0)} da cotação: vai bloquear.</div>}
              {abaixoMin && <div className="mt-1 text-xs text-amber-700">Abaixo de {pct(cot?.fatorMin, 0)} da cotação: gera aviso. Conferir peso e valor.</div>}
              {cot && cot.cotacao == null && <div className="mt-1 text-xs text-amber-700">Sem cotação para a data: as regras de preço não avaliam.</div>}
            </div>
            <div>
              <div className="text-xs text-muted-foreground">Acumulado do CPF no mês</div>
              <div className="text-lg font-semibold">{brl(comEsta)} <span className="text-sm font-normal text-muted-foreground">/ {brl(teto)}</span></div>
              <div className="text-xs text-muted-foreground">já comprado {brl(jaAcumulado)} + esta {brl(valorNum)}</div>
              {usoTeto != null && (
                <div className="mt-1 h-2 w-full overflow-hidden rounded bg-muted">
                  <div className={cn("h-full", usoTeto > 1 ? "bg-rose-600" : usoTeto > 0.85 ? "bg-amber-500" : "bg-emerald-600")} style={{ width: `${Math.min(usoTeto * 100, 100)}%` }} />
                </div>
              )}
              {usoTeto != null && usoTeto > 1 && <div className="mt-1 text-xs text-rose-700">Acima do teto mensal: vai bloquear.</div>}
            </div>
          </CardContent>
        </Card>
      </aside>

      <Dialog open={!!alertas} onOpenChange={(o) => !o && setAlertas(null)}>
        <DialogContent className="max-w-xl">
          <DialogHeader>
            <DialogTitle>{bloqueios.length ? "Compra bloqueada" : "Avisos da compra"}</DialogTitle>
            <DialogDescription>
              {bloqueios.length
                ? "Há alerta(s) de bloqueio. Para confirmar mesmo assim, escreva uma justificativa — ela fica gravada na compra e o alerta permanece no histórico."
                : "A compra foi avaliada e gerou avisos."}
            </DialogDescription>
          </DialogHeader>
          <div className="space-y-2">
            {(alertas ?? []).map((a) => (
              <div key={a.id} className="flex items-start gap-2 rounded-md border p-2 text-sm">
                <SituacaoBadge situacao={a.severidade} />
                <div><div>{a.mensagem}</div><div className="font-mono text-xs text-muted-foreground">{a.regra}</div></div>
              </div>
            ))}
          </div>
          {bloqueios.length > 0 && (
            <div className="space-y-1">
              <Label>Justificativa</Label>
              <Textarea value={justificativa} onChange={(e) => setJustificativa(e.target.value)} placeholder="O que foi conferido e por quem" />
            </div>
          )}
          <DialogFooter>
            <Button variant="outline" onClick={() => setAlertas(null)}>Voltar (fica em rascunho)</Button>
            {bloqueios.length > 0 && (
              <Button disabled={!justificativa.trim() || salvar.isPending} onClick={() => salvar.mutate(justificativa.trim())}>Confirmar com justificativa</Button>
            )}
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
}
