import "./hooks.mjs";
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

// Lote 257 (PR B): avaliações no site. Regra 10: sem avaliação real, nada aparece, nem
// no JSON-LD. O formulário fala só pela rota do site, que leva o token do site e o IP.

process.env.NEXT_PUBLIC_GA_ID = "G-TESTE";
process.env.NODE_ENV = "production";

const read = (p) => readFileSync(new URL(`../${p}`, import.meta.url), "utf8");
const lib = await import("../lib/avaliacoes.ts");
const seo = await import("../lib/seo.ts");

const TOKEN = "0123456789abcdef0123456789abcdef";
const PRODUCT = {
  sku: "x",
  media: 4.666,
  total: 3,
  recentes: [
    { nota: 5, nomeExibido: "Maria S.", em: "2026-12-16T15:00:00Z" },
    { nota: 4, nomeExibido: "Cliente", em: "2026-12-15T02:30:00Z" },
  ],
};

test("textos: média com vírgula, singular e plural, estrelas arredondadas", () => {
  assert.equal(lib.averageText(4.666), "4,7");
  assert.equal(lib.averageText(5), "5,0");
  assert.equal(lib.countText(1), "1 avaliação");
  assert.equal(lib.countText(37), "37 avaliações");
  assert.equal(lib.roundStars(4.4), 4);
  assert.equal(lib.roundStars(4.5), 5);
  assert.equal(lib.starText(5), "5 de 5 · Excelente");
  assert.equal(lib.starLabel(1), "1 de 5, Muito ruim");
  assert.equal(lib.starLabel(4), "4 de 5, Boa");
});

test("data pela hora de Goiânia, no formato 16 dez 2026", () => {
  assert.equal(lib.reviewDate("2026-12-16T15:00:00Z"), "16 dez 2026");
  // 02:30 UTC ainda é o dia anterior em Goiânia.
  assert.equal(lib.reviewDate("2026-12-15T02:30:00Z"), "14 dez 2026");
  assert.equal(lib.reviewDate("não é data"), "");
});

test("pergunta por item: carta e slab x selado e acessório", () => {
  assert.equal(lib.itemQuestion("single"), "A carta chegou como no anúncio?");
  assert.equal(lib.itemQuestion(undefined), "A carta chegou como no anúncio?");
  assert.equal(lib.itemQuestion("sealed"), "O produto chegou como no anúncio?");
  assert.equal(lib.itemQuestion("accessory"), "O produto chegou como no anúncio?");
});

test("nota da loja: com 0 avaliações ou resposta estranha, nada aparece", () => {
  assert.equal(lib.cleanStoreReviews({ media: 0, total: 0, recentes: [] }), null);
  assert.equal(lib.cleanStoreReviews(null), null);
  assert.equal(lib.cleanStoreReviews({ media: 9, total: 2, recentes: [] }), null);
  assert.equal(lib.cleanStoreReviews({ media: 4, total: 2 }), null);
  const recentes = Array.from({ length: 7 }, (_, i) => ({
    nota: 5,
    nomeExibido: `Pessoa ${i}`,
    em: "2026-12-16T15:00:00Z",
    comentario: i === 0 ? "Chegou rápido." : "",
    resposta: i === 0 ? { texto: "Obrigado!", em: "2026-12-17T10:00:00Z" } : undefined,
  }));
  recentes.push({ nota: 9, nomeExibido: "Nota errada", em: "2026-12-16T15:00:00Z" });
  const got = lib.cleanStoreReviews({ media: 4.6, total: 37, recentes });
  assert.equal(got.total, 37);
  assert.equal(got.recentes.length, 5, "no máximo as 5 mais recentes");
  assert.equal(got.recentes[0].comentario, "Chegou rápido.");
  assert.equal(got.recentes[0].resposta.texto, "Obrigado!");
  assert.equal(got.recentes[1].comentario, undefined, "sem comentário: o cartão diz que deu só a nota");
});

test("JSON-LD do produto: sem avaliação real, nenhum campo de nota", () => {
  const single = { kind: "single", slug: "x", sku: "x", game: "pokemon", gameLabel: "Pokémon", name: "Pikachu", number: "001", set: "S", condition: "NM", price: 1000 };
  const sealed = { kind: "sealed", slug: "x", sku: "x", game: "pokemon", gameLabel: "Pokémon", name: "Booster", price: 1000 };
  const accessory = { kind: "accessory", slug: "x", sku: "x", game: "", gameLabel: "", name: "Sleeve", price: 1000 };
  for (const ld of [
    seo.singleProductJsonLd(single, 0),
    seo.singleProductJsonLd(single, 0, null),
    seo.sealedProductJsonLd(sealed, 0, null),
    seo.accessoryProductJsonLd(accessory, 0, lib.cleanProductReviews({ media: 0, total: 0, recentes: [] })),
  ]) {
    assert.equal("aggregateRating" in ld, false);
    assert.equal("review" in ld, false);
  }
});

test("JSON-LD do produto: com avaliação real, aggregateRating e review no Product", () => {
  const reviews = lib.cleanProductReviews(PRODUCT);
  const sealed = { kind: "sealed", slug: "x", sku: "x", game: "pokemon", gameLabel: "Pokémon", name: "Booster", price: 1000 };
  for (const ld of [
    seo.sealedProductJsonLd(sealed, 0, reviews),
    seo.accessoryProductJsonLd({ ...sealed, kind: "accessory" }, 0, reviews),
  ]) {
    assert.equal(ld["@type"], "Product");
    assert.deepEqual(ld.aggregateRating, {
      "@type": "AggregateRating",
      ratingValue: 4.7,
      reviewCount: 3,
      bestRating: 5,
      worstRating: 1,
    });
    assert.equal(ld.review.length, 2);
    assert.deepEqual(ld.review[0], {
      "@type": "Review",
      reviewRating: { "@type": "Rating", ratingValue: 5, bestRating: 5, worstRating: 1 },
      author: { "@type": "Person", name: "Maria S." },
      datePublished: "2026-12-16",
    });
    assert.equal(ld.review[1].datePublished, "2026-12-14");
  }
});

test("a loja nunca leva estrela no JSON-LD (Organization e LocalBusiness)", () => {
  for (const ld of [seo.organizationJsonLd(0), seo.storeJsonLd()]) {
    const text = JSON.stringify(ld);
    assert.equal(text.includes("aggregateRating"), false);
    assert.equal(text.includes('"review"'), false);
  }
});

test("envio: só a nota da loja, o comentário e os itens com nota", () => {
  assert.deepEqual(lib.reviewBody(5, "  Ótimo  ", { 2: 4, 0: 5, 1: 0, 3: 7 }), {
    nota: 5,
    comentario: "Ótimo",
    itens: [
      { linha: 0, nota: 5 },
      { linha: 2, nota: 4 },
    ],
  });
});

test("erros do envio: cada resposta com o texto do desenho", () => {
  assert.equal(lib.sendErrorText(404, "token_invalido"), null);
  assert.equal(lib.sendErrorText(409, "ja_avaliado"), null);
  assert.equal(lib.sendErrorText(403, "pedido_nao_entregue"), null);
  assert.deepEqual(lib.sendErrorText(400, "comentario_com_link"), { place: "comment", text: "Tire o link do comentário para enviar." });
  assert.deepEqual(lib.sendErrorText(400, "comentario_longo"), {
    place: "comment",
    text: "O comentário passou de 1.000 letras. Encurte um pouco.",
  });
  assert.equal(lib.sendErrorText(429, "muitas_tentativas").text, "Muitas tentativas. Espere alguns minutos e toque em ENVIAR de novo.");
  for (const [status, code] of [[0, undefined], [500, "falha_interna"], [502, undefined], [400, "corpo_invalido"]]) {
    assert.equal(
      lib.sendErrorText(status, code).text,
      "Não conseguimos enviar agora. Sua nota não se perdeu: toque em ENVIAR de novo.",
    );
  }
  assert.equal(lib.deadReason(404), "invalid");
  assert.equal(lib.deadReason(409), "done");
  assert.equal(lib.deadReason(403), "not_yet");
  assert.equal(lib.deadReason(500), null);
});

function stubFetch(answer) {
  const calls = [];
  globalThis.fetch = async (url, init = {}) => {
    calls.push({ url: String(url), init });
    return typeof answer === "function" ? answer(String(url)) : Response.json(answer);
  };
  return calls;
}

process.env.STOREFRONT_API = "http://servidor.teste";
process.env.STOREFRONT_TOKEN = "token-do-site";
const route = await import("../app/api/avaliar/[token]/route.ts");
const params = (token) => ({ params: Promise.resolve({ token }) });

test("rota: token fora do formato não chega ao servidor", async () => {
  const calls = stubFetch({});
  for (const bad of ["abc", "../../api/orders", TOKEN.toUpperCase(), `${TOKEN}0`]) {
    const get = await route.GET(new Request("http://site/api/avaliar/x"), params(bad));
    assert.equal(get.status, 404);
    const post = await route.POST(new Request("http://site/api/avaliar/x", { method: "POST", body: "{}" }), params(bad));
    assert.equal(post.status, 404);
  }
  assert.equal(calls.length, 0);
});

test("rota: abrir leva o token do site e o IP de quem avalia", async () => {
  const calls = stubFetch({ pedido: 1287, itens: [], nomeExibido: "Maria S." });
  const req = new Request("http://site/api/avaliar/x", { headers: { "x-forwarded-for": "200.1.2.3, 10.0.0.1" } });
  const res = await route.GET(req, params(TOKEN));
  assert.equal(res.status, 200);
  assert.equal(calls.length, 1);
  assert.equal(calls[0].url, `http://servidor.teste/api/storefront/avaliar/${TOKEN}`);
  const headers = new Headers(calls[0].init.headers);
  assert.equal(headers.get("X-Storefront-Token"), "token-do-site");
  assert.equal(headers.get("X-Buyer-IP"), "200.1.2.3");
  assert.equal(calls[0].init.method ?? "GET", "GET");
});

test("rota: enviar passa só nota, comentário e itens; corpo grande não sai do site", async () => {
  let calls = stubFetch(() => Response.json({ ok: true }, { status: 201 }));
  const body = {
    nota: 5,
    comentario: "Chegou bem.",
    itens: [{ linha: 0, nota: 4, sku: "OUTRO" }, { linha: "1", nota: 5 }],
    nomeExibido: "Outra Pessoa",
    pedidoId: "abc",
  };
  const res = await route.POST(new Request("http://site/api/avaliar/x", { method: "POST", body: JSON.stringify(body) }), params(TOKEN));
  assert.equal(res.status, 201);
  assert.equal(calls.length, 1);
  assert.equal(calls[0].init.method, "POST");
  assert.deepEqual(JSON.parse(calls[0].init.body), { nota: 5, comentario: "Chegou bem.", itens: [{ linha: 0, nota: 4 }] });

  calls = stubFetch({});
  const big = JSON.stringify({ nota: 5, comentario: "é".repeat(4200) });
  const tooBig = await route.POST(new Request("http://site/api/avaliar/x", { method: "POST", body: big }), params(TOKEN));
  assert.equal(tooBig.status, 413);
  const broken = await route.POST(new Request("http://site/api/avaliar/x", { method: "POST", body: "{" }), params(TOKEN));
  assert.equal(broken.status, 400);
  assert.equal(calls.length, 0);
});

test("leituras públicas: sem avaliação na loja, não pergunta produto por produto", async () => {
  const server = await import("../lib/avaliacoes-server.ts");
  let calls = stubFetch({ media: 0, total: 0, recentes: [] });
  assert.equal(await server.loadStoreReviews(), null);
  assert.equal(await server.loadProductReviews("SKU-1"), null);
  assert.ok(calls.every((c) => !c.url.includes("/avaliacoes/produto")));

  calls = stubFetch((url) =>
    url.includes("/produto")
      ? Response.json(PRODUCT)
      : Response.json({ media: 4.6, total: 3, recentes: [{ nota: 5, nomeExibido: "Maria S.", em: "2026-12-16T15:00:00Z" }] }),
  );
  const product = await server.loadProductReviews("Kit 6/Booster");
  assert.equal(product.total, 3);
  assert.ok(calls.some((c) => c.url === "http://servidor.teste/api/storefront/avaliacoes/produto?sku=Kit%206%2FBooster"));

  stubFetch(() => {
    throw new Error("rede");
  });
  assert.equal(await server.loadStoreReviews(), null, "falha não derruba a página");
  assert.equal(await server.loadProductReviews("SKU-1"), null);
});

test("páginas: /avaliar fora do Google; bloco e link só com dado do servidor", () => {
  const page = read("app/avaliar/[token]/page.tsx");
  assert.match(page, /robots: \{ index: false/);
  assert.match(read("app/robots.ts"), /"\/avaliar"/);
  assert.equal(read("app/sitemap.ts").includes("avaliar"), false);

  const order = read("components/checkout/OrderStatusView.tsx");
  const tracking = order.indexOf("{situation.trackingCode && <TrackingBox");
  const box = order.indexOf("<ReviewBox order={order} />");
  const lines = order.indexOf("<OrderLines order={order} sent={situation.sent} />");
  assert.ok(tracking > 0 && tracking < box && box < lines, "o convite fica entre o rastreio e os itens");
  // Lote 257 C (G813): a caixa mora em ReviewBox.tsx.
  assert.match(order, /import ReviewBox from "@\/components\/checkout\/ReviewBox";/);
  const reviewBox = read("components/checkout/ReviewBox.tsx");
  assert.match(reviewBox, /AVALIAR MEU PEDIDO/);
  assert.match(reviewBox, /Obrigado pela avaliação\./);

  const blocks = read("components/avaliacoes/StoreReviewsBlock.tsx");
  assert.equal((blocks.match(/if \(!reviews\) \{\n\s+return null;/g) ?? []).length, 2);
  const product = read("components/avaliacoes/ProductReviews.tsx");
  assert.equal((product.match(/if \(!reviews\) \{\n\s+return null;/g) ?? []).length, 2);
  assert.equal(read("app/page.tsx").includes("loadStoreReviews()"), true);
  assert.match(read("app/sobre/page.tsx"), /<AboutReviews reviews=\{reviews\} \/>/);
});

test("sem estrela de texto: o desenho pede o SVG", () => {
  for (const f of [
    "components/avaliacoes/Stars.tsx",
    "components/avaliacoes/AvaliarView.tsx",
    "components/avaliacoes/StoreReviewsBlock.tsx",
    "components/avaliacoes/ProductReviews.tsx",
  ]) {
    assert.equal(read(f).includes("★"), false, f);
  }
});
