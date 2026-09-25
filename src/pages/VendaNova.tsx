import { useState } from "react";
import { useNavigate } from "react-router-dom";
import { useMutation, useQuery } from "@tanstack/react-query";
import { toast } from "sonner";
import { supabase } from "@/integrations/supabase/client";
import { useEntidade } from "@/hooks/useEntidade";
import { useAuth } from "@/hooks/useAuth";
import { useContas } from "@/hooks/useCadastros";
import { invalidarFinanceiro } from "@/lib/queryClient";
import { brl, data as fmtData, documento, hoje } from "@/lib/format";
import { FORMAS_RECEBIMENTO, type FormaRecebimento } from "@/lib/venda";
import { cn } from "@/lib/utils";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { BuscaCadastro, type ItemBusca } from "@/components/BuscaCadastro";

type Item = { descricao: string; quantidade: string; valorUnitario: string };
const ITEM_VAZIO: Item = { descricao: "", quantidade: "1", valorUnitario: "" };

const subtotal = (i: Item) => Math.round((Number(i.quantidade) || 0) * (Number(i.valorUnitario) || 0) * 100) / 100;
const itemValido = (i: Item) => i.descricao.trim() !== "" && Number(i.quantidade) > 0 && Number(i.valorUnitario) > 0;

export default function VendaNova() {
  const { entidadeId } = useEntidade();
  const { userId } = useAuth();
  const navigate = useNavigate();
  const contas = useContas(entidadeId);

  const [busca, setBusca] = useState("");
  const [clienteSel, setClienteSel] = useState<ItemBusca | null>(null);
  const [data, setData] = useState(hoje());
  const [itens, setItens] = useState<Item[]>([{ ...ITEM_VAZIO }]);
  const [desconto, setDesconto] = useState("");
  const [forma, setForma] = useState<FormaRecebimento>("pix");
  const [aPrazo, setAPrazo] = useState(false);
  const [vencimento, setVencimento] = useState("");
  const [contaId, setContaId] = useState("");
  const [nf, setNf] = useState("");
  const [nfChave, setNfChave] = useState("");
  const [observacao, setObservacao] = useState("");

  // Estado do fluxo rascunho → confirmada. Se a confirmação falhar, o rascunho
  // já gravado é reaproveitado na nova tentativa em vez de duplicar a venda.
  const [vendaId, setVendaId] = useState<string | null>(null);
  const [itensGravados, setItensGravados] = useState(false);
  const travado = !!vendaId;

  // Cadastro de cliente é só do admin (policy da 9013), então aqui só se busca.
  const clientes = useQuery({
    queryKey: ["clientes_busca", busca],
    queryFn: async () => {
      let q = supabase.from("cliente").select("id, codigo, nome, documento").eq("ativo", true).order("nome").limit(20);
      if (busca) q = /^\d+$/.test(busca) ? q.like("documento", `${busca}%`) : q.ilike("nome_busca", `%${busca}%`);
      const { data, error } = await q;
      if (error) throw error;
      return data;
    },
  });

  // --- painel ao vivo -------------------------------------------------
  // O único cálculo legítimo no cliente: o total enquanto se digita. O valor
  // do título é recalculado pelo trigger a partir dos itens gravados.
  const bruto = itens.reduce((s, i) => s + subtotal(i), 0);
  const descontoNum = Number(desconto) || 0;
  const total = Math.round((bruto - descontoNum) * 100) / 100;
  const contaEfetiva = contaId || contas.data?.[0]?.id || "";
  const contaNome = contas.data?.find((c) => c.id === contaEfetiva)?.nome;

  const itensOk = itens.length > 0 && itens.every(itemValido);
  const prazoOk = !aPrazo || (!!vencimento && vencimento >= data);
  const chaveOk = nfChave === "" || nfChave.length === 44;
  const valido = !!entidadeId && itensOk && total > 0 && descontoNum >= 0 && prazoOk && chaveOk && !!data;

  const salvar = useMutation({
    mutationFn: async () => {
      let id = vendaId;
      if (!id) {
        const { data: v, error } = await supabase.from("venda_balcao").insert({
          entidade_id: entidadeId,
          cliente_id: clienteSel?.id ?? null,
          data,
          forma_recebimento: forma,
          a_prazo: aPrazo,
          vencimento: aPrazo ? vencimento : null,
          conta_id: aPrazo ? null : contaEfetiva || null,
          desconto: descontoNum,
          nf_saida: nf || null,
          nf_saida_chave: nfChave || null,
          observacao: observacao.trim() || null,
          criado_por: userId,
        }).select("id").single();
        if (error) throw error;
        id = v.id;
        setVendaId(id);
      }

      if (!itensGravados) {
        const { error: ei } = await supabase.from("venda_balcao_item").insert(
          itens.map((i) => ({ venda_balcao_id: id!, descricao: i.descricao.trim(), quantidade: Number(i.quantidade), valor_unitario: Number(i.valorUnitario) })),
        );
        if (ei) throw ei;
        setItensGravados(true);
      }

      const { error: ec } = await supabase.from("venda_balcao").update({ situacao: "confirmada" }).eq("id", id);
      if (ec) throw ec;
    },
    onSuccess: () => {
      toast.success(aPrazo ? "Venda confirmada. Título a receber em aberto até o vencimento." : "Venda confirmada. Título a receber gerado e baixado.");
      invalidarFinanceiro();
      navigate("/vendas");
    },
    onError: (e: Error) => toast.error(e.message),
  });

  function mudarItem(idx: number, patch: Partial<Item>) {
    setItens(itens.map((x, i) => (i === idx ? { ...x, ...patch } : x)));
  }

  return (
    <div className="grid grid-cols-3 gap-6">
      <div className="col-span-2 space-y-4">
        <h1 className="titulo-pagina">Nova venda</h1>

        <Card>
          <CardHeader><CardTitle className="text-base">Cliente</CardTitle></CardHeader>
          <CardContent>
            <BuscaCadastro
              label="cliente"
              placeholder="Buscar por nome, CPF ou CNPJ"
              itens={(clientes.data ?? []).map((c) => ({ id: c.id, titulo: c.nome, detalhe: documento(c.documento) || c.codigo }))}
              carregando={clientes.isFetching}
              selecionado={clienteSel}
              onSelecionar={setClienteSel}
              onBuscar={setBusca}
              desabilitado={travado}
              ajuda={<p className="text-xs text-muted-foreground">Opcional — sem cliente, a venda fica como consumidor final. Cliente novo se cadastra em Cadastros › Clientes.</p>}
            />
          </CardContent>
        </Card>

        <Card>
          <CardHeader><CardTitle className="text-base">Itens</CardTitle></CardHeader>
          <CardContent className="space-y-2">
            {itens.map((it, idx) => (
              <div key={idx} className="flex items-end gap-3">
                <div className="flex-1 space-y-1">
                  {idx === 0 && <Label>Descrição</Label>}
                  <Input value={it.descricao} onChange={(e) => mudarItem(idx, { descricao: e.target.value })} placeholder="Peça, item ou serviço" disabled={travado} />
                </div>
                <div className="w-24 space-y-1">
                  {idx === 0 && <Label>Qtd.</Label>}
                  <Input type="number" step="0.001" min="0" value={it.quantidade} onChange={(e) => mudarItem(idx, { quantidade: e.target.value })} disabled={travado} />
                </div>
                <div className="w-36 space-y-1">
                  {idx === 0 && <Label>Valor unit. (R$)</Label>}
                  <Input type="number" step="0.01" min="0" value={it.valorUnitario} onChange={(e) => mudarItem(idx, { valorUnitario: e.target.value })} disabled={travado} />
                </div>
                <div className="w-28 pb-2 text-right text-sm font-medium">{brl(subtotal(it))}</div>
                <Button variant="ghost" size="sm" className={cn(itens.length === 1 && "invisible")} disabled={travado} onClick={() => setItens(itens.filter((_, i) => i !== idx))}>Remover</Button>
              </div>
            ))}
            <Button variant="outline" size="sm" disabled={travado} onClick={() => setItens([...itens, { ...ITEM_VAZIO }])}>Adicionar item</Button>
          </CardContent>
        </Card>

        <Card>
          <CardHeader><CardTitle className="text-base">Recebimento</CardTitle></CardHeader>
          <CardContent className="grid grid-cols-4 gap-3">
            <div className="space-y-1"><Label>Data</Label><Input type="date" value={data} onChange={(e) => setData(e.target.value)} disabled={travado} /></div>
            <div className="space-y-1"><Label>Desconto (R$)</Label><Input type="number" step="0.01" min="0" value={desconto} onChange={(e) => setDesconto(e.target.value)} disabled={travado} /></div>
            <div className="space-y-1">
              <Label>Forma</Label>
              <Select value={forma} onValueChange={(v) => setForma(v as FormaRecebimento)} disabled={travado}>
                <SelectTrigger><SelectValue /></SelectTrigger>
                <SelectContent>{FORMAS_RECEBIMENTO.map((f) => <SelectItem key={f.valor} value={f.valor}>{f.rotulo}</SelectItem>)}</SelectContent>
              </Select>
            </div>
            <div className="space-y-1">
              <Label>Condição</Label>
              <Select value={aPrazo ? "prazo" : "vista"} onValueChange={(v) => setAPrazo(v === "prazo")} disabled={travado}>
                <SelectTrigger><SelectValue /></SelectTrigger>
                <SelectContent>
                  <SelectItem value="vista">À vista</SelectItem>
                  <SelectItem value="prazo">A prazo</SelectItem>
                </SelectContent>
              </Select>
            </div>
            {aPrazo ? (
              <div className="col-span-2 space-y-1">
                <Label>Vencimento</Label>
                <Input type="date" min={data} value={vencimento} onChange={(e) => setVencimento(e.target.value)} disabled={travado} />
                {vencimento && vencimento < data && <p className="text-xs text-rose-700">O vencimento não pode ser antes da data da venda.</p>}
              </div>
            ) : (
              <div className="col-span-2 space-y-1">
                <Label>Conta que recebe</Label>
                <Select value={contaEfetiva} onValueChange={setContaId} disabled={travado || !contas.data?.length}>
                  <SelectTrigger><SelectValue placeholder="Nenhuma conta ativa" /></SelectTrigger>
                  <SelectContent>{(contas.data ?? []).map((c) => <SelectItem key={c.id} value={c.id}>{c.nome}</SelectItem>)}</SelectContent>
                </Select>
                {contas.data && contas.data.length === 0 && <p className="text-xs text-amber-700">Sem conta ativa: o título nasce em aberto para baixar depois.</p>}
              </div>
            )}
            <div className="space-y-1"><Label>NF de saída</Label><Input value={nf} onChange={(e) => setNf(e.target.value.replace(/\D/g, ""))} placeholder="opcional" disabled={travado} /></div>
            <div className="space-y-1">
              <Label>Chave da NF</Label>
              <Input value={nfChave} onChange={(e) => setNfChave(e.target.value.replace(/\D/g, "").slice(0, 44))} placeholder="44 dígitos" disabled={travado} />
              {!chaveOk && <p className="text-xs text-rose-700">{nfChave.length}/44 dígitos.</p>}
            </div>
            <div className="col-span-4 space-y-1"><Label>Observação</Label><Textarea value={observacao} onChange={(e) => setObservacao(e.target.value)} disabled={travado} /></div>
          </CardContent>
        </Card>

        <div className="flex gap-2">
          <Button variant="outline" onClick={() => navigate("/vendas")}>{travado ? "Voltar (fica em rascunho)" : "Cancelar"}</Button>
          <Button disabled={!valido || salvar.isPending} onClick={() => salvar.mutate()}>
            {vendaId ? "Confirmar venda" : "Salvar e confirmar"}
          </Button>
        </div>
      </div>

      <aside className="space-y-4">
        <Card className="sticky top-4">
          <CardHeader><CardTitle className="text-base">Ao vivo</CardTitle></CardHeader>
          <CardContent className="space-y-4 text-sm">
            <div>
              <div className="text-xs text-muted-foreground">Itens</div>
              <div className="text-lg font-semibold">{brl(bruto)}</div>
            </div>
            {descontoNum > 0 && (
              <div>
                <div className="text-xs text-muted-foreground">Desconto</div>
                <div className="text-lg font-semibold">− {brl(descontoNum)}</div>
              </div>
            )}
            <div>
              <div className="text-xs text-muted-foreground">Total a receber</div>
              <div className={cn("text-2xl font-semibold tabular-nums", total <= 0 && bruto > 0 && "text-rose-700")}>{brl(total)}</div>
              {total <= 0 && bruto > 0 && <div className="mt-1 text-xs text-rose-700">O desconto zera a venda.</div>}
            </div>
            <div className="text-xs text-muted-foreground">
              {clienteSel ? clienteSel.titulo : "Consumidor final"}
              {" · "}
              {aPrazo
                ? `a prazo${vencimento ? `, vence ${fmtData(vencimento)}` : ""}`
                : `à vista${contaNome ? `, entra em ${contaNome}` : ""}`}
            </div>
          </CardContent>
        </Card>
      </aside>
    </div>
  );
}
