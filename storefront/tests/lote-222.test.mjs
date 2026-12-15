import "./hooks.mjs";
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

// Lote 222: o toque dado antes de a página ficar pronta. Aqui roda o script de verdade, o
// mesmo que vai no começo do <body>, num documento de mentira.
const { tapBootScript, takeTap, tapLives, endTap, leaveTap, waitingTap, hearsTaps } = await import("../lib/first-tap.ts");
const ler = (f) => readFileSync(new URL(`../${f}`, import.meta.url), "utf8");

function botao(compra) {
  const attrs = new Map(compra ? [["data-compra", compra]] : []);
  return {
    getAttribute: (n) => attrs.get(n) ?? null,
    setAttribute: (n, v) => attrs.set(n, v),
    removeAttribute: (n) => attrs.delete(n),
    closest(sel) {
      return sel === "[data-compra]" ? (compra ? this : null) : this;
    },
    sinal: () => attrs.has("data-toque") && attrs.get("aria-busy") === "true",
    limpo: () => !attrs.has("data-toque") && !attrs.has("aria-busy"),
  };
}
const vazio = { closest: () => null };

function abrir() {
  const ouve = {};
  const guarda = (n, f) => (ouve[n] = f);
  globalThis.window = { document: { addEventListener: guarda }, addEventListener: guarda };
  new Function("window", tapBootScript())(globalThis.window);
  return { tocar: (target) => ouve.click({ target }), sair: () => ouve.pagehide(), voltar: () => ouve.popstate() };
}

test("o toque fica guardado com o sinal no botão, e a página o pega uma vez só", () => {
  const p = abrir();
  const comprar = botao("comprar");
  assert.equal(waitingTap(), null);
  for (let i = 0; i < 3; i += 1) {
    p.tocar(comprar);
  }
  assert.ok(comprar.sinal());
  assert.equal(waitingTap(), "comprar");
  const tap = takeTap("comprar", comprar);
  assert.ok(tap && tapLives(tap));
  // O mesmo toque chega também pelo onClick do React, e o dedo pode repetir: nada novo.
  assert.equal(takeTap("comprar", comprar), null);
  p.tocar(comprar);
  assert.equal(takeTap("comprar", comprar), null);
  assert.equal(waitingTap(), null);
  endTap(tap);
  assert.ok(comprar.limpo());
  // Acabou: o próximo toque é outro.
  p.tocar(comprar);
  assert.ok(takeTap("comprar", comprar));
});

test("um de cada vez: o outro botão de compra fica com a vez e com o sinal", () => {
  const p = abrir();
  const [adicionar, comprar] = [botao("adicionar"), botao("comprar")];
  p.tocar(adicionar);
  p.tocar(comprar);
  assert.ok(adicionar.limpo() && comprar.sinal());
  assert.equal(takeTap("adicionar", adicionar), null);
  const tap = takeTap("comprar", comprar);
  // Durante a conferência da carta, o toque no ADICIONAR passa na frente.
  p.tocar(adicionar);
  assert.equal(tap.replaced, true);
  assert.equal(tapLives(tap), false);
  endTap(tap);
  assert.ok(adicionar.sinal(), "o fim do primeiro não apaga o sinal do segundo");
});

test("tocar em outra coisa, sair ou voltar encerra; tocar no vazio não", () => {
  for (const acaba of [(p) => p.tocar(botao()), (p) => p.sair(), (p) => p.voltar()]) {
    const p = abrir();
    const comprar = botao("comprar");
    p.tocar(comprar);
    p.tocar(vazio);
    assert.equal(waitingTap(), "comprar");
    acaba(p);
    assert.equal(waitingTap(), null);
    assert.ok(comprar.limpo());
    // O toque já pego também deixa de valer.
    p.tocar(comprar);
    const tap = takeTap("comprar", comprar);
    acaba(p);
    assert.equal(tapLives(tap), false);
    assert.equal(tap.replaced, false);
  }
});

test("botão refeito pelo React: o sinal vai para o botão de agora", () => {
  const p = abrir();
  const [antigo, novo] = [botao("comprar"), botao("comprar")];
  p.tocar(antigo);
  const tap = takeTap("comprar", novo);
  assert.ok(novo.sinal());
  endTap(tap);
  assert.ok(novo.limpo());
});

test("a página sai da tela: só acaba o toque que ela atendia", () => {
  const p = abrir();
  const comprar = botao("comprar");
  p.tocar(comprar);
  leaveTap();
  assert.equal(waitingTap(), "comprar");
  takeTap("comprar", comprar);
  leaveTap();
  assert.ok(comprar.limpo());
});

test("sem o script, o botão funciona como antes", () => {
  globalThis.window = {};
  assert.equal(hearsTaps(), false);
  const tap = takeTap("comprar", null);
  assert.ok(tap && tapLives(tap));
  endTap(tap);
  leaveTap();
});

test("o script vem antes da loja, e os 4 botões passam por ele", () => {
  const layout = ler("app/layout.tsx");
  assert.ok(layout.indexOf("tapBootScript() }}") < layout.indexOf("<AccountProvider>"));
  assert.ok(layout.indexOf("<body>") < layout.indexOf("tapBootScript() }}"));
  for (const f of ["SealedDetailView", "SingleDetailView"]) {
    const src = ler(`components/product/${f}.tsx`);
    for (const kind of ["adicionar", "comprar"]) {
      assert.equal((src.match(new RegExp(`data-compra="${kind}"\\s+suppressHydrationWarning\\s+onClick=\\{\\(\\) => onTap\\("${kind}"\\)\\}`, "g")) ?? []).length, 1, f);
    }
  }
  // A barra fixa e a lista de cartas ficam de fora.
  assert.doesNotMatch(ler("components/product/BuyBar.tsx") + ler("components/SingleCard.tsx"), /data-compra/);
});

test("o desenho do toque é do data-toque, não do aria-busy", () => {
  const css = ler("../shared/arcade.css");
  assert.match(css, /\.arcade-press\[data-toque\]::after \{[^}]*height: 4px;[^}]*animation: toque-recebido 0\.9s linear 0\.15s infinite both;/);
  assert.doesNotMatch(css, /aria-busy/);
  assert.ok(css.indexOf(".arcade-press:active") < css.indexOf(".arcade-press[data-toque]"));
});
