import { useState, type FormEvent } from "react";
import { Eye, EyeOff, Loader2 } from "lucide-react";
import { supabase } from "@/integrations/supabase/client";
import { marca } from "@/client/marca";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";

// O Supabase Auth responde em inglês; o erro aparece junto do formulário, em português.
function traduzirErro(msg: string): string {
  if (/invalid login credentials/i.test(msg)) return "E-mail ou senha incorretos.";
  if (/email not confirmed/i.test(msg)) return `E-mail ainda não confirmado. Fale com a ${marca.suporte}.`;
  if (/failed to fetch|network/i.test(msg)) return "Sem conexão com o servidor. Verifique a internet e tente de novo.";
  if (/rate limit|too many/i.test(msg)) return "Muitas tentativas seguidas. Aguarde um minuto e tente de novo.";
  return msg;
}

function PoweredBy({ className }: { className?: string }) {
  return (
    <div className={className}>
      <span className="font-apoio text-[11px] uppercase tracking-[0.2em] text-muted-foreground">powered by</span>
      <a href="https://administra360.com.br" target="_blank" rel="noopener noreferrer" className="cursor-pointer rounded-sm focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2">
        <img src={marca.logoPlataforma} alt={marca.plataforma} width={900} height={173} className="h-[32px] w-auto" />
      </a>
    </div>
  );
}

export default function Login() {
  const [email, setEmail] = useState("");
  const [senha, setSenha] = useState("");
  const [verSenha, setVerSenha] = useState(false);
  const [loading, setLoading] = useState(false);
  const [erro, setErro] = useState<string | null>(null);

  async function handleEntrar(e: FormEvent) {
    e.preventDefault();
    setErro(null);
    setLoading(true);
    const { error } = await supabase.auth.signInWithPassword({ email: email.trim(), password: senha });
    setLoading(false);
    if (error) setErro(traduzirErro(error.message));
  }

  return (
    <div className="min-h-screen bg-[#FAFAF9] lg:grid lg:grid-cols-[1.2fr_1fr]">
      {/* Painel da marca do cliente. O fundo é a cor exata da logo, para ela não virar uma "caixa". */}
      <section className="flex flex-col items-center justify-center bg-grafite px-6 py-8 text-white lg:py-16">
        {/* O PNG sai do exportador com a última linha e coluna brancas: o contêiner corta a borda. */}
        <div className="h-28 w-28 overflow-hidden lg:h-72 lg:w-72">
          <img src={marca.logoCliente} alt={marca.nome} width={782} height={782} className="h-full w-full scale-[1.02]" />
        </div>
        <div className="text-center">
          <h1 className="hidden font-marca text-5xl font-medium tracking-wide lg:block">{marca.produto}</h1>
          <div aria-hidden className="mx-auto my-5 hidden h-px w-16 bg-ouro lg:block" />
          <p className="font-apoio text-[11px] uppercase tracking-[0.3em] text-ouro lg:text-xs">
            {marca.servico} · {marca.nome}
          </p>
        </div>
      </section>

      <main className="flex min-h-[calc(100vh-13rem)] flex-col px-6 py-10 lg:min-h-screen lg:px-16">
        <div className="flex flex-1 items-center justify-center">
          <form onSubmit={handleEntrar} className="w-full max-w-sm space-y-6" noValidate>
            <div className="space-y-1">
              <h2 className="font-marca text-4xl font-semibold text-grafite">Entrar</h2>
              <p className="text-sm text-muted-foreground">Acesse o {marca.produto.toLowerCase()} da {marca.nome}.</p>
            </div>

            <div className="space-y-4">
              <div className="space-y-1.5">
                <Label htmlFor="email">E-mail</Label>
                <Input
                  id="email"
                  type="email"
                  autoComplete="username"
                  inputMode="email"
                  required
                  autoFocus
                  value={email}
                  onChange={(e) => setEmail(e.target.value)}
                  className="h-11 bg-white focus-visible:ring-grafite"
                />
              </div>
              <div className="space-y-1.5">
                <Label htmlFor="senha">Senha</Label>
                <div className="relative">
                  <Input
                    id="senha"
                    type={verSenha ? "text" : "password"}
                    autoComplete="current-password"
                    required
                    value={senha}
                    onChange={(e) => setSenha(e.target.value)}
                    className="h-11 bg-white pr-11 focus-visible:ring-grafite"
                  />
                  <button
                    type="button"
                    onClick={() => setVerSenha((v) => !v)}
                    aria-label={verSenha ? "Ocultar senha" : "Mostrar senha"}
                    aria-pressed={verSenha}
                    className="absolute inset-y-0 right-0 flex w-11 cursor-pointer items-center justify-center rounded-r-md text-muted-foreground transition-colors duration-200 hover:text-grafite focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-grafite"
                  >
                    {verSenha ? <EyeOff className="size-4" /> : <Eye className="size-4" />}
                  </button>
                </div>
              </div>
            </div>

            {erro && (
              <p role="alert" className="rounded-md border border-destructive/30 bg-destructive/5 px-3 py-2 text-sm text-destructive">
                {erro}
              </p>
            )}

            <Button
              type="submit"
              disabled={loading || !email.trim() || !senha}
              className="h-11 w-full cursor-pointer bg-grafite text-white transition-colors duration-200 hover:bg-grafite/90 focus-visible:ring-grafite"
            >
              {loading ? <><Loader2 className="size-4 animate-spin motion-reduce:animate-none" /> Entrando…</> : "Entrar"}
            </Button>

            <p className="text-center text-xs text-muted-foreground">
              Esqueceu a senha? Fale com a {marca.suporte}.
            </p>
          </form>
        </div>

        <PoweredBy className="mt-10 flex items-center justify-center gap-3" />
      </main>
    </div>
  );
}
