import "./hooks.mjs";
import test from "node:test";
import assert from "node:assert/strict";
import vm from "node:vm";
import { readFileSync } from "node:fs";

// G1267: LCP, INP e CLS por tipo de página, como evento GA4. Com ?nao-medir=1 nada sai.
// Medidas inventadas.
process.env.NEXT_PUBLIC_GA_ID = "G-TESTE";
process.env.NODE_ENV = "production";

function storage() {
  const m = new Map();
  return {
    getItem: (k) => (m.has(k) ? m.get(k) : null),
    setItem: (k, v) => void m.set(k, String(v)),
    removeItem: (k) => void m.delete(k),
  };
}

const fbq = [];
async function page(url, local = storage()) {
  const w = {
    location: new URL(url),
    localStorage: local,
    document: { cookie: "" },
    dataLayer: [["js"], ["config", "G-TESTE"]],
    gtag: () => {},
    fbq: (...a) => fbq.push(a),
  };
  globalThis.window = w;
  const measure = await import("../lib/measure.ts");
  vm.runInNewContext(measure.measureBootScript(measure.measuredHosts("https://www.collectatcg.com.br"), "G-TESTE"), {
    window: w,
    URLSearchParams,
  });
  const analytics = await import("../lib/analytics.ts");
  const eventos = () => w.dataLayer.filter((e) => e[0] === "event").map((e) => [e[1], e[2]]);
  return { analytics, eventos, w };
}

const LCP = { name: "LCP", value: 1234.56, delta: 1234.56, id: "v4-lcp", rating: "good" };
const INP = { name: "INP", value: 212.2, delta: 212.2, id: "v4-inp", rating: "needs-improvement" };
const CLS = { name: "CLS", value: 0.04321, delta: 0.0321, id: "v4-cls", rating: "good" };

test("G1267.1: tipo de página pelo caminho", async () => {
  const { analytics } = await page("https://www.collectatcg.com.br/");
  const casos = {
    "/": "home",
    "/?utm_source=ig": "home",
    "/carta/pokemon-charizard-ex-199-165-nm": "carta",
    "/selado/pokemon-30th-booster-jp": "selado",
    "/selado/pokemon-30th-booster-jp/": "selado",
    "/selado": "lista_selados",
    "/selado/pokemon": "lista_selados",
    "/selado/onepiece": "lista_selados",
    "/selado/pokemon/scarlet-violet": "lista_selados",
    "/selado/constructor": "selado",
    "/singles": "lista_cartas",
    "/singles/pokemon": "lista_cartas",
    "/singles/pokemon/pagina/2": "lista_cartas",
    "/graduadas/pokemon": "lista_cartas",
    "/singles/pokemon/colecao/celebracao-de-30-anos": "colecao",
    "/singles/pokemon/colecao/mew/pagina/2": "colecao",
    "/acessorio/sleeve-x": "acessorio",
    "/acessorios": "lista_acessorios",
    "/acessorios/sleeves": "lista_acessorios",
    "/buscar": "busca",
    "/buscar?q=charizard": "busca",
    "/carrinho": "carrinho",
    "/checkout": "checkout",
    "/pedido/abc": "pedido",
    "/conta/pedidos": "conta",
    "/guia": "guia",
    "/guia/presente-pokemon": "guia",
    "/pokemon-tcg": "hub",
    "/one-piece-card-game": "hub",
    "/riftbound": "hub",
    "/cartinhas-pokemon": "hub",
    "/loja": "institucional",
    "/termos": "institucional",
    "/frete": "institucional",
    "/avaliar/x": "outra",
    "/qualquer-coisa": "outra",
  };
  for (const [path, tipo] of Object.entries(casos)) {
    assert.equal(analytics.pageType(path), tipo, path);
  }
});

test("G1267.2: LCP, INP e CLS saem com nome, valor e tipo de página", async () => {
  const { analytics, eventos } = await page("https://www.collectatcg.com.br/selado/pokemon-30th-booster-jp");
  fbq.length = 0;
  const path = "/selado/pokemon-30th-booster-jp";
  analytics.trackWebVital(LCP, path);
  analytics.trackWebVital(INP, path);
  analytics.trackWebVital(CLS, path);
  assert.deepEqual(eventos(), [
    ["web_vital_lcp", { value: 1235, metric_value: 1235, metric_rating: "good", metric_id: "v4-lcp", content_type: "selado" }],
    ["web_vital_inp", { value: 212, metric_value: 212, metric_rating: "needs-improvement", metric_id: "v4-inp", content_type: "selado" }],
    // CLS: value é o delta x 1000; metric_value o valor do momento, com 4 casas.
    ["web_vital_cls", { value: 32, metric_value: 0.0432, metric_rating: "good", metric_id: "v4-cls", content_type: "selado" }],
  ]);
  // Não vai ao Pixel da Meta.
  assert.equal(fbq.length, 0);
});

test("G1267.3: FCP, TTFB e FID não saem", async () => {
  const { analytics, eventos } = await page("https://www.collectatcg.com.br/");
  for (const name of ["FCP", "TTFB", "FID"]) {
    analytics.trackWebVital({ name, value: 10, delta: 10, id: name }, "/");
  }
  assert.deepEqual(eventos(), []);
});

test("G1267.4: com ?nao-medir=1 nada sai, nem na página seguinte", async () => {
  const local = storage();
  const a = await page("https://www.collectatcg.com.br/carta/x-teste?nao-medir=1", local);
  for (const m of [LCP, INP, CLS]) a.analytics.trackWebVital(m, "/carta/x-teste");
  assert.deepEqual(a.eventos(), []);
  const b = await page("https://www.collectatcg.com.br/selado/pokemon", local);
  for (const m of [LCP, INP, CLS]) b.analytics.trackWebVital(m, "/selado/pokemon");
  assert.deepEqual(b.eventos(), []);
  // Prévia e localhost também não medem.
  const c = await page("https://collecta-deals-teste.vercel.app/");
  c.analytics.trackWebVital(LCP, "/");
  assert.deepEqual(c.eventos(), []);
});

test("G1267.5: o layout põe a medida depois do GA, sem mudar a ordem do gtag", () => {
  const layout = readFileSync(new URL("../app/layout.tsx", import.meta.url), "utf8");
  const at = (s) => {
    const i = layout.indexOf(s);
    assert.ok(i >= 0, s);
    return i;
  };
  assert.ok(at("<MeasureFallback />") < at("<GoogleAnalytics"));
  assert.ok(at("<MetaPixel />") < at("<GoogleAnalytics"));
  assert.ok(at("<GoogleAnalytics") < at("<GAFlush />"));
  assert.ok(at("<GAFlush />") < at("<WebVitals />"));
  // Só um, dentro do bloco do GA.
  assert.equal(layout.split("<WebVitals />").length, 2);
  assert.equal(layout.split("<GoogleAnalytics").length, 2);

  const comp = readFileSync(new URL("../components/chrome/WebVitals.tsx", import.meta.url), "utf8");
  assert.match(comp, /^"use client";/);
  assert.match(comp, /from "next\/web-vitals"/);
  // A função vem de fora do componente, para não registrar a cada desenho.
  assert.match(comp, /useReportWebVitals\(report\)/);
  assert.match(comp, /^function report\(/m);
});

test("G1267.6: nenhum pacote novo", () => {
  const pkg = JSON.parse(readFileSync(new URL("../package.json", import.meta.url), "utf8"));
  const deps = { ...pkg.dependencies, ...pkg.devDependencies };
  assert.equal(deps["web-vitals"], undefined);
});
