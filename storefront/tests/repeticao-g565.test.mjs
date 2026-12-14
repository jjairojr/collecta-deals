import "./hooks.mjs";
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

// G565 opção 1: quando o servidor reinicia (3 a 5 s fora), a vitrine repete sozinha
// só as leituras da lista fechada REPETE: frete, estoque do carrinho, leitura do pedido
// e leitura do rascunho. No máximo 3 tentativas e ~6 s, só em 502, 503 ou erro de rede.
// Criar pedido, cartão (e o Pix, que nasce no criar pedido) vão uma vez só.
const { REPETE, REPETE_STATUS, ESPERAS_MS, LIMITE_MS, podeRepetir, comRepeticao, checkoutFetch } =
  await import("../lib/backend.ts");
const { cartStock } = await import("../lib/catalog.ts");

const realFetch = globalThis.fetch;
test.after(() => {
  globalThis.fetch = realFetch;
});

const semEspera = async () => {};
/** Respostas em ordem; "rede" joga erro de rede como o fetch faz. */
const roteiro = (...lista) => {
  const chamadas = [];
  const chamar = async () => {
    const passo = lista[Math.min(chamadas.length, lista.length - 1)];
    chamadas.push(passo);
    if (passo === "rede") {
      throw new TypeError("fetch failed");
    }
    return typeof passo === "number" ? Response.json({ s: passo }, { status: passo }) : passo;
  };
  return { chamar, chamadas };
};

// --- a lista fechada ---

test("a lista REPETE tem só as 4 chamadas aprovadas pelo CEO", () => {
  assert.deepEqual(Object.keys(REPETE).sort(), ["estoque-do-carrinho", "frete", "leitura-do-pedido", "leitura-do-rascunho"]);
  assert.deepEqual(
    Object.fromEntries(Object.entries(REPETE).map(([k, v]) => [k, [v.method, v.path.source]])),
    {
      frete: ["POST", "^\\/api\\/shipping\\/quote$"],
      "estoque-do-carrinho": ["GET", "^\\/api\\/storefront$"],
      "leitura-do-pedido": ["GET", "^\\/api\\/orders\\/[a-f0-9]{16}(\\?payment_id=\\d+)?$"],
      "leitura-do-rascunho": ["POST", "^\\/api\\/checkout-draft\\/redeem$"],
    },
  );
});

test("limites: 3 tentativas, ~6 s, só 502 e 503", () => {
  assert.deepEqual([...REPETE_STATUS], [502, 503]);
  assert.equal(ESPERAS_MS.length + 1, 3);
  assert.deepEqual([...ESPERAS_MS], [2000, 3000]);
  assert.ok(LIMITE_MS >= 5000 && LIMITE_MS <= 6500, String(LIMITE_MS));
});

test("podeRepetir: nome, método e caminho têm de bater os três", () => {
  assert.equal(podeRepetir("frete", "POST", "/api/shipping/quote"), true);
  assert.equal(podeRepetir("estoque-do-carrinho", undefined, "/api/storefront"), true);
  assert.equal(podeRepetir("leitura-do-pedido", undefined, "/api/orders/0123456789abcdef"), true);
  assert.equal(podeRepetir("leitura-do-pedido", "GET", "/api/orders/0123456789abcdef?payment_id=42"), true);
  assert.equal(podeRepetir("leitura-do-rascunho", "post", "/api/checkout-draft/redeem"), true);
  // sem nome, nome de fora da lista, ou nome herdado do objeto
  assert.equal(podeRepetir(undefined, "POST", "/api/shipping/quote"), false);
  assert.equal(podeRepetir("pix", "POST", "/api/orders"), false);
  assert.equal(podeRepetir("toString", "GET", "/api/storefront"), false);
  // nome certo com método ou caminho de outra chamada
  assert.equal(podeRepetir("frete", "GET", "/api/shipping/quote"), false);
  assert.equal(podeRepetir("leitura-do-pedido", "POST", "/api/orders"), false);
  assert.equal(podeRepetir("leitura-do-pedido", "POST", "/api/orders/0123456789abcdef/card"), false);
  assert.equal(podeRepetir("leitura-do-pedido", "GET", "/api/orders/0123456789abcdef/card"), false);
  assert.equal(podeRepetir("leitura-do-pedido", "GET", "/api/orders?collectaUserId=x"), false);
  assert.equal(podeRepetir("leitura-do-rascunho", "POST", "/api/checkout-draft"), false);
  assert.equal(podeRepetir("frete", "POST", "/api/promos/check"), false);
});

// --- repete em 502, 503 e rede ---

for (const falha of [502, 503, "rede"]) {
  test(`${falha} e depois 200: repete e devolve a resposta boa`, async () => {
    const { chamar, chamadas } = roteiro(falha, 200);
    const esperas = [];
    const res = await comRepeticao("frete", "POST", "/api/shipping/quote", chamar, [2000, 3000], 6500, async (ms) => {
      esperas.push(ms);
    });
    assert.equal(res.status, 200);
    assert.equal(chamadas.length, 2);
    assert.deepEqual(esperas, [2000]);
  });
}

test("servidor fora uns 5 s: 502, 503 e a 3ª traz a resposta", async () => {
  const { chamar, chamadas } = roteiro(502, 503, 200);
  const esperas = [];
  const res = await comRepeticao("leitura-do-pedido", "GET", "/api/orders/0123456789abcdef", chamar, ESPERAS_MS, LIMITE_MS, async (ms) => {
    esperas.push(ms);
  });
  assert.equal(res.status, 200);
  assert.equal(chamadas.length, 3);
  assert.deepEqual(esperas, [2000, 3000]);
});

// --- para no limite ---

test("falha nas três: para na 3ª e devolve o 502 de hoje", async () => {
  const { chamar, chamadas } = roteiro(502);
  const res = await comRepeticao("frete", "POST", "/api/shipping/quote", chamar, ESPERAS_MS, LIMITE_MS, semEspera);
  assert.equal(res.status, 502);
  assert.equal(chamadas.length, 3);
});

test("rede caída nas três: para na 3ª e joga o erro, como antes", async () => {
  const { chamar, chamadas } = roteiro("rede");
  await assert.rejects(
    comRepeticao("leitura-do-rascunho", "POST", "/api/checkout-draft/redeem", chamar, ESPERAS_MS, LIMITE_MS, semEspera),
    TypeError,
  );
  assert.equal(chamadas.length, 3);
});

test("não começa tentativa que passaria do limite de tempo", async () => {
  // A 1ª demorou 5 s: mais 2 s de espera passaria de 6,5 s, então para ali.
  let relogio = 0;
  const { chamar, chamadas } = roteiro(502, 200);
  const res = await comRepeticao(
    "frete",
    "POST",
    "/api/shipping/quote",
    async () => {
      relogio += 5000;
      return chamar();
    },
    ESPERAS_MS,
    LIMITE_MS,
    async (ms) => {
      relogio += ms;
    },
    () => relogio,
  );
  assert.equal(res.status, 502);
  assert.equal(chamadas.length, 1);
});

test("a 3ª só sai se couber: 1ª rápida, 2ª lenta, para na 2ª", async () => {
  let relogio = 0;
  const duracoes = [100, 2000];
  const { chamar, chamadas } = roteiro(503, 503, 200);
  const res = await comRepeticao(
    "estoque-do-carrinho",
    "GET",
    "/api/storefront",
    async () => {
      relogio += duracoes[chamadas.length] ?? 0;
      return chamar();
    },
    ESPERAS_MS,
    LIMITE_MS,
    async (ms) => {
      relogio += ms;
    },
    () => relogio,
  );
  // 0,1 s + 2 s de espera + 2 s da 2ª = 4,1 s; mais 3 s daria 7,1 s > 6,5 s.
  assert.equal(res.status, 503);
  assert.equal(chamadas.length, 2);
});

// --- nunca repete em 4xx (nem 500/504) ---

for (const status of [400, 401, 403, 404, 409, 410, 422, 429, 500, 504]) {
  test(`${status} não repete`, async () => {
    const { chamar, chamadas } = roteiro(status, 200);
    const res = await comRepeticao("frete", "POST", "/api/shipping/quote", chamar, ESPERAS_MS, LIMITE_MS, semEspera);
    assert.equal(res.status, status);
    assert.equal(chamadas.length, 1);
  });
}

test("200 não repete", async () => {
  const { chamar, chamadas } = roteiro(200);
  await comRepeticao("frete", "POST", "/api/shipping/quote", chamar, ESPERAS_MS, LIMITE_MS, semEspera);
  assert.equal(chamadas.length, 1);
});

// --- nunca repete em criar pedido, cartão (Pix) e o resto fora da lista ---

const FORA = [
  ["criar pedido (Pix ou cartão)", "POST", "/api/orders"],
  ["pagar com cartão", "POST", "/api/orders/0123456789abcdef/card"],
  ["gravar o rascunho", "POST", "/api/checkout-draft"],
  ["cupom", "POST", "/api/promos/check"],
  ["complemento", "GET", "/api/postsale/link/abc"],
  ["lista de pedidos da conta", "GET", "/api/orders?collectaUserId=x"],
];

for (const [nome, method, path] of FORA) {
  for (const falha of [502, 503, "rede"]) {
    test(`${nome}: ${falha} vai uma vez só, mesmo com nome da lista`, async () => {
      for (const repete of [undefined, ...Object.keys(REPETE)]) {
        const { chamar, chamadas } = roteiro(falha, 200);
        const feito = comRepeticao(repete, method, path, chamar, ESPERAS_MS, LIMITE_MS, semEspera);
        if (falha === "rede") {
          await assert.rejects(feito);
        } else {
          assert.equal((await feito).status, falha);
        }
        assert.equal(chamadas.length, 1, `${nome} com ${repete}`);
      }
    });
  }
}

// --- checkoutFetch de verdade, com o fetch trocado ---

const servidor = (...lista) => {
  const chamadas = [];
  globalThis.fetch = async (url, init) => {
    chamadas.push({ url, method: init.method ?? "GET", body: init.body, token: init.headers.get("X-Storefront-Token") });
    const passo = lista[Math.min(chamadas.length - 1, lista.length - 1)];
    if (passo === "rede") {
      throw new TypeError("fetch failed");
    }
    return typeof passo === "string"
      ? new Response(passo, { status: 502, headers: { "Content-Type": "text/html" } })
      : Response.json({ s: passo }, { status: passo });
  };
  return chamadas;
};
process.env.STOREFRONT_API = "http://servidor.teste";
process.env.STOREFRONT_TOKEN = "t";

test("checkoutFetch sem nome (criar pedido): 502 vai uma vez só", async () => {
  const chamadas = servidor(502, 200);
  const res = await checkoutFetch("/api/orders", { method: "POST", body: "{}" });
  assert.equal(res.status, 502);
  assert.equal(chamadas.length, 1);
});

test("checkoutFetch com nome errado para o caminho (cartão): uma vez só", async () => {
  const chamadas = servidor(503, 200);
  const res = await checkoutFetch("/api/orders/0123456789abcdef/card", { method: "POST", body: "{}" }, "leitura-do-pedido");
  assert.equal(res.status, 503);
  assert.equal(chamadas.length, 1);
});

test("checkoutFetch sem nome e rede caída: o 502 de hoje, uma vez só", async () => {
  const chamadas = servidor("rede");
  const res = await checkoutFetch("/api/orders", { method: "POST", body: "{}" });
  assert.equal(res.status, 502);
  assert.deepEqual(await res.json(), { error: "backend indisponível" });
  assert.equal(chamadas.length, 1);
});

test("checkoutFetch do frete: 502 da Railway em HTML, espera ~2 s e devolve o frete", async () => {
  const chamadas = servidor("<html>Application failed to respond</html>", 200);
  const inicio = Date.now();
  const res = await checkoutFetch("/api/shipping/quote", { method: "POST", body: '{"cep":"01310100"}' }, "frete");
  assert.equal(res.status, 200);
  assert.equal(chamadas.length, 2);
  assert.equal(chamadas[0].body, chamadas[1].body);
  assert.equal(chamadas[1].token, "t");
  assert.ok(Date.now() - inicio >= 1900);
});

test("checkoutFetch com 404 (rascunho usado): não repete", async () => {
  const chamadas = servidor(404, 200);
  const res = await checkoutFetch("/api/checkout-draft/redeem", { method: "POST", body: "{}" }, "leitura-do-rascunho");
  assert.equal(res.status, 404);
  assert.equal(chamadas.length, 1);
});

test("estoque do carrinho: 503 e depois o catálogo, repete pelo nome da lista", async () => {
  const chamadas = [];
  globalThis.fetch = async (url) => {
    chamadas.push(url);
    return chamadas.length === 1
      ? Response.json({ error: "x" }, { status: 503 })
      : Response.json({ items: [{ sku: "a", qty: 2 }], kits: [] });
  };
  const stock = await cartStock([{ sku: "a", qty: 1 }]);
  assert.equal(chamadas.length, 2);
  assert.equal(chamadas[1], "http://servidor.teste/api/storefront");
  assert.ok(stock && typeof stock === "object");
});

// --- o diff mostra quem repete e quem não ---

const fonte = (p) => readFileSync(new URL(`../${p}`, import.meta.url), "utf8");

test("só as 3 rotas da lista passam um nome; criar pedido, cartão e o resto não", () => {
  assert.match(fonte("app/api/frete/route.ts"), /checkoutFetch\([^;]*, "frete"\)/s);
  assert.match(fonte("app/api/pedido/[id]/route.ts"), /checkoutFetch\(`\/api\/orders\/\$\{id\}\$\{query\}`, \{\}, "leitura-do-pedido"\)/);
  assert.match(fonte("app/api/checkout-draft/redeem/route.ts"), /checkoutFetch\("\/api\/checkout-draft\/redeem", \{[^;]*\}, "leitura-do-rascunho"\)/s);
  assert.match(fonte("lib/catalog.ts"), /comRepeticao\("estoque-do-carrinho", "GET", "\/api\/storefront"/);
  const nomes = Object.keys(REPETE).map((n) => `"${n}"`).join("|");
  for (const p of [
    "app/api/pedido/route.ts",
    "app/api/pedido/[id]/cartao/route.ts",
    "app/api/checkout-draft/route.ts",
    "app/api/cupom/route.ts",
    "app/api/complemento/[token]/route.ts",
    "app/conta/pedidos/page.tsx",
  ]) {
    const src = fonte(p);
    assert.match(src, /checkoutFetch\(/, p);
    assert.doesNotMatch(src, new RegExp(nomes), p);
    assert.doesNotMatch(src, /comRepeticao/, p);
  }
});

test("a leitura do pedido na tela mede a visita uma vez só", () => {
  const view = fonte("components/checkout/OrderStatusView.tsx");
  assert.match(view, /if \(!viewed\.current\) \{\s*viewed\.current = true;\s*trackViewOrder\(/);
  assert.equal((view.match(/trackViewOrder\(/g) ?? []).length, 1);
});
