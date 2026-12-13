import "./hooks.mjs";
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import vm from "node:vm";

const { originBootScript, visitOrigin, ORIGIN_COOKIE } = await import("../lib/visit-origin.ts");

const HOSTS = ["collectatcg.com.br", "www.collectatcg.com.br"];

/** Roda o script numa página de mentira e devolve o cookie que ficou. */
function visit(url, { referrer = "", cookie = "", now = 1765650000000 } = {}) {
  const jar = new Map(
    cookie
      .split("; ")
      .filter(Boolean)
      .map((c) => [c.split("=")[0], c.slice(c.indexOf("=") + 1)]),
  );
  const document = {
    referrer,
    get cookie() {
      return [...jar].map(([k, v]) => `${k}=${v}`).join("; ");
    },
    set cookie(v) {
      const [pair, ...attrs] = v.split(";");
      const name = pair.slice(0, pair.indexOf("="));
      assert.ok(attrs.includes("max-age=604800") && attrs.includes("path=/") && attrs.includes("samesite=lax"), v);
      jar.set(name, pair.slice(name.length + 1));
    },
  };
  const window = { location: new URL(url), document };
  const ctx = { window, URL, URLSearchParams, Date: { now: () => now }, String, Math };
  vm.runInNewContext(originBootScript(HOSTS), ctx);
  return document.cookie;
}

test("link de anúncio: grava utm, fbclid e a hora", () => {
  const c = visit(
    "https://collectatcg.com.br/selado/pokemon-30th-booster-jp?utm_source=facebook&utm_medium=paid_social&utm_campaign=lote-a&utm_content=video%201&fbclid=IwAR0abc",
    { referrer: "https://l.instagram.com/" },
  );
  assert.deepEqual(visitOrigin(c), {
    utmSource: "facebook",
    utmMedium: "paid_social",
    utmCampaign: "lote-a",
    utmContent: "video 1",
    fbclid: "IwAR0abc",
    referrer: "l.instagram.com",
    landedAt: "2025-12-13T18:20:00.000Z",
  });
});

test("de outro site sem utm: só o domínio, nunca o caminho", () => {
  const c = visit("https://collectatcg.com.br/", { referrer: "https://www.google.com/search?q=booster" });
  assert.deepEqual(visitOrigin(c), { referrer: "www.google.com", landedAt: "2025-12-13T18:20:00.000Z" });
});

test("navegação dentro da loja não troca a origem do anúncio", () => {
  const first = visit("https://collectatcg.com.br/?utm_source=facebook&utm_campaign=cofre");
  const next = visit("https://collectatcg.com.br/checkout", {
    referrer: "https://collectatcg.com.br/carrinho",
    cookie: first,
    now: 1765650600000,
  });
  assert.equal(next, first);
});

test("volta do Mercado Pago não apaga a origem", () => {
  const first = visit("https://collectatcg.com.br/?utm_source=facebook&utm_campaign=lote-a");
  for (const ref of ["https://www.mercadopago.com.br/checkout", "https://mercadolivre.com/x", "https://www.mercadolibre.com.ar/"]) {
    assert.equal(visit("https://collectatcg.com.br/pedido/abc", { referrer: ref, cookie: first }), first, ref);
  }
});

test("novo clique de anúncio troca a origem (último clique)", () => {
  const first = visit("https://collectatcg.com.br/?utm_source=instagram&utm_medium=bio");
  const next = visit("https://collectatcg.com.br/?utm_source=facebook&utm_campaign=cofre", { cookie: first, now: 1765660000000 });
  assert.equal(visitOrigin(next).utmCampaign, "cofre");
  assert.equal(visitOrigin(next).utmMedium, undefined);
});

test("visita direta: grava só a hora, uma vez", () => {
  const first = visit("https://collectatcg.com.br/");
  assert.deepEqual(visitOrigin(first), { landedAt: "2025-12-13T18:20:00.000Z" });
  assert.equal(visit("https://collectatcg.com.br/", { cookie: first, now: 1765660000000 }), first);
});

test("e-mail no link não entra; valor comprido é cortado", () => {
  const long = "x".repeat(150);
  const c = visit(`https://collectatcg.com.br/?utm_source=ana%40example.com&utm_term=${long}&gclid=${"g".repeat(250)}`);
  const o = visitOrigin(c);
  assert.equal(o.utmSource, undefined);
  assert.equal(o.utmTerm.length, 100);
  assert.equal(o.gclid.length, 200);
  assert.ok(!c.includes("example"));
});

test("cookie estragado ou com hora absurda não derruba o pedido", () => {
  assert.equal(visitOrigin(""), null);
  assert.equal(visitOrigin("outro=1"), null);
  assert.equal(visitOrigin(`${ORIGIN_COOKIE}=%E0%A4%A`), null);
  assert.deepEqual(visitOrigin(`${ORIGIN_COOKIE}=${encodeURIComponent("utm_source=ig&at=99999999999999999999")}`), {
    utmSource: "ig",
  });
  assert.deepEqual(visitOrigin(`${ORIGIN_COOKIE}=${encodeURIComponent("at=abc")}`), null);
});

test("o script vem antes do GA e do Pixel, e a rota do pedido manda a origem", () => {
  const layout = readFileSync(new URL("../app/layout.tsx", import.meta.url), "utf8");
  assert.ok(layout.includes("originBootScript(measuredHosts())"));
  const route = readFileSync(new URL("../app/api/pedido/route.ts", import.meta.url), "utf8");
  assert.ok(route.includes("origin: origin(req)"));
  // A origem do corpo enviado pelo navegador não vale: só a do cookie.
  assert.ok(route.includes("delete rest.origin"));
});
