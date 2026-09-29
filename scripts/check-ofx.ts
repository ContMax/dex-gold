// Check mínimo do parser OFX: node --experimental-strip-types scripts/check-ofx.ts
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { parseOfx } from "../src/lib/ofx.ts";

const ofx = parseOfx(readFileSync(new URL("../supabase/seed/extrato_setembro.ofx", import.meta.url), "latin1"));
assert.equal(ofx.periodoIni, "2026-08-31");
assert.equal(ofx.periodoFim, "2026-09-02");
assert.equal(ofx.transacoes.length, 4);
assert.deepEqual(ofx.transacoes[1], { fitid: "DG202609010000008990", data: "2026-09-01", valor: -89.9, descricao: "TARIFA", memo: "MENSALIDADE PACOTE SERVICOS" });
// FITID repetido no mesmo arquivo (Itaú: data + valor) não pode sumir.
const rep = (memo: string) => `<STMTTRN><TRNTYPE>DEBIT<DTPOSTED>20260824<TRNAMT>-17630.00<FITID>20260824-17.63000<MEMO>${memo}</STMTTRN>`;
const repetidos = parseOfx(rep("A") + rep("B") + rep("C")).transacoes;
assert.deepEqual(repetidos.map((t) => t.fitid), ["20260824-17.63000", "20260824-17.63000#2", "20260824-17.63000#3"]);
assert.deepEqual(repetidos.map((t) => t.memo), ["A", "B", "C"]);

console.log("ofx ok");
