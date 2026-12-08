import { Fragment, useCallback, useEffect, useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { AlertTriangle, ChevronDown, ChevronRight, FileDown, Loader2, Search } from "lucide-react";
import { toast } from "sonner";
import { baixarDanfe } from "@/client/bling";
import { supabase, type Views } from "@/integrations/supabase/client";
import { fetchAll } from "@/lib/fetchAll";
import { brl, data as fmtData, documento, hoje } from "@/lib/format";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { corDaLinha, linhaEscura, linhaPintada, vendidaAAurora } from "@/client/aurora/CompradorDialog";
import { estiloEnviada, MarcaEnviada } from "@/client/aurora/enviadoVisual";

// Aviso na aba Compras (04/12/2026): CPF que já vendeu R$ 25 mil ou mais à empresa
// no ano. Conta o ano inteiro, não o filtro de período da tela. Só compras
// confirmadas; CNPJ fica fora. Soma o que está no portal.

const LIMITE = 25000;

type Compra = Views<"vw_compra">;
type Cliente = { cpf: string; nome: string | null; compras: Compra[]; total: number; enviadas: number; totalEnviado: number };

// Busca sem acento e sem caixa, como a de Compras.
const normalizar = (v: string | null) => (v ?? "").normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase();

function agrupar(compras: Compra[]): Cliente[] {
  const porCpf = new Map<string, Cliente>();
  for (const c of compras) {
    const cpf = c.cpf?.replace(/\D/g, "") ?? "";
    if (cpf.length !== 11) continue;
    const g = porCpf.get(cpf) ?? { cpf, nome: c.pessoa_nome, compras: [], total: 0, enviadas: 0, totalEnviado: 0 };
    g.compras.push(c);
    g.total += c.valor_pago ?? 0;
    if (c.enviado) {
      g.enviadas += 1;
      g.totalEnviado += c.valor_pago ?? 0;
    }
    porCpf.set(cpf, g);
  }
  // Em centavos: a soma em ponto flutuante não pode deixar de fora quem deu 25.000 exatos.
  return [...porCpf.values()].filter((g) => Math.round(g.total * 100) >= LIMITE * 100).sort((a, b) => b.total - a.total);
}

// Compras confirmadas do ano. A faixa e a marca na tabela leem a mesma consulta.
// A chave começa com "compras": marcar enviada, cancelar ou importar atualiza o aviso.
function useComprasDoAno(entidadeId: string | null | undefined, ano: string) {
  return useQuery({
    queryKey: ["compras", entidadeId, "ano", ano],
    enabled: !!entidadeId,
    queryFn: () => fetchAll<Compra>((f, t) =>
      supabase.from("vw_compra").select("*")
        .eq("entidade_id", entidadeId!)
        .eq("situacao", "confirmada")
        .gte("data", `${ano}-01-01`)
        .lte("data", `${ano}-12-31`)
        .order("data").order("id")
        .range(f, t)),
  });
}

/** Para a tabela: total no ano da compra, quando é de um CPF que já chegou ao limite; senão null. */
export function useMarca25k(entidadeId: string | null | undefined) {
  const ano = hoje().slice(0, 4);
  const compras = useComprasDoAno(entidadeId, ano);
  const totais = new Map(agrupar(compras.data ?? []).map((g) => [g.cpf, g.total]));
  return (c: Compra) => {
    // Só nas compras que entram na soma: confirmadas e do ano.
    if (c.situacao !== "confirmada" || !c.data?.startsWith(ano)) return null;
    const total = totais.get(c.cpf?.replace(/\D/g, "") ?? "");
    return total == null ? null : { total, ano, cpf: c.cpf!.replace(/\D/g, "") };
  };
}

/** `ver`: null = fechado; "" = lista aberta; um CPF = aberta já nessa pessoa. */
export function AvisoCpf25k({ entidadeId, ver, onVer }: {
  entidadeId: string | null | undefined;
  ver: string | null;
  onVer: (ver: string | null) => void;
}) {
  const ano = hoje().slice(0, 4);
  const [detalhe, setDetalhe] = useState<string | null>(null);
  const [busca, setBusca] = useState("");
  useEffect(() => {
    if (ver === null) return;
    setDetalhe(ver || null);
    setBusca("");
  }, [ver]);
  // Estável: rola só quando a linha da pessoa aparece, não a cada renderização.
  const rolarAte = useCallback((linha: HTMLTableRowElement | null) => linha?.scrollIntoView({ block: "start" }), []);
  // Uma DANFE por vez: o ícone gira e os outros ficam desabilitados.
  const [baixando, setBaixando] = useState<string | null>(null);
  const handleDanfe = async (compraId: string) => {
    setBaixando(compraId);
    try {
      await baixarDanfe(compraId);
    } catch (e) {
      toast.error((e as Error).message);
    } finally {
      setBaixando(null);
    }
  };
  const compras = useComprasDoAno(entidadeId, ano);

  if (compras.isError) {
    return <p role="alert" className="text-sm text-destructive">Não deu para conferir o aviso de R$ 25 mil por CPF: {compras.error.message}</p>;
  }
  const clientes = agrupar(compras.data ?? []);
  if (!clientes.length) return null;
  const termo = normalizar(busca.trim());
  const digitos = busca.replace(/\D/g, "");
  const filtrados = clientes.filter((g) => !termo || normalizar(g.nome).includes(termo) || (digitos.length > 0 && g.cpf.includes(digitos)));
  const frase = `${clientes.length === 1 ? "cliente (CPF) já chegou" : "clientes (CPF) já chegaram"} a R$ 25 mil em ${ano}`;

  return (
    <>
      <div className="flex flex-wrap items-center gap-3 rounded-md border border-amber-300 bg-amber-50 px-3 py-2 text-sm text-amber-900 dark:border-amber-800 dark:bg-amber-950 dark:text-amber-200">
        <AlertTriangle className="h-4 w-4 shrink-0" aria-hidden />
        <p className="mr-auto"><b className="tabular-nums">{clientes.length}</b> {frase}.</p>
        <Button size="sm" variant="outline" className="text-foreground" onClick={() => onVer("")}>
          Ver clientes
        </Button>
      </div>

      <Dialog open={ver !== null} onOpenChange={(aberto) => !aberto && onVer(null)}>
        <DialogContent className="flex max-h-[85dvh] max-w-3xl flex-col">
          <DialogHeader>
            <DialogTitle>CPF a partir de R$ 25 mil em {ano}</DialogTitle>
            {/* Só para leitor de tela (o Radix pede uma descrição). */}
            <DialogDescription className="sr-only">
              Compras confirmadas desta empresa no ano, independentemente do filtro de período.
            </DialogDescription>
          </DialogHeader>
          <div className="relative">
            <Search className="pointer-events-none absolute left-2.5 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" aria-hidden />
            <Input value={busca} onChange={(e) => setBusca(e.target.value)} placeholder="Pesquisar nome…" aria-label="Pesquisar cliente" className="pl-8" />
          </div>
          <div className="min-h-0 overflow-auto rounded-md border">
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead>Cliente</TableHead>
                  <TableHead className="text-right">Compras</TableHead>
                  <TableHead className="text-right">Total no ano</TableHead>
                  <TableHead className="text-right">Já enviado</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {filtrados.length === 0 && (
                  <TableRow><TableCell colSpan={4} className="text-center text-muted-foreground">Ninguém encontrado para “{busca.trim()}”.</TableCell></TableRow>
                )}
                {filtrados.map((g) => {
                  const vendo = detalhe === g.cpf;
                  return (
                    <Fragment key={g.cpf}>
                      <TableRow ref={g.cpf === ver ? rolarAte : undefined} className="cursor-pointer" onClick={() => setDetalhe(vendo ? null : g.cpf)}>
                        <TableCell>
                          <button type="button" className="flex items-start gap-1.5 text-left" aria-expanded={vendo}>
                            {vendo ? <ChevronDown className="mt-0.5 h-4 w-4 shrink-0" aria-hidden /> : <ChevronRight className="mt-0.5 h-4 w-4 shrink-0" aria-hidden />}
                            <span>
                              <span className="block">{g.nome}</span>
                              <span className="block text-xs text-muted-foreground">{documento(g.cpf)}</span>
                            </span>
                          </button>
                        </TableCell>
                        <TableCell className="text-right tabular-nums">{g.compras.length}</TableCell>
                        <TableCell className="whitespace-nowrap text-right font-medium tabular-nums">{brl(g.total)}</TableCell>
                        <TableCell className="whitespace-nowrap text-right tabular-nums">
                          {g.enviadas ? brl(g.totalEnviado) : <span className="text-muted-foreground">nada</span>}
                          <div className="text-xs text-muted-foreground">{g.enviadas} de {g.compras.length} {g.compras.length === 1 ? "compra" : "compras"}</div>
                        </TableCell>
                      </TableRow>
                      {vendo && (
                        <TableRow className="bg-muted/40 hover:bg-muted/40">
                          <TableCell colSpan={4} className="py-2">
                            <table className="w-full text-xs">
                              <thead className="text-muted-foreground">
                                <tr>
                                  <th className="py-1 text-left font-medium">Data</th>
                                  <th className="py-1 text-left font-medium">NF</th>
                                  <th className="py-1 text-right font-medium">Valor</th>
                                  <th className="py-1 pl-4 text-left font-medium">Enviado</th>
                                </tr>
                              </thead>
                              <tbody>
                                {g.compras.map((c) => (
                                  <tr key={c.id} className="border-t">
                                    <td className="py-1.5">{fmtData(c.data)}</td>
                                    <td className="py-1.5 font-mono">
                                      <span className="inline-flex items-center gap-1">
                                        {c.nf_entrada ?? "—"}
                                        {c.nf_entrada_chave && (
                                          <Button
                                            type="button"
                                            variant="ghost"
                                            size="icon"
                                            className="h-6 w-6 text-muted-foreground hover:text-foreground"
                                            aria-label={`Baixar DANFE da NF ${c.nf_entrada ?? ""}`}
                                            title="Baixar DANFE (PDF)"
                                            disabled={baixando !== null}
                                            onClick={() => handleDanfe(c.id!)}
                                          >
                                            {baixando === c.id ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <FileDown className="h-3.5 w-3.5" />}
                                          </Button>
                                        )}
                                      </span>
                                    </td>
                                    <td className="py-1.5 text-right tabular-nums">{brl(c.valor_pago)}</td>
                                    <td className="py-1.5 pl-4">
                                      {vendidaAAurora(c) ? (
                                        <span className="inline-flex items-center gap-1.5 rounded px-1.5 py-0.5" style={estiloEnviada(corDaLinha(c))}>
                                          <MarcaEnviada escura={linhaEscura(c)} /><span aria-hidden>Aurora</span>
                                        </span>
                                      ) : linhaPintada(c) ? (
                                        <span className="rounded px-1.5 py-0.5 font-medium" style={estiloEnviada(corDaLinha(c))}>{c.comprador}</span>
                                      ) : c.enviado ? (
                                        <span className="font-medium">{c.comprador}</span>
                                      ) : (
                                        <span className="text-muted-foreground">Não</span>
                                      )}
                                    </td>
                                  </tr>
                                ))}
                              </tbody>
                            </table>
                          </TableCell>
                        </TableRow>
                      )}
                    </Fragment>
                  );
                })}
              </TableBody>
            </Table>
          </div>
        </DialogContent>
      </Dialog>
    </>
  );
}
