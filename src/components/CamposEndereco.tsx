import { useRef, useState } from "react";
import { Loader2 } from "lucide-react";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { buscarCep, cepValido } from "@/lib/cep";

/**
 * O bloco de endereço, um só, para os quatro cadastros.
 *
 * Antes disto o mesmo JSX estava copiado em entidade, fornecedor e no cadastro
 * rápido de pessoa — e já tinha divergido: "Logradouro" num, "Endereço" noutro,
 * e o de pessoa **sem complemento**, embora `pessoa.complemento` exista no banco
 * desde a primeira migration.
 *
 * Ao completar oito dígitos no CEP, busca e preenche sozinho.
 */
export type Endereco = {
  cep?: string | null;
  logradouro?: string | null;
  numero?: string | null;
  complemento?: string | null;
  bairro?: string | null;
  cidade?: string | null;
  uf?: string | null;
};

type Props<T extends Endereco> = {
  valor: T;
  onChange: (patch: Partial<Endereco>) => void;
  desabilitado?: boolean;
};

function Campo({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <div className="space-y-1">
      <Label>{label}</Label>
      {children}
    </div>
  );
}

export function CamposEndereco<T extends Endereco>({ valor, onChange, desabilitado }: Props<T>) {
  const [buscando, setBuscando] = useState(false);
  const [aviso, setAviso] = useState<string | null>(null);
  const numeroRef = useRef<HTMLInputElement>(null);
  // Evita repetir a consulta do mesmo CEP a cada tecla depois de completo.
  const ultimoBuscado = useRef<string>("");

  async function aoDigitarCep(bruto: string) {
    const cep = bruto.replace(/\D/g, "").slice(0, 8);
    onChange({ cep: cep || null });
    setAviso(null);

    if (!cepValido(cep) || cep === ultimoBuscado.current) return;
    ultimoBuscado.current = cep;

    setBuscando(true);
    const achado = await buscarCep(cep);
    setBuscando(false);

    if (!achado) {
      setAviso("CEP não encontrado. Preencha o endereço à mão.");
      return;
    }

    // ⚠ Só preenche o que voltou preenchido. CEP de município inteiro não traz
    // logradouro nem bairro, e apagar o que a pessoa digitou seria pior que
    // não preencher nada.
    // O CEP vai junto: se o pai montar o estado a partir de uma cópia anterior
    // à digitação, o endereço entraria e o próprio CEP sumiria.
    const patch: Partial<Endereco> = { cep };
    if (achado.logradouro) patch.logradouro = achado.logradouro;
    if (achado.bairro) patch.bairro = achado.bairro;
    if (achado.cidade) patch.cidade = achado.cidade;
    if (achado.uf) patch.uf = achado.uf;
    onChange(patch);

    if (!achado.logradouro) {
      setAviso("Este CEP cobre a cidade inteira — informe a rua e o bairro.");
    }
    // Só falta o número: leva o cursor para lá.
    numeroRef.current?.focus();
  }

  return (
    <>
      <div className="col-span-2">
        <Campo label="CEP">
          <div className="relative">
            <Input
              value={valor.cep ?? ""}
              maxLength={9}
              inputMode="numeric"
              placeholder="00000-000"
              className="pr-8"
              disabled={desabilitado}
              onChange={(e) => void aoDigitarCep(e.target.value)}
            />
            {/* ⚠ O wrapper centraliza e só o ícone gira: `animate-spin` define
                `transform` e anularia um `-translate-y-1/2` no mesmo elemento. */}
            {buscando && (
              <span className="pointer-events-none absolute inset-y-0 right-2 flex items-center">
                <Loader2 className="h-4 w-4 animate-spin text-muted-foreground" />
              </span>
            )}
          </div>
        </Campo>
      </div>
      <div className="col-span-3">
        <Campo label="Endereço">
          <Input
            value={valor.logradouro ?? ""}
            disabled={desabilitado}
            onChange={(e) => onChange({ logradouro: e.target.value || null })}
          />
        </Campo>
      </div>
      <div className="col-span-1">
        <Campo label="Número">
          <Input
            ref={numeroRef}
            value={valor.numero ?? ""}
            disabled={desabilitado}
            onChange={(e) => onChange({ numero: e.target.value || null })}
          />
        </Campo>
      </div>
      <div className="col-span-2">
        <Campo label="Complemento">
          <Input
            value={valor.complemento ?? ""}
            disabled={desabilitado}
            onChange={(e) => onChange({ complemento: e.target.value || null })}
          />
        </Campo>
      </div>
      <div className="col-span-2">
        <Campo label="Bairro">
          <Input
            value={valor.bairro ?? ""}
            disabled={desabilitado}
            onChange={(e) => onChange({ bairro: e.target.value || null })}
          />
        </Campo>
      </div>
      <div className="col-span-1">
        <Campo label="Cidade">
          <Input
            value={valor.cidade ?? ""}
            disabled={desabilitado}
            onChange={(e) => onChange({ cidade: e.target.value || null })}
          />
        </Campo>
      </div>
      {/* uf char(2) maiúsculo — as constraints *_uf_formato recusam minúscula. */}
      <div className="col-span-1">
        <Campo label="UF">
          <Input
            value={valor.uf ?? ""}
            maxLength={2}
            disabled={desabilitado}
            onChange={(e) =>
              onChange({ uf: e.target.value.toUpperCase().replace(/[^A-Z]/g, "") || null })
            }
          />
        </Campo>
      </div>
      {aviso && <p className="col-span-6 text-xs text-muted-foreground">{aviso}</p>}
    </>
  );
}
