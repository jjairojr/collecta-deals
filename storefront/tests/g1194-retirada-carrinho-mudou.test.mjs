import "./hooks.mjs";
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

// G1194 (design.md, "Rodada (25/12 noite) · 14ª volta"): quem marcou a retirada e depois mudou o
// carrinho voltava sem a retirada. Agora a retirada segue a cotação da loja e volta marcada, na
// Entrega, com "Seu carrinho mudou. A retirada em Goiânia-GO continua marcada.". Retirada que
// falha fica com RESUME_PICKUP_FAILED. Envio, juntar e cofre seguem como antes.
// Preço e frete não mudam: nada aqui calcula valor.

const resume = await import("../lib/checkout-resume.ts");
const read = (p) => readFileSync(new URL(`../${p}`, import.meta.url), "utf8");
const code = (src) => src.replace(/\/\*[\s\S]*?\*\//g, "").replace(/\/\/.*$/gm, "");
const view = code(read("components/checkout/CheckoutView.tsx"));

// A volta da aba com o carrinho mudado, guardada no Pagamento.
const changed = (mode) => ({ source: "local", mode, cep: "", wanted: 0, step: 3, reached: 3, cartChanged: true });

test("o texto novo é o da spec, ao lado do de carrinho mudado", () => {
  assert.equal(resume.RESUME_CART_PICKUP, "Seu carrinho mudou. A retirada em Goiânia-GO continua marcada.");
  assert.equal(resume.RESUME_CART_CHANGED, "Seu carrinho mudou. Escolha de novo a forma de envio.");
});

test("carrinho mudado: só a retirada guarda o modo; envio, juntar e cofre viram envio", () => {
  assert.equal(resume.resumeMode("pickup", true), "pickup");
  for (const m of ["ship", "join", "vault"]) {
    assert.equal(resume.resumeMode(m, true), "ship", m);
  }
  for (const m of ["pickup", "ship", "join", "vault"]) {
    assert.equal(resume.resumeMode(m, false), m, m);
  }
  assert.match(view, /const mode: Mode = resumeMode\(r\.draft\.mode, cartChanged\);/);
  assert.match(view, /if \(r\.cartChanged && r\.mode !== "pickup"\) \{\s*outcome = "cart";/);
  // A retirada segue pelo caminho da loja de sempre: cotação nova, depois localOutcome.
  assert.match(view, /const option = r\.mode === "pickup" \? pickupOption :/);
  assert.match(view, /setRestoring\(\{\s*source: r\.source,\s*mode,\s*cartChanged,/);
});

test("retirada que voltou com o carrinho mudado: marcada, na Entrega, com o texto novo", () => {
  const e = resume.resumeEnding(changed("pickup"), resume.localOutcome({ serviceID: -1 }, false), null);
  assert.deepEqual([e.back, e.opens, e.reached, e.toShip], [false, 1, 1, false]);
  assert.equal(e.text, resume.RESUME_CART_PICKUP);
  // O mesmo pelo nome do desfecho.
  const d = resume.resumeEnding(changed("pickup"), "cart-pickup", null);
  assert.deepEqual([d.opens, d.toShip, d.text], [1, false, resume.RESUME_CART_PICKUP]);
  // Carrinho igual: volta ao passo guardado, como antes.
  const same = resume.resumeEnding({ ...changed("pickup"), cartChanged: false }, "local", null);
  assert.deepEqual([same.back, same.opens, same.toShip, same.text], [true, 3, false, resume.RESUME_BACK]);
});

test("retirada que falhou com o carrinho mudado: RESUME_PICKUP_FAILED e envio", () => {
  const e = resume.resumeEnding(changed("pickup"), resume.localOutcome(null, true), null);
  assert.deepEqual([e.opens, e.reached, e.toShip], [1, 1, true]);
  assert.equal(e.text, resume.RESUME_PICKUP_FAILED);
  // Sumiu sem erro: o aviso de carrinho mudado de antes.
  const gone = resume.resumeEnding(changed("pickup"), resume.localOutcome(null, false), null);
  assert.deepEqual([gone.opens, gone.toShip, gone.text], [1, true, resume.RESUME_CART_CHANGED]);
  // 5 s sem resposta: o topo fica sem aviso (G966/G970).
  const slow = resume.resumeEnding(changed("pickup"), resume.giveUpOutcome("pickup", false), null);
  assert.deepEqual([slow.opens, slow.text], [1, null]);
});

test("retirada que responde depois dos 5 s, com o carrinho mudado, também volta marcada", () => {
  // O caminho tardio (G966) passa o "local" ao mesmo resumeEnding, com o mesmo Restoring.
  assert.match(view, /if \(outcome === "local"\) \{\s*setMode\("pickup"\);\s*\}\s*endRestore\(r, outcome, null, true\);/);
  assert.match(view, /const end = resumeEnding\(r, outcome, price\);\s*if \(outcome === "same"\)/);
  assert.match(view, /if \(end\.toShip\) \{\s*setMode\("ship"\);\s*\}/);
  const late = resume.resumeEnding(changed("pickup"), "local", null);
  assert.deepEqual([late.opens, late.toShip, late.text], [1, false, resume.RESUME_CART_PICKUP]);
});

test("envio, juntar e cofre com o carrinho mudado: como antes", () => {
  // No checkout eles chegam como "ship" (resumeMode) e o desfecho é "cart".
  for (const m of ["ship", "join", "vault"]) {
    const e = resume.resumeEnding({ ...changed(m), mode: resume.resumeMode(m, true) }, "cart", null);
    assert.deepEqual([e.back, e.opens, e.reached, e.toShip], [false, 1, 1, false], m);
    assert.equal(e.text, resume.RESUME_CART_CHANGED, m);
  }
  // E mesmo sem passar pelo resumeMode, o "cart" de juntar e cofre segue virando envio.
  for (const m of ["join", "vault"]) {
    const e = resume.resumeEnding(changed(m), "cart", null);
    assert.deepEqual([e.toShip, e.text], [true, resume.RESUME_CART_CHANGED], m);
  }
  // A troca de desfecho é só da retirada: juntar e cofre com "local" ou "gone" ficam como eram.
  for (const m of ["join", "vault"]) {
    const run = changed(m);
    const plain = { ...run, cartChanged: false };
    for (const o of ["local", "gone", "failed"]) {
      assert.deepEqual(resume.resumeEnding(run, o, null), resume.resumeEnding(plain, o, null), `${m} ${o}`);
    }
  }
});
