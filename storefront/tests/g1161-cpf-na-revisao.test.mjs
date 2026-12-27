import "./hooks.mjs";
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

// G1161: na Revisão, o comprador confere o CPF sem o número inteiro na tela.
const { hiddenCPF, maskCPF } = await import("../lib/checkout.ts");

const root = path.join(path.dirname(fileURLToPath(import.meta.url)), "..");
const view = readFileSync(path.join(root, "components/checkout/CheckoutView.tsx"), "utf8");

// CPF inventado, só para o teste.
const CPF = "123.456.789-09";

test("mostra só os 2 últimos blocos do CPF", () => {
  assert.equal(hiddenCPF(CPF), "***.***.789-09");
  assert.equal(hiddenCPF("12345678909"), "***.***.789-09");
  assert.equal(hiddenCPF(maskCPF("12345678909")), "***.***.789-09");
});

test("os 6 primeiros dígitos nunca aparecem", () => {
  const shown = hiddenCPF(CPF);
  assert.ok(!shown.includes("123"));
  assert.ok(!shown.includes("456"));
  assert.ok(!/\d{3}\.\d{3}\.\d{3}/.test(shown));
});

test("CPF vazio ou incompleto não mostra linha", () => {
  assert.equal(hiddenCPF(""), "");
  assert.equal(hiddenCPF("123.456.789-0"), "");
  assert.equal(hiddenCPF("123.456"), "");
});

test("a Revisão traz a linha do CPF escondido logo depois do telefone", () => {
  const start = view.indexOf('<ReviewBlock title="Seus dados"');
  assert.ok(start > 0, "bloco Seus dados");
  const block = view.slice(start, view.indexOf("</ReviewBlock>", start));
  // G1312: telefone e CPF quebram só entre as partes, cada parte inteira.
  const phone = block.indexOf("{phoneParts(buyer.phone).map(");
  const cpf = block.search(/\{hiddenCPF\(buyer\.cpf\) && \(\s*<p className="text-muted">\s*CPF <span className="whitespace-nowrap">\{hiddenCPF\(buyer\.cpf\)\}<\/span>\s*<\/p>/);
  assert.ok(phone > 0, "linha do telefone");
  assert.ok(cpf > phone, "linha do CPF depois do telefone");
  assert.ok(!/\{\s*(?:maskCPF\()?buyer\.cpf\)?\s*\}/.test(block), "CPF inteiro nunca no bloco");
});
