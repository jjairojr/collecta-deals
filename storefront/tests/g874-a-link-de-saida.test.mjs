import "./hooks.mjs";
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import vm from "node:vm";

// G874 (a): quem saía do Instagram pelo "Abra no navegador" chegava lá fora sem o
// anúncio, e o GA4 contava a visita como direta. O link de saída leva só os utm_* e o
// fbclid da visita, nada do cliente.

const { cartLink, checkoutCartPath, encodeCart, exitAttribution, exitAttributionFromCookie } = await import(
  "../lib/inapp.ts"
);
const { draftLink } = await import("../lib/checkout-draft.ts");
const { originBootScript, ORIGIN_COOKIE } = await import("../lib/visit-origin.ts");
const read = (p) => readFileSync(new URL(`../${p}`, import.meta.url), "utf8");
const view = read("components/checkout/CheckoutView.tsx");

const lines = [{ sku: "pkm-30th-jp", qty: 2 }];
const AD = "https://collectatcg.com.br/selado/x?utm_source=facebook&utm_medium=paid_social&utm_campaign=lote-a&utm_content=video%201&utm_term=t&fbclid=IwAR0abc";

/** O cookie que o script do começo da visita grava, como o navegador mandaria. */
function cookieFrom(url, referrer = "https://l.instagram.com/") {
  let jar = "";
  const document = {
    referrer,
    get cookie() {
      return jar;
    },
    set cookie(v) {
      jar = v.split(";")[0];
    },
  };
  const window = { location: new URL(url), document };
  vm.runInNewContext(originBootScript(["collectatcg.com.br"]), {
    window,
    URL,
    URLSearchParams,
    Date: { now: () => 1765650000000 },
    String,
    Math,
  });
  return `_ga=GA1.1.123.456; ${jar}; outro=1`;
}

test("do cookie da visita, o link leva só utm_* e fbclid", () => {
  const ad = exitAttributionFromCookie(cookieFrom(AD));
  const q = new URLSearchParams(ad.slice(1));
  assert.ok(ad.startsWith("&"));
  assert.deepEqual([...q.keys()], ["utm_source", "utm_medium", "utm_campaign", "utm_content", "utm_term", "fbclid"]);
  assert.equal(q.get("utm_content"), "video 1");
  assert.equal(q.get("fbclid"), "IwAR0abc");
  // O site de onde veio, a hora e o cookie do GA ficam de fora.
  assert.doesNotMatch(ad, /ref=|at=|instagram|_ga|outro/);
});

test("gclid, ref, at e qualquer outro parâmetro ficam de fora", () => {
  const ad = exitAttribution(
    new URLSearchParams("utm_source=ig&gclid=G1&ref=l.instagram.com&at=1765650000&email=x&nome=Ana&tel=62999&cep=74000000&l=abc&de=instagram"),
  );
  assert.equal(ad, "&utm_source=ig");
});

test("valor com @ não passa, mesmo num utm", () => {
  assert.equal(exitAttribution(new URLSearchParams("utm_source=ana@x.com&utm_campaign=lote-a")), "&utm_campaign=lote-a");
  assert.equal(exitAttribution({ fbclid: "a@b", utm_term: " " }), "");
});

test("corta no tamanho da origem da visita e codifica o valor", () => {
  const ad = exitAttribution({ utm_campaign: "c".repeat(150), fbclid: "f".repeat(250), utm_content: "a b&c=d#e" });
  const q = new URLSearchParams(ad.slice(1));
  assert.equal(q.get("utm_campaign").length, 100);
  assert.equal(q.get("fbclid").length, 200);
  assert.equal(q.get("utm_content"), "a b&c=d#e");
  assert.doesNotMatch(ad, /#/);
});

test("sem cookie, sem anúncio ou com cookie quebrado: o link fica como antes", () => {
  assert.equal(exitAttributionFromCookie(""), "");
  assert.equal(exitAttributionFromCookie(`${ORIGIN_COOKIE}=%E0%A4%A`), "");
  assert.equal(exitAttributionFromCookie(cookieFrom("https://collectatcg.com.br/", "https://www.google.com/")), "");
  assert.equal(cartLink("https://x.br", lines, "instagram"), `https://x.br/carrinho/levar?l=${encodeCart(lines)}&de=instagram`);
  assert.equal(cartLink("https://x.br", lines, "instagram", ""), cartLink("https://x.br", lines, "instagram"));
});

test("os três links de saída levam o anúncio depois do app", () => {
  const ad = "&utm_source=facebook&fbclid=IwAR0abc";
  assert.equal(
    cartLink("https://x.br", lines, "instagram", ad),
    `https://x.br/carrinho/levar?l=${encodeCart(lines)}&de=instagram&utm_source=facebook&fbclid=IwAR0abc`,
  );
  assert.equal(checkoutCartPath(lines, "facebook", ad), `/checkout?l=${encodeCart(lines)}&de=facebook${ad}`);
  assert.equal(checkoutCartPath([], "facebook", ad), "/checkout");
  // O código do rascunho continua depois do "#", fora do que o GA lê.
  const code = "AbCdEfGhIjKlMnOpQrStUvWxYz0123456789_-abcde";
  assert.equal(draftLink("https://x.br", lines, "instagram", code, ad), `https://x.br/checkout?l=${encodeCart(lines)}&de=instagram${ad}#r=${code}`);
});

test("o checkout lê o anúncio do cookie em cada saída do app", () => {
  assert.match(view, /const ad = exitAttributionFromCookie\(document\.cookie\);/);
  assert.match(view, /go\(cartLink\(origin, cartRefs, inApp, ad\)\);/);
  assert.match(view, /draftLink\(origin, cartRefs, inApp, code, ad\)/);
  assert.match(view, /cartLink\(window\.location\.origin, cartRefs, inApp, exitAttributionFromCookie\(document\.cookie\)\)/);
  assert.match(view, /checkoutCartPath\(cartRefs, inApp, exitAttributionFromCookie\(document\.cookie\)\)/);
  // Nada do formulário entra no link: só o cookie da origem.
  const exits = view.slice(view.indexOf("const openOutside = () =>"), view.indexOf("const copyCartLink"));
  assert.doesNotMatch(exits, /form\.|email|phone|cpf|cep/i);
});

test("lá fora, o anúncio segue pelo /checkout?l= e pelo /carrinho/levar até a barra do checkout", () => {
  const page = read("app/checkout/page.tsx");
  assert.match(page, /\$\{de\}\$\{exitAttribution\(sp\)\}/);
  const route = read("app/carrinho/levar/route.ts");
  assert.match(route, /const ad = exitAttribution\(params\);/);
  assert.match(route, /`\/checkout\?origem=link&\$\{EXIT_PARAM\}=\$\{from\}\$\{ad\}`/);
  assert.match(route, /`\/checkout\?origem=link\$\{ad\}`/);
  // Depois de ler o carrinho, a barra perde o origem=link, mas guarda o anúncio para o GA.
  assert.match(view, /const ad = exitAttribution\(new URLSearchParams\(window\.location\.search\)\);/);
  assert.match(view, /ad \? `\/checkout\?\$\{ad\.slice\(1\)\}` : "\/checkout"/);
});
