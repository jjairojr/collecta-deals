import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync, readdirSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";

// G1189: cada texto claro do checkout (ORDER_ERRORS em lib/checkout.ts) só aparece se o
// servidor devolver exatamente a mesma string em {"error": ...}. Este teste lê o código Go
// e exige que cada chave exista lá como texto. O lado Go tem o teste espelho em
// internal/api/order_errors_contract_test.go.
const raiz = fileURLToPath(new URL("../../", import.meta.url));
const checkout = readFileSync(join(raiz, "storefront/lib/checkout.ts"), "utf8");

function chavesOrderErrors(src) {
  const bloco = src.match(/const ORDER_ERRORS[^=]*=\s*\{([\s\S]*?)\n\};/);
  assert.ok(bloco, "ORDER_ERRORS não encontrado em lib/checkout.ts");
  const chaves = [...bloco[1].matchAll(/^\s*(?:"([^"]+)"|([A-Za-z_]\w*))\s*:/gm)].map((m) => m[1] ?? m[2]);
  assert.ok(chaves.length > 0, "ORDER_ERRORS sem chaves");
  return chaves;
}

function codigoGo(pasta) {
  return readdirSync(join(raiz, pasta), { recursive: true })
    .filter((f) => f.endsWith(".go") && !f.endsWith("_test.go"))
    .map((f) => readFileSync(join(raiz, pasta, f), "utf8"))
    .join("\n");
}

const go = codigoGo("internal/api");

test("G1189: cada chave de ORDER_ERRORS é uma string que o servidor devolve", () => {
  const faltando = chavesOrderErrors(checkout).filter((chave) => !go.includes(`"${chave}`));
  assert.deepEqual(faltando, [], `chaves sem string igual em internal/api/*.go: ${faltando.join(", ")}`);
});

test("G1189: as recusas de dado do cliente têm texto claro no site", () => {
  const chaves = new Set(chavesOrderErrors(checkout));
  for (const recusa of [
    "nome inválido",
    "e-mail inválido",
    "telefone inválido",
    "cpf inválido",
    "cep inválido",
    "endereço incompleto",
    "uf inválida",
    "cupom exige login",
  ]) {
    assert.ok(chaves.has(recusa), `"${recusa}" sem texto em ORDER_ERRORS`);
    assert.ok(go.includes(`"${recusa}"`), `"${recusa}" não está mais em internal/api/*.go`);
  }
});
