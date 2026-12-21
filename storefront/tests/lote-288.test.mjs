import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

const ler = (arquivo) => readFileSync(new URL(`../${arquivo}`, import.meta.url), "utf8");

test("G881: o aviso do carrinho tem um × de 44 px que fecha na hora, e o tempo não muda", () => {
  const toast = ler("components/cart/CartToast.tsx");
  const i = toast.indexOf('aria-label="Fechar aviso"');
  assert.ok(i > 0, "botão de fechar");
  const botao = toast.slice(toast.lastIndexOf("<button", i), toast.indexOf("</button>", i));
  assert.match(botao, /type="button"/);
  assert.match(botao, /\bh-11\b/);
  assert.match(botao, /\bw-11\b/);
  assert.match(botao, /setVisible\(false\)/);
  assert.match(botao, />\s*×\s*$/);
  // Fica na linha do VER, depois dele.
  assert.ok(i > toast.indexOf("VER\n"));
  assert.ok(i < toast.indexOf("{bar && ("));
  // O tempo do aviso fica igual: 7 s com a oferta, 2,6 s sem.
  assert.match(toast, /offer \? 7000 : 2600/);
  // Fechar não manda evento.
  assert.doesNotMatch(botao, /track[A-Z]/);
});
