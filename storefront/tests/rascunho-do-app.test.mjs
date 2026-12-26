import "./hooks.mjs";
import test from "node:test";
import assert from "node:assert/strict";
import vm from "node:vm";
import { readFileSync } from "node:fs";

// Lote 159 (G512): no passo 3, dentro do Instagram, ABRIR NO NAVEGADOR leva os dados
// por um código de uso único depois do "#". Lá fora, o checkout troca o código e abre
// no Pagamento. Mede o toque, a chegada e a compra paga, por app, sem nada pessoal.

process.env.NEXT_PUBLIC_GA_ID = "G-TESTE";
process.env.NEXT_PUBLIC_META_PIXEL_ID = "123";
process.env.NODE_ENV = "production";

const CODE = "AbCdEfGhIjKlMnOpQrStUvWxYz0123456789_-abcde";
assert.equal(CODE.length, 43);

const draftLib = await import("../lib/checkout-draft.ts");
const inapp = await import("../lib/inapp.ts");
const read = (p) => readFileSync(new URL(`../${p}`, import.meta.url), "utf8");

function storage() {
  const m = new Map();
  return {
    getItem: (k) => (m.has(k) ? m.get(k) : null),
    setItem: (k, v) => void m.set(k, String(v)),
    removeItem: (k) => void m.delete(k),
  };
}

// Um navegador mínimo: o replaceState muda a barra, como no de verdade.
function browser(url) {
  const calls = [];
  const w = {
    location: new URL(url),
    history: {
      state: null,
      replaceState(state, _title, next) {
        calls.push(next);
        w.location = new URL(next, w.location.href);
      },
    },
  };
  return { w, calls };
}

const runBoot = (w) => vm.runInNewContext(draftLib.draftBootScript(), { window: w, URLSearchParams });

test("o script do começo tira o código da barra e guarda só na memória", () => {
  const { w, calls } = browser(`https://www.collectatcg.com.br/checkout?origem=link&de=instagram#r=${CODE}`);
  runBoot(w);
  assert.equal(calls.length, 1);
  assert.equal(w.location.href, "https://www.collectatcg.com.br/checkout?origem=link&de=instagram");
  assert.equal(w.__collectaRascunho, CODE);
  // O que o GA e o Pixel leem depois (page_location) não tem o código.
  assert.ok(!w.location.href.includes(CODE));
  assert.ok(!w.location.hash.includes("r="));
});

test("o script só mexe no /checkout e só no r; código estranho sai da barra e não é guardado", () => {
  const other = browser(`https://www.collectatcg.com.br/carrinho#r=${CODE}`);
  runBoot(other.w);
  assert.equal(other.calls.length, 0);
  assert.equal(other.w.__collectaRascunho, undefined);

  const kept = browser(`https://www.collectatcg.com.br/checkout#x=1&r=${CODE}`);
  runBoot(kept.w);
  assert.equal(kept.w.location.href, "https://www.collectatcg.com.br/checkout#x=1");
  assert.equal(kept.w.__collectaRascunho, CODE);

  const bad = browser("https://www.collectatcg.com.br/checkout?de=instagram#r=curto");
  runBoot(bad.w);
  assert.equal(bad.w.location.href, "https://www.collectatcg.com.br/checkout?de=instagram");
  assert.equal(bad.w.__collectaRascunho, undefined);

  const none = browser("https://www.collectatcg.com.br/checkout?de=instagram");
  runBoot(none.w);
  assert.equal(none.calls.length, 0);
});

test("o código sai uma vez só; sem o script, sai do # na hora da leitura", () => {
  const { w } = browser(`https://www.collectatcg.com.br/checkout#r=${CODE}`);
  runBoot(w);
  assert.equal(draftLib.takeDraftCode(w), CODE);
  assert.equal(draftLib.takeDraftCode(w), null);

  const late = browser(`https://www.collectatcg.com.br/checkout?de=facebook#r=${CODE}`);
  assert.equal(draftLib.takeDraftCode(late.w), CODE);
  assert.equal(late.w.location.href, "https://www.collectatcg.com.br/checkout?de=facebook");
});

test("no layout, o script do código roda antes do GA e do Pixel", () => {
  const layout = read("app/layout.tsx");
  const boot = layout.indexOf("draftBootScript()");
  assert.ok(boot > 0);
  assert.ok(boot > layout.indexOf("measureBootScript("));
  assert.ok(boot < layout.indexOf("<MetaPixel />"));
  assert.ok(boot < layout.indexOf("<GoogleAnalytics"));
  // Nenhum loading.tsx no caminho: o redirecionamento do /checkout é 307 de verdade, e o
  // navegador leva o "#" junto. (Um meta refresh ou um redirecionamento no cliente perderia o código.)
  assert.throws(() => read("app/loading.tsx"));
  assert.throws(() => read("app/checkout/loading.tsx"));
});

test("o link leva o código só depois do #, nunca na consulta", () => {
  const lines = [{ sku: "sealed|pokemon|x|||", qty: 2 }];
  const link = draftLib.draftLink("https://www.collectatcg.com.br", lines, "instagram", CODE);
  const u = new URL(link);
  assert.equal(u.pathname, "/checkout");
  assert.equal(u.searchParams.get("de"), "instagram");
  assert.deepEqual(inapp.decodeCart(u.searchParams.get("l")), lines);
  assert.equal(u.hash, `#r=${CODE}`);
  assert.ok(!u.search.includes(CODE));
  // Sem código (a gravação falhou): só o carrinho.
  assert.ok(!draftLib.draftLink("https://x.br", lines, "facebook").includes("#"));
  assert.ok(!draftLib.draftLink("https://x.br", lines, "facebook", "curto").includes("#"));
});

test("Android: o # do código vai antes do #Intent; iPhone: o link inteiro", () => {
  const url = draftLib.draftLink("https://www.collectatcg.com.br", [{ sku: "a", qty: 1 }], "instagram", CODE);
  const android = inapp.externalURL(url, "Mozilla/5.0 (Linux; Android 14) Instagram 300.0");
  const intentAt = android.lastIndexOf("#Intent;");
  const data = android.slice(0, intentAt);
  assert.ok(data.endsWith(`#r=${CODE}`));
  assert.ok(data.startsWith("intent://www.collectatcg.com.br/checkout?l="));
  assert.equal(inapp.externalURL(url, "Mozilla/5.0 (iPhone) Instagram"), `x-safari-${url}`);
});

test("app de saída: instagram, facebook ou outro; nada sem o parâmetro", () => {
  assert.equal(draftLib.exitApp("instagram"), "instagram");
  assert.equal(draftLib.exitApp("facebook"), "facebook");
  assert.equal(draftLib.exitApp("tiktok"), "outro");
  assert.equal(draftLib.exitApp(["instagram"]), null);
  assert.equal(draftLib.exitApp(""), null);
  assert.equal(draftLib.exitApp(undefined), null);
  const lines = [{ sku: "a", qty: 1 }];
  assert.match(inapp.cartLink("https://x.br", lines, "instagram"), /\/carrinho\/levar\?l=[A-Za-z0-9_-]+&de=instagram$/);
  assert.match(inapp.checkoutCartPath(lines, "facebook"), /^\/checkout\?l=[A-Za-z0-9_-]+&de=facebook$/);
  assert.match(inapp.cartLink("https://x.br", lines), /\?l=[A-Za-z0-9_-]+$/);
});

test("o rascunho só leva os campos combinados: nada de preço, cupom ou Mercado Pago", () => {
  const raw = {
    v: 1,
    lines: [{ sku: "a", qty: 2, unitCents: 999 }, { sku: "", qty: 1 }, { sku: "b", qty: 500 }],
    buyer: { name: "Ana", email: "a@b.c", phone: "(11) 9", cpf: "123", card: "4111" },
    mode: "ship",
    address: { cep: "01001000", street: "Rua", number: "1", complement: "", district: "Sé", city: "SP", state: "SP", recipient: "", lat: 1 },
    serviceID: 3,
    joinOrder: "",
    priceBRL: 10,
    couponIds: ["x"],
    promoCode: "OFF",
    deviceId: "mp",
    token: "tok",
  };
  const d = draftLib.cleanDraft(raw);
  assert.deepEqual(Object.keys(d).sort(), ["address", "buyer", "joinOrder", "lines", "mode", "serviceID", "v"]);
  assert.deepEqual(Object.keys(d.buyer).sort(), ["cpf", "email", "name", "phone"]);
  assert.deepEqual(
    Object.keys(d.address).sort(),
    ["cep", "city", "complement", "district", "number", "recipient", "state", "street"],
  );
  assert.deepEqual(d.lines, [{ sku: "a", qty: 2 }, { sku: "b", qty: 99 }]);
  const text = JSON.stringify(d);
  for (const word of ["price", "Cents", "coupon", "promo", "device", "token", "4111"]) {
    assert.ok(!text.includes(word), word);
  }
  assert.ok(new TextEncoder().encode(text).length < draftLib.DRAFT_MAX_BYTES);
  assert.equal(draftLib.cleanDraft({ ...raw, v: 2 }), null);
  assert.equal(draftLib.cleanDraft({ ...raw, lines: [] }), null);
  assert.equal(draftLib.cleanDraft({ ...raw, mode: "voar" }).mode, "ship");
  assert.equal(draftLib.cleanDraft({ ...raw, joinOrder: "12a" }).joinOrder, "");
});

test("o checkout manda ao servidor só o rascunho, sem preço, e marca o Cartão lá fora", () => {
  const view = read("components/checkout/CheckoutView.tsx");
  const build = view.slice(view.indexOf("const currentDraft = ()"), view.indexOf("const submit = async"));
  assert.match(build, /v: 1,/);
  assert.doesNotMatch(build, /priceBRL|coupon|promo|deviceID|payment/);
  // Só com os dados já preenchidos vai o rascunho; antes, só o carrinho.
  assert.match(view, /if \(reached < STEP_PAYMENT\) \{\s*trackInAppExitClick\(inApp, "passo1", "carrinho"\);/);
  assert.match(view, /trackInAppExitClick\(inApp, "passo3", code \? "codigo" : "carrinho"\);/);
  assert.match(view, /go\(code \? draftLink\(origin, cartRefs, inApp, code, ad\) : cartLink\(origin, cartRefs, inApp, ad\)\);/);
  // Lá fora: o código sai antes de qualquer evento; dentro do app não conta como chegada.
  const arrive = view.slice(view.indexOf("const arrived = useRef(false);"), view.indexOf("const pickupOption ="));
  assert.ok(arrive.indexOf("takeDraftCode()") < arrive.indexOf("trackInAppExitArrive"));
  assert.ok(arrive.indexOf("inAppBrowser(navigator.userAgent)") < arrive.indexOf("markExitArrival"));
  assert.match(arrive, /if \(!exitFrom \|\| arrived\.current\) \{/);
  assert.match(arrive, /trackInAppExitArrive\(exitFrom, "passo1", "carrinho"\)/);
  assert.match(arrive, /trackInAppExitArrive\(exitFrom, "passo1", "codigo"\)/);
  assert.match(arrive, /trackInAppExitArrive\(exitFrom, "rascunho", "codigo"\)/);
  // Lote 293 (G885): o rascunho entra na fila e só é aplicado com o carrinho pronto.
  assert.match(
    arrive,
    /setPendingRestore\(\{\s*source: "app",[\s\S]*?step: draft\.mode === "vault" \? STEP_DELIVERY : STEP_PAYMENT,\s*reached: STEP_PAYMENT,\s*payment: "card",/,
  );
  // O frete é cotado de novo: o preço do rascunho não existe.
  assert.doesNotMatch(arrive, /priceBRL/);
  // Frete do rascunho sumiu: volta à Entrega sem dizer que faltam os dados (eles vieram).
  assert.match(read("lib/checkout-resume.ts"), /const opens: ResumeStep = back \? r\.step : STEP_DELIVERY;/);
  assert.match(view, /setStep\(end\.opens\);/);
  assert.match(view, /setDraftNote\(null\);\s*setLinkNote\(null\);\s*setNotice\(/);
  assert.match(view, /rememberOrderExit\(data\.id\);/);
});

test("o app segue pelo /checkout e pelo /carrinho/levar até o checkout", () => {
  const page = read("app/checkout/page.tsx");
  assert.match(page, /redirect\(`\/carrinho\/levar\?l=\$\{sp\.l\}\$\{de\}\$\{exitAttribution\(sp\)\}`\)/);
  assert.match(page, /exitFrom=\{fromLink \? \(from \?\? undefined\) : undefined\}/);
  const route = read("app/carrinho/levar/route.ts");
  assert.match(route, /`\/checkout\?origem=link&\$\{EXIT_PARAM\}=\$\{from\}\$\{ad\}`/);
});

// Eventos: o GA de mentira anota no dataLayer; o Pixel, no fbq.
async function analyticsPage() {
  const fb = [];
  const w = {
    location: new URL("https://www.collectatcg.com.br/checkout?origem=link&de=instagram"),
    dataLayer: [],
    gtag: () => {},
    fbq: (...a) => fb.push(a),
    __collectaMedir: true,
  };
  globalThis.window = w;
  const analytics = await import(`../lib/analytics.ts?p=${Math.random()}`);
  const ga = () => w.dataLayer.filter((e) => e[0] === "event").map((e) => [e[1], e[2]]);
  return { w, analytics, ga, fb };
}

test("os três eventos da saída: só o app e o passo, nada pessoal", async () => {
  const { analytics, ga, fb } = await analyticsPage();
  analytics.trackInAppExitClick("instagram", "passo3", "codigo");
  analytics.trackInAppExitArrive("instagram", "rascunho", "codigo");
  const events = ga();
  assert.deepEqual(events, [
    ["inapp_exit_click", { inapp_browser: "instagram", step: "passo3", link: "codigo" }],
    ["inapp_exit_arrive", { inapp_browser: "instagram", result: "rascunho", link: "codigo" }],
  ]);
  // Não vão ao Pixel.
  assert.equal(fb.length, 0);
});

test("a compra paga que veio do app leva inapp_origin só no GA", async () => {
  const { analytics, ga, fb } = await analyticsPage();
  const line = { name: "Booster", kind: "sealed", meta: "x", qty: 1, unitBRL: 10 };
  analytics.trackPurchase("ped1", [line], 30, 20, { pixel: true, inappOrigin: "instagram" });
  analytics.trackPurchase("ped2", [line], 30, 20, { pixel: true });
  const [first, second] = ga();
  assert.equal(first[0], "purchase");
  assert.equal(first[1].inapp_origin, "instagram");
  assert.equal(second[1].inapp_origin, undefined);
  assert.ok(!("inapp_origin" in second[1]));
  assert.equal(fb.length, 2);
  for (const call of fb) {
    assert.ok(!JSON.stringify(call).includes("inapp_origin"));
  }
});

test("a chegada lá fora liga o pedido ao app; a página do pedido manda e limpa", () => {
  globalThis.sessionStorage = storage();
  globalThis.localStorage = storage();
  draftLib.rememberOrderExit("p0");
  assert.equal(draftLib.orderExitApp("p0"), null);
  draftLib.markExitArrival("facebook");
  draftLib.rememberOrderExit("p1");
  assert.equal(draftLib.orderExitApp("p1"), "facebook");
  draftLib.forgetOrderExit("p1");
  assert.equal(draftLib.orderExitApp("p1"), null);
  const status = read("components/checkout/OrderStatusView.tsx");
  assert.match(status, /const inappOrigin = orderExitApp\(order\.id\);/);
  assert.match(status, /forgetOrderExit\(order\.id\);/);
});

// As rotas do site: o que passa para o servidor (#220).
async function withBackend(fn) {
  process.env.STOREFRONT_API = "http://api.test";
  process.env.STOREFRONT_TOKEN = "lab";
  const sent = [];
  const real = globalThis.fetch;
  globalThis.fetch = async (url, init) => {
    sent.push({ url, headers: new Headers(init.headers), body: init.body });
    return new Response(JSON.stringify({ code: CODE, expiresInSec: 1800 }), {
      status: 201,
      headers: { "Content-Type": "application/json" },
    });
  };
  try {
    await fn(sent);
  } finally {
    globalThis.fetch = real;
  }
}

const post = (url, body, headers = {}) =>
  new Request(url, {
    method: "POST",
    headers: { "Content-Type": "application/json", ...headers },
    body: typeof body === "string" ? body : JSON.stringify(body),
  });

test("rota de gravar: limpa o rascunho, manda o IP de quem compra e recusa o grande", async () => {
  const { POST } = await import("../app/api/checkout-draft/route.ts");
  await withBackend(async (sent) => {
    const draft = { v: 1, lines: [{ sku: "a", qty: 1 }], buyer: {}, address: {}, mode: "ship", serviceID: 1, joinOrder: "", priceBRL: 5 };
    const res = await POST(post("http://site/api/checkout-draft", { draft }, { "x-forwarded-for": "200.1.2.3, 10.0.0.1" }));
    assert.equal(res.status, 201);
    assert.equal(sent.length, 1);
    assert.equal(sent[0].url, "http://api.test/api/checkout-draft");
    assert.equal(sent[0].headers.get("X-Buyer-IP"), "200.1.2.3");
    assert.equal(sent[0].headers.get("X-Storefront-Token"), "lab");
    assert.ok(!sent[0].body.includes("priceBRL"));
    const big = await POST(post("http://site/api/checkout-draft", "x".repeat(17 * 1024)));
    assert.equal(big.status, 413);
    const empty = await POST(post("http://site/api/checkout-draft", { draft: { v: 1, lines: [] } }));
    assert.equal(empty.status, 400);
    assert.equal(sent.length, 1);
  });
});

test("rota de trocar: o código vai no corpo; código estranho dá 404 sem chamar o servidor", async () => {
  const { POST } = await import("../app/api/checkout-draft/redeem/route.ts");
  await withBackend(async (sent) => {
    const bad = await POST(post("http://site/api/checkout-draft/redeem", { code: "curto" }));
    assert.equal(bad.status, 404);
    assert.equal(sent.length, 0);
    await POST(post("http://site/api/checkout-draft/redeem", { code: CODE }, { "x-forwarded-for": "200.1.2.3" }));
    assert.equal(sent.length, 1);
    assert.equal(sent[0].url, "http://api.test/api/checkout-draft/redeem");
    assert.equal(JSON.parse(sent[0].body).code, CODE);
    assert.equal(sent[0].headers.get("X-Buyer-IP"), "200.1.2.3");
  });
});
