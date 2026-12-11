import "./hooks.mjs";
import test from "node:test";
import assert from "node:assert/strict";
import { existsSync, readFileSync, statSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

process.env.NEXT_PUBLIC_GA_ID = "G-TESTE";
process.env.NODE_ENV = "production";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const { TRUST_VIDEOS, TRUST_FACTS } = await import("../lib/trust.ts");
const { STORE } = await import("../lib/store.ts");

test("bloco de confiança: vídeos são Reels do Instagram com miniatura leve no site", () => {
  assert.ok(TRUST_VIDEOS.length >= 3);
  for (const v of TRUST_VIDEOS) {
    assert.match(v.href, /^https:\/\/www\.instagram\.com\/reel\/[\w-]+\/$/);
    assert.ok(v.href.includes(v.id));
    const file = path.join(root, "public", v.thumb);
    assert.ok(existsSync(file), `falta a miniatura ${v.thumb}`);
    assert.ok(statSync(file).size < 40_000, `${v.thumb} pesa demais para o carrinho no celular`);
  }
});

test("nenhum desenho da loja aparece como foto no carrinho, no checkout ou nos dados do Google", async () => {
  for (const file of ["components/cart/TrustBlock.tsx", "lib/trust.ts"]) {
    const code = readFileSync(path.join(root, file), "utf8");
    assert.doesNotMatch(code, /loja-fachada|STORE_PHOTOS|Nossa loja em|Ver fotos/, file);
  }
  const { storeJsonLd } = await import("../lib/seo.ts");
  const loja = storeJsonLd();
  assert.doesNotMatch(JSON.stringify(loja), /\/loja\/\w+\.jpg/);
  assert.ok(existsSync(path.join(root, "public", new URL(loja.logo).pathname)));
  for (const campo of ["name", "url", "telephone", "address", "openingHoursSpecification"]) {
    assert.ok(loja[campo], campo);
  }
});

test("bloco de confiança: provas vêm dos dados da loja, sem número inventado", () => {
  assert.ok(TRUST_FACTS.company.includes(STORE.cnpj));
  assert.ok(TRUST_FACTS.company.includes(STORE.legalName));
  assert.ok(TRUST_FACTS.store.includes(STORE.street));
  assert.ok(TRUST_FACTS.store.includes("seg a sex, 13h às 20h; sáb, 13h às 22h; dom, 10h às 22h"));
  // nada de frete grátis, nota, contagem de vendas ou prazo prometido no bloco
  const all = Object.values(TRUST_FACTS).join(" ");
  assert.doesNotMatch(all, /frete grátis|estrelas|avalia|\d+\s*(mil\s*)?(vendas|pedidos|clientes)/i);
});

test("bloco de confiança: carrinho põe o bloco depois do botão de pagar", () => {
  const cart = readFileSync(path.join(root, "components/cart/CartView.tsx"), "utf8");
  const pay = cart.indexOf("FINALIZAR COMPRA");
  const block = cart.indexOf('<TrustBlock origin="carrinho"');
  assert.ok(pay > 0 && block > pay, "no celular o bloco não pode empurrar o botão de pagar");
});

test("medição: trust_view e trust_click vão ao GA com origem e alvo", async () => {
  const w = { location: new URL("https://www.collectatcg.com.br/carrinho"), localStorage: undefined };
  globalThis.window = w;
  globalThis.sessionStorage = undefined;
  const ga = await import("../lib/ga.ts");
  const analytics = await import("../lib/analytics.ts");
  w.dataLayer = [["js"], ["config", "G-TESTE"]];
  w.gtag = () => {};
  ga.gaFlush();
  analytics.trackTrustView("carrinho");
  analytics.trackTrustClick("carrinho", "reel_DgXsnSrz862");
  const events = w.dataLayer.filter((e) => e[0] === "event");
  assert.deepEqual(
    events.map((e) => [e[1], e[2].origin, e[2].trust_target]),
    [
      ["trust_view", "carrinho", undefined],
      ["trust_click", "carrinho", "reel_DgXsnSrz862"],
    ],
  );
});
