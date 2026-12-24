import "./hooks.mjs";
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync, readdirSync, statSync } from "node:fs";
import { fileURLToPath } from "node:url";
import path from "node:path";

// G907 (gaps.md; texto do Designer em design.md, "Rodada 21/12 ~18h45"). Com a #412, o servidor
// recusa com 409 {"error":"previous_order_active","previousOrder":N} quando o mesmo CPF ou e-mail
// já tem um pedido valendo. Antes, a tela caía no genérico "Tente de novo", que convida a pagar de
// novo. Regra do CEO: só o número do anterior, sem status, valor, itens, data, link nem id, e o
// número não vai a GA4, Meta, URL, console nem storage.

const { previousOrderText, orderErrorText } = await import("../lib/checkout.ts");
const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const tela = readFileSync(path.join(root, "components/checkout/CheckoutView.tsx"), "utf8");

const COM = (n) =>
  `Já existe o pedido #${n} com estes dados. Este não foi criado e nada foi cobrado. Confira o #${n} antes de comprar de novo.`;
const SEM =
  "Já existe um pedido com estes dados. Este não foi criado e nada foi cobrado. Confira esse pedido antes de comprar de novo.";
const GENERICO = "Não foi possível criar o pedido. Tente de novo em instantes.";

test("com número: o texto exato do Designer, com #N sem ponto de milhar", () => {
  assert.equal(previousOrderText(73918), COM(73918));
  assert.equal(previousOrderText(7), COM(7));
  assert.equal(previousOrderText(1234567), COM(1234567));
});

test("sem número válido: ausente, não inteiro, zero, negativo ou outro tipo mostra o texto sem número", () => {
  for (const n of [undefined, null, 0, -3, 1.5, Number.NaN, Number.POSITIVE_INFINITY, 2 ** 60, "73918", "", true, {}, [73918]]) {
    assert.equal(previousOrderText(n), SEM, String(n));
  }
});

test("nenhum dos dois textos fala de status, valor, link ou do genérico", () => {
  for (const t of [previousOrderText(73918), SEM]) {
    assert.doesNotMatch(t, /pago|paga|R\$|Pix|pedido\/|https?:|status|enviado|aprovad/i, t);
    assert.notEqual(t, GENERICO);
    assert.doesNotMatch(t, /tente de novo/i, "não convida a pagar de novo");
    assert.match(t, /nada foi cobrado/);
  }
  // Só o número aparece: nenhum outro algarismo no texto.
  assert.deepEqual(previousOrderText(73918).match(/\d+/g), ["73918", "73918"]);
  assert.equal(SEM.match(/\d/), null);
  // O código do servidor não tem texto em ORDER_ERRORS: sem o ramo próprio cairia no genérico.
  assert.equal(orderErrorText("previous_order_active"), GENERICO);
});

test("o checkout trata o 409 antes do genérico, no mesmo aviso, e só põe o texto na tela", () => {
  const envio = tela.slice(tela.indexOf('const res = await fetch("/api/pedido"'), tela.indexOf("const whatsapp = () =>"));
  const ramo = envio.match(
    /\} else if \(data\.error === "previous_order_active"\) \{\n((?:\s*\/\/[^\n]*\n)*)\s*setNotice\(previousOrderText\(data\.previousOrder\)\);\n\s*\} else \{\n\s*setNotice\(orderErrorText\(data\.error\)\);/,
  );
  assert.ok(ramo, "else if próprio, logo antes do genérico, com só o setNotice");
  // O número só aparece nesse ramo da tela.
  assert.equal(tela.match(/previousOrder\b/g).length, 1);
  assert.match(tela, /\n  previousOrderText,\n/);
});

test("o aviso só é desenhado: nada leva o texto do aviso a evento, URL, console ou storage", () => {
  const linhas = tela.split("\n").filter((l) => /\bnotice\b/.test(l));
  assert.ok(linhas.length > 0);
  for (const l of linhas) {
    assert.doesNotMatch(l, /track|dataLayer|gtag|fbq|console\.|Storage|location|router\.|history\.|searchParams/, l);
  }
  // Os 3 lugares do aviso de hoje seguem: no passo sem a barra, no resumo (≥ 1024) e na barra (< 1024).
  assert.equal(tela.match(/\{!showBar && notice && \(/g)?.length, 1);
  assert.equal(tela.match(/\{notice && \(/g)?.length, 2);
});

test("previousOrder não aparece em nenhum outro arquivo do site fora da tela e de lib/checkout.ts", () => {
  const achados = [];
  const andar = (dir) => {
    for (const nome of readdirSync(dir)) {
      if (["node_modules", ".next", "tests"].includes(nome)) {
        continue;
      }
      const p = path.join(dir, nome);
      if (statSync(p).isDirectory()) {
        andar(p);
      } else if (/\.(ts|tsx)$/.test(nome) && /previousOrder\b/.test(readFileSync(p, "utf8"))) {
        achados.push(path.relative(root, p));
      }
    }
  };
  for (const d of ["app", "components", "lib"]) {
    andar(path.join(root, d));
  }
  assert.deepEqual(achados.sort(), ["components/checkout/CheckoutView.tsx", "lib/checkout.ts"]);
  const lib = readFileSync(path.join(root, "lib/checkout.ts"), "utf8");
  const fn = lib.slice(lib.indexOf("export function previousOrderText"), lib.indexOf("export const ORDER_STORAGE_PREFIX"));
  assert.doesNotMatch(fn, /console\.|Storage|track|dataLayer|location/);
});
