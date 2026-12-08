import { useState } from "react";
import { useMutation, useQuery } from "@tanstack/react-query";
import { toast } from "sonner";
import { supabase } from "@/integrations/supabase/client";
import { queryClient } from "@/lib/queryClient";
import { rotuloEntidade } from "@/lib/entidade";
import { useEntidade } from "@/hooks/useEntidade";
import { useAuth, type Papel } from "@/hooks/useAuth";
import { rotuloPapel } from "@/client/acesso";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";

// Cadastros › Usuários: criar login, papel, empresas e ativo. Criar e salvar passam
// pela Edge Function `usuarios` (9066): ela usa a service role para o Auth e confere
// quem pode o quê. Admin cadastra qualquer papel; dono, só funcionário ou dono das
// empresas dele. A lista vem de fn_usuarios() (admin: todos; dono: os das empresas dele).

type Usuario = { id: string; nome: string; email: string; papel: Papel; ativo: boolean; ultimo_acesso: string | null; entidades: string[] };
type Edicao = Usuario & { novo?: boolean; senha?: string };

const PAPEIS: Papel[] = ["admin", "operador", "dono", "funcionario"];
const DO_CLIENTE = (p: Papel) => p === "dono" || p === "funcionario";

const descricaoPapel: Record<Papel, string> = {
  admin: "O portal inteiro, inclusive Cadastros.",
  operador: "Grava todo o financeiro, menos Cadastros.",
  dono: "Lê o financeiro das empresas marcadas e cadastra funcionários.",
  funcionario: "Demandas e documentos da remessa. Não vê o financeiro.",
};

const quando = (iso: string | null) => (iso ? new Date(iso).toLocaleDateString("pt-BR") : "nunca");

// A função responde { erro }; o supabase-js embrulha num erro genérico. Desembrulha.
async function chamarUsuarios(corpo: Record<string, unknown>) {
  const { data, error } = await supabase.functions.invoke("usuarios", { body: corpo });
  if (error) {
    let mensagem = error.message;
    try {
      mensagem = (await (error as { context?: Response }).context?.json())?.erro ?? mensagem;
    } catch {
      /* sem JSON */
    }
    throw new Error(mensagem);
  }
  return data as { id: string };
}

const gerarSenha = () => {
  const c = "ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnpqrstuvwxyz23456789";
  return Array.from(crypto.getRandomValues(new Uint32Array(12)), (n) => c[n % c.length]).join("");
};

export default function Usuarios() {
  const { entidades } = useEntidade();
  const { papel: meuPapel, userId } = useAuth();
  const ehDono = meuPapel === "dono";
  const papeisPermitidos = ehDono ? PAPEIS.filter(DO_CLIENTE) : PAPEIS;
  const lista = useQuery({
    queryKey: ["cad_usuarios"],
    queryFn: async () => {
      const { data, error } = await supabase.rpc("fn_usuarios");
      if (error) throw new Error(error.message);
      return (data ?? []) as Usuario[];
    },
  });
  const [edit, setEdit] = useState<Edicao | null>(null);
  const nomeEnt = (id: string) => {
    const e = entidades.find((x) => x.id === id);
    return e ? rotuloEntidade(e) : "—";
  };

  const salvar = useMutation({
    mutationFn: (u: Edicao) =>
      chamarUsuarios(u.novo
        ? { acao: "criar", email: u.email, senha: u.senha, nome: u.nome, papel: u.papel, entidades: u.entidades }
        : { acao: "salvar", id: u.id, nome: u.nome, papel: u.papel, ativo: u.ativo, entidades: u.entidades }),
    onSuccess: (_, u) => {
      toast.success(u.novo ? `Login criado para ${u.email}. Passe a senha para a pessoa.` : "Salvo.");
      queryClient.invalidateQueries({ queryKey: ["cad_usuarios"] });
      setEdit(null);
    },
    onError: (e: Error) => toast.error(e.message),
  });

  const novo = () =>
    setEdit({ id: "", novo: true, nome: "", email: "", senha: gerarSenha(), papel: "funcionario", ativo: true, ultimo_acesso: null, entidades: [] });
  // Dono não altera usuário da ContMax (a função recusaria): a linha não abre.
  const podeEditar = (u: Usuario) => !ehDono || DO_CLIENTE(u.papel);
  const alternar = (id: string) => edit && setEdit({ ...edit, entidades: edit.entidades.includes(id) ? edit.entidades.filter((x) => x !== id) : [...edit.entidades, id] });
  const semEmpresa = !!edit && DO_CLIENTE(edit.papel) && edit.entidades.length === 0;
  const novoIncompleto = !!edit?.novo && (!edit.email.trim() || (edit.senha ?? "").length < 8);

  return (
    <>
      <div className="mb-3 flex justify-end">
        <Button size="sm" onClick={novo}>Novo usuário</Button>
      </div>
      <Table>
        <TableHeader>
          <TableRow><TableHead>Nome</TableHead><TableHead>E-mail</TableHead><TableHead>Papel</TableHead><TableHead>Empresas</TableHead><TableHead>Último acesso</TableHead><TableHead>Ativo</TableHead></TableRow>
        </TableHeader>
        <TableBody>
          {lista.isLoading && <TableRow><TableCell colSpan={6} className="text-center text-muted-foreground">Carregando…</TableCell></TableRow>}
          {lista.error && <TableRow><TableCell colSpan={6} className="text-center text-destructive">{lista.error.message}</TableCell></TableRow>}
          {lista.isSuccess && lista.data.length === 0 && <TableRow><TableCell colSpan={6} className="text-center text-muted-foreground">Nenhum usuário das suas empresas ainda.</TableCell></TableRow>}
          {(lista.data ?? []).map((u) => (
            <TableRow
              key={u.id}
              className={[podeEditar(u) ? "cursor-pointer" : "", u.ativo ? "" : "text-muted-foreground"].join(" ")}
              onClick={() => podeEditar(u) && setEdit(u)}
            >
              <TableCell>{u.nome}</TableCell>
              <TableCell className="text-sm">{u.email}</TableCell>
              <TableCell>{rotuloPapel[u.papel]}</TableCell>
              <TableCell className="text-sm">
                {DO_CLIENTE(u.papel)
                  ? (u.entidades.length ? u.entidades.map(nomeEnt).join(", ") : <span className="text-amber-700">nenhuma</span>)
                  : <span className="text-muted-foreground">todas</span>}
              </TableCell>
              <TableCell className="whitespace-nowrap text-sm">{quando(u.ultimo_acesso)}</TableCell>
              <TableCell>{u.ativo ? "sim" : "não"}</TableCell>
            </TableRow>
          ))}
        </TableBody>
      </Table>
      <Dialog open={!!edit} onOpenChange={(o) => !o && setEdit(null)}>
        {edit && (
          <DialogContent>
            <DialogHeader>
              <DialogTitle>{edit.novo ? "Novo usuário" : edit.nome}</DialogTitle>
              <DialogDescription>
                {edit.novo ? "O login já nasce confirmado: passe o e-mail e a senha para a pessoa entrar." : edit.email}
              </DialogDescription>
            </DialogHeader>
            <div className="space-y-3">
              <div className="space-y-1">
                <Label htmlFor="u-nome">Nome</Label>
                <Input id="u-nome" value={edit.nome} onChange={(e) => setEdit({ ...edit, nome: e.target.value })} />
              </div>
              {edit.novo && (
                <>
                  <div className="space-y-1">
                    <Label htmlFor="u-email">E-mail</Label>
                    <Input id="u-email" type="email" autoComplete="off" value={edit.email} onChange={(e) => setEdit({ ...edit, email: e.target.value })} />
                  </div>
                  <div className="space-y-1">
                    <Label htmlFor="u-senha">Senha</Label>
                    <div className="flex flex-wrap gap-2">
                      <Input id="u-senha" autoComplete="new-password" className="min-w-[10rem] flex-1 font-mono" value={edit.senha ?? ""} onChange={(e) => setEdit({ ...edit, senha: e.target.value })} />
                      <Button type="button" variant="outline" onClick={() => setEdit({ ...edit, senha: gerarSenha() })}>Gerar</Button>
                      <Button type="button" variant="outline" onClick={() => navigator.clipboard.writeText(edit.senha ?? "").then(() => toast.success("Senha copiada."))}>Copiar</Button>
                    </div>
                    <p className="text-xs text-muted-foreground">Mínimo de 8 caracteres.</p>
                  </div>
                </>
              )}
              <div className="space-y-1">
                <Label>Papel</Label>
                <Select value={edit.papel} onValueChange={(v) => setEdit({ ...edit, papel: v as Papel })}>
                  <SelectTrigger><SelectValue /></SelectTrigger>
                  <SelectContent>{papeisPermitidos.map((p) => <SelectItem key={p} value={p}>{rotuloPapel[p]}</SelectItem>)}</SelectContent>
                </Select>
                <p className="text-xs text-muted-foreground">{descricaoPapel[edit.papel]}</p>
              </div>
              {DO_CLIENTE(edit.papel) && (
                <fieldset className="space-y-1">
                  <legend className="text-sm font-medium">Empresas</legend>
                  {entidades.map((e) => (
                    <label key={e.id} className="flex items-center gap-2 text-sm">
                      <input type="checkbox" checked={edit.entidades.includes(e.id)} onChange={() => alternar(e.id)} />
                      {rotuloEntidade(e)}
                    </label>
                  ))}
                  {semEmpresa && <p className="text-xs text-amber-700">Marque ao menos uma empresa.</p>}
                </fieldset>
              )}
              {!edit.novo && edit.id !== userId && (
                <label className="flex items-center gap-2 text-sm">
                  <input type="checkbox" checked={edit.ativo} onChange={(e) => setEdit({ ...edit, ativo: e.target.checked })} />
                  Ativo <span className="text-xs text-muted-foreground">(desativar tira o acesso sem apagar o histórico)</span>
                </label>
              )}
            </div>
            <DialogFooter>
              <Button variant="outline" onClick={() => setEdit(null)}>Cancelar</Button>
              <Button disabled={!edit.nome.trim() || semEmpresa || novoIncompleto || salvar.isPending} onClick={() => salvar.mutate(edit)}>
                {edit.novo ? "Criar login" : "Salvar"}
              </Button>
            </DialogFooter>
          </DialogContent>
        )}
      </Dialog>
    </>
  );
}
