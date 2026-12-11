import "./hooks.mjs";
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

const { buttonWait, watchButton } = await import("../lib/card-button.ts");

test("faixas do tempo até ver o ADICIONAR", () => {
  assert.equal(buttonWait(0, 90000), "sem_rolar");
  assert.equal(buttonWait(600, 0), "ate_5s");
  assert.equal(buttonWait(600, 5000), "ate_5s");
  assert.equal(buttonWait(600, 5001), "5_a_15s");
  assert.equal(buttonWait(600, 15000), "5_a_15s");
  assert.equal(buttonWait(600, 15001), "mais_de_15s");
});

function navegador(landing) {
  const tela = { vivo: true };
  globalThis.document = { hidden: false, addEventListener() {}, removeEventListener() {} };
  globalThis.window = { scrollY: 600, location: { pathname: "/carta/x" } };
  performance.getEntriesByType = () => [{ name: `https://www.collectatcg.com.br${landing}` }];
  globalThis.IntersectionObserver = class {
    constructor(cb) {
      tela.mostra = (ratio) => tela.vivo && cb([{ intersectionRatio: ratio }]);
    }
    observe() {}
    disconnect() {
      tela.vivo = false;
    }
  };
  return tela;
}

test("avisa uma vez por carta, e só com o botão inteiro na tela", () => {
  const vistos = [];
  const tela = navegador("/");
  watchButton({}, (w) => vistos.push(w));
  tela.mostra(0);
  tela.mostra(0.6);
  assert.deepEqual(vistos, []);
  tela.mostra(1);
  tela.mostra(1);
  assert.deepEqual(vistos, ["ate_5s"]);
});

test("carta esgotada, navegador antigo ou erro na medida não quebram a página", () => {
  watchButton(null, () => assert.fail())();
  const tela = navegador("/");
  watchButton({}, () => {
    throw new Error("GA fora do ar");
  });
  assert.doesNotThrow(() => tela.mostra(1));
  performance.getEntriesByType = () => {
    throw new Error("sem navegação");
  };
  delete globalThis.IntersectionObserver;
  assert.doesNotThrow(() => watchButton({}, () => {})());
});

test("o evento não vai para o Meta nem leva produto", () => {
  const fonte = readFileSync(new URL("../lib/analytics.ts", import.meta.url), "utf8");
  assert.doesNotMatch(fonte.match(/const PIXEL_EVENTS[\s\S]*?\};/)[0], /card_button_view/);
  assert.match(fonte, /send\("card_button_view", \{ content_type: wait \}\)/);
});
