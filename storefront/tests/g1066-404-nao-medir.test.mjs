import "./hooks.mjs";
import test from "node:test";
import assert from "node:assert/strict";
import vm from "node:vm";
import { readFileSync } from "node:fs";

// G1066: nas 404 feitas na hora (carta, selado, coleção), o script do layout não roda. O
// measureFallback decide no navegador, igual ao script. Dados e endereços inventados.
process.env.NEXT_PUBLIC_GA_ID = "G-TESTE";
const measure = await import("../lib/measure.ts");
const pixel = await import("../lib/meta-pixel.ts");
const HOSTS = measure.measuredHosts("https://www.collectatcg.com.br");
const GA = "ga-disable-G-TESTE";

function storage() {
  const m = new Map();
  return {
    getItem: (k) => (m.has(k) ? m.get(k) : null),
    setItem: (k, v) => void m.set(k, String(v)),
    removeItem: (k) => void m.delete(k),
  };
}
const janela = (url, local = storage()) => ({ location: new URL(url), localStorage: local, document: { cookie: "" } });
const estado = (w) => ({ medir: w.__collectaMedir, ga: w[GA], salvo: w.localStorage.getItem(measure.OPT_OUT_KEY), cookie: w.document.cookie });

// O script do layout, rodado como o navegador roda.
function scriptDoLayout(w) {
  vm.runInNewContext(measure.measureBootScript(HOSTS, "G-TESTE"), { window: w, URLSearchParams });
}

// O Pixel de verdade, com um fbq que só anota.
function pixelCarrega(w) {
  const doc = { createElement: () => ({}), getElementsByTagName: () => [{ parentNode: { insertBefore() {} } }] };
  const carregou = [];
  vm.runInNewContext(pixel.pixelBootScript("123"), { window: w, document: doc, fbq: (...a) => carregou.push(a) });
  return carregou.length > 0 || typeof w.fbq === "function";
}

const CASOS = [
  ["?nao-medir=1 no ar", "https://www.collectatcg.com.br/carta/x?nao-medir=1"],
  ["sem nada no ar", "https://www.collectatcg.com.br/carta/x"],
  ["?nao-medir=0 no ar", "https://www.collectatcg.com.br/selado/x?nao-medir=0"],
  ["sem www", "https://collectatcg.com.br/selado/pokemon/x"],
  ["prévia", "https://collecta-deals-teste.vercel.app/carta/x?nao-medir=1"],
];

test("G1066.1: com ?nao-medir=1, a 404 sem o script do layout não mede", () => {
  const w = janela("https://www.collectatcg.com.br/carta/x-teste?nao-medir=1");
  assert.equal(measure.measureFallback(w, HOSTS, "G-TESTE"), true);
  assert.equal(w.__collectaMedir, false);
  assert.equal(w[GA], true);
  assert.equal(w.localStorage.getItem(measure.OPT_OUT_KEY), "1");
  assert.match(w.document.cookie, /^collecta_nao_medir=1;/);
  assert.equal(pixelCarrega(w), false);
  // A próxima 404 do mesmo navegador, já sem o parâmetro, também não mede.
  const w2 = janela("https://www.collectatcg.com.br/selado/pokemon/x-teste", w.localStorage);
  measure.measureFallback(w2, HOSTS, "G-TESTE");
  assert.equal(w2.__collectaMedir, false);
  assert.equal(w2[GA], true);
  assert.equal(pixelCarrega(w2), false);
  // Sem argumentos, como o componente chama: endereço do site e GA do build.
  const w3 = janela("https://www.collectatcg.com.br/carta/x-teste?nao-medir=1");
  globalThis.window = w3;
  try {
    assert.equal(measure.measureFallback(), true);
  } finally {
    delete globalThis.window;
  }
  assert.equal(w3.__collectaMedir, false);
  assert.equal(w3[GA], true);
});

test("G1066.2: decide igual ao script do layout, caso a caso", () => {
  for (const [nome, url] of CASOS) {
    for (const antes of [null, "1"]) {
      const a = janela(url);
      const b = janela(url);
      if (antes) {
        a.localStorage.setItem(measure.OPT_OUT_KEY, antes);
        b.localStorage.setItem(measure.OPT_OUT_KEY, antes);
      }
      scriptDoLayout(a);
      measure.measureFallback(b, HOSTS, "G-TESTE");
      assert.deepEqual(estado(b), estado(a), `${nome}, salvo=${antes}`);
    }
  }
  // O cliente no ar, sem nada, segue medido.
  const cliente = janela("https://www.collectatcg.com.br/carta/x");
  measure.measureFallback(cliente, HOSTS, "G-TESTE");
  assert.equal(cliente.__collectaMedir, true);
  assert.equal(cliente[GA], undefined);
  assert.equal(pixelCarrega(cliente), true);
  // O mesmo com os valores do componente.
  const padrao = janela("https://www.collectatcg.com.br/carta/x");
  globalThis.window = padrao;
  try {
    measure.measureFallback();
  } finally {
    delete globalThis.window;
  }
  assert.equal(padrao.__collectaMedir, true);
  assert.equal(padrao[GA], undefined);
});

test("G1066.3: onde o script do layout já decidiu, não faz nada", () => {
  for (const [nome, url] of CASOS) {
    const w = janela(url);
    scriptDoLayout(w);
    const antes = estado(w);
    // Mesmo trocando o endereço, a decisão da página fica a do layout.
    w.location = new URL("https://www.collectatcg.com.br/?nao-medir=0");
    assert.equal(measure.measureFallback(w, HOSTS, "G-TESTE"), false, nome);
    assert.deepEqual(estado(w), antes, nome);
  }
  // No servidor não há janela.
  assert.equal(measure.measureFallback(undefined, HOSTS, "G-TESTE"), false);
});

test("G1066.4: o layout põe o MeasureFallback no body, antes do GA e do Pixel", () => {
  const layout = readFileSync(new URL("../app/layout.tsx", import.meta.url), "utf8");
  const body = layout.slice(layout.indexOf("<body>"));
  const at = (s) => body.indexOf(s);
  assert.ok(at("measureBootScript(measuredHosts(), process.env.NEXT_PUBLIC_GA_ID)") > 0, "o script do layout fica");
  assert.ok(at("<MeasureFallback />") > at("measureBootScript("));
  assert.ok(at("<MeasureFallback />") < at("<MetaPixel />"));
  assert.ok(at("<MeasureFallback />") < at("<GoogleAnalytics"));
  assert.equal(body.split("<MeasureFallback />").length, 2);
  const comp = readFileSync(new URL("../components/chrome/MeasureFallback.tsx", import.meta.url), "utf8");
  assert.match(comp, /^"use client";/);
  // Roda ao desenhar, e não num efeito: o efeito viria depois do GA e do Pixel.
  assert.match(comp, /export default function MeasureFallback\(\) \{\n {2}measureFallback\(\);\n {2}return null;\n\}/);
  assert.doesNotMatch(comp, /useEffect|useLayoutEffect/);
});
