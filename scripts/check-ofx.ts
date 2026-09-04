// Check mínimo do parser OFX: node --experimental-strip-types scripts/check-ofx.ts
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { parseOfx } from "../src/lib/ofx.ts";

const ofx = parseOfx(readFileSync(new URL("../supabase/seed/extrato_setembro.ofx", import.meta.url), "latin1"));
assert.equal(ofx.periodoIni, "2026-08-31");
assert.equal(ofx.periodoFim, "2026-09-02");
assert.equal(ofx.transacoes.length, 4);
assert.deepEqual(ofx.transacoes[1], { fitid: "DG202609010000008990", data: "2026-09-01", valor: -89.9, descricao: "TARIFA", memo: "MENSALIDADE PACOTE SERVICOS" });
console.log("ofx ok");
