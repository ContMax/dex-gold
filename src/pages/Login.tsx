import { useState, type FormEvent } from "react";
import { Eye, EyeOff, Loader2 } from "lucide-react";
import { supabase } from "@/integrations/supabase/client";
import { marca, lojasDoGrupo } from "@/client/marca";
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

// "VO Joias e L'Femme" — o login fala das lojas que o BPO atende, não só da primeira.
const nomesDasLojas = lojasDoGrupo.map((l) => l.nome).join(" e ");
const nomesDasLojasComArtigo = lojasDoGrupo.map((l) => `da ${l.nome}`).join(" e ");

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
      {/*
        As lojas do grupo lado a lado, cada uma sobre a cor exata do fundo da própria logo
        (nada de "caixa" em volta). O medalhão na costura diz que é um portal só para as duas.
      */}
      <section className="relative grid grid-cols-2">
        <h1 className="sr-only">{marca.produto} — {nomesDasLojas}</h1>
        {lojasDoGrupo.map((loja) => (
          <div
            key={loja.nome}
            style={{ backgroundColor: loja.fundo }}
            className="flex min-w-0 flex-col items-center justify-center gap-3 px-6 py-8 lg:gap-6 lg:px-12 lg:py-16"
          >
            <img
              src={loja.logo}
              alt={loja.nome}
              width={loja.largura}
              height={loja.altura}
              className="h-16 w-auto max-w-full object-contain sm:h-24 lg:h-36 xl:h-44 2xl:h-52"
            />
            <p aria-hidden style={{ color: loja.rotulo }} className="font-apoio text-[10px] uppercase tracking-[0.3em] lg:text-xs">
              {loja.nome}
            </p>
          </div>
        ))}
        <span
          aria-hidden
          className="absolute left-1/2 top-1/2 flex size-10 -translate-x-1/2 -translate-y-1/2 items-center justify-center rounded-full bg-[#FAFAF9] font-marca text-2xl italic leading-none text-grafite shadow-[0_2px_8px_-2px_rgb(0_0_0/0.25)] lg:size-14 lg:text-4xl"
        >
          &amp;
        </span>
      </section>

      <main className="flex min-h-[calc(100vh-13rem)] flex-col px-6 py-10 lg:min-h-screen lg:px-16">
        <div className="flex flex-1 items-center justify-center">
          <form onSubmit={handleEntrar} className="w-full max-w-sm space-y-6" noValidate>
            <div className="space-y-1">
              <h2 className="font-marca text-4xl font-semibold text-grafite">Entrar</h2>
              <p className="text-sm text-muted-foreground">{marca.servico} {nomesDasLojasComArtigo}.</p>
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
