import "./hooks.mjs";
import test from "node:test";
import assert from "node:assert/strict";
import { registerHooks } from "node:module";
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import ts from "typescript";

// G1230: quem volta com o carrinho guardado vê o preço de hoje antes do GERAR PIX.
// A rota /api/carrinho/estoque traz o preço junto do estoque; a conferência do carrinho
// e do checkout troca a linha (reprice) e avisa. Loja, carrinho e preços inventados;
// sem rede de verdade e sem pedido.

const stub = (body) => ({ url: `data:text/javascript,${encodeURIComponent(body)}`, shortCircuit: true });
registerHooks({
  resolve(spec, ctx, next) {
    if (ctx.parentURL?.endsWith("/lib/cart-stock.ts")) {
      if (spec === "react") {
        return stub("export const useRef=(v)=>({current:v});export const useEffect=(fn)=>{globalThis.__g1230.cleanup=fn()||(()=>{});};");
      }
      if (spec === "@/lib/cart") {
        return stub("export const useCart=()=>globalThis.__g1230.cart;");
      }
      if (spec === "@/lib/cart-order") {
        return stub("export const dropOwnShortage=()=>{};");
      }
    }
    return next(spec, ctx);
  },
  load(url, ctx, next) {
    if (!url.endsWith(".tsx")) {
      return next(url, ctx);
    }
    const { outputText } = ts.transpileModule(readFileSync(fileURLToPath(url), "utf8"), {
      compilerOptions: { jsx: ts.JsxEmit.ReactJSX, module: ts.ModuleKind.ESNext, target: ts.ScriptTarget.ES2022 },
    });
    return { format: "module", source: outputText, shortCircuit: true };
  },
});

const caixa = (mapa) => ({
  getItem: (k) => mapa.get(k) ?? null,
  setItem: (k, v) => mapa.set(k, String(v)),
  removeItem: (k) => mapa.delete(k),
});
const guardado = new Map();
globalThis.localStorage = caixa(guardado);
globalThis.sessionStorage = caixa(new Map());
globalThis.window = globalThis;
globalThis.dataLayer = [];
const ouvir = { addEventListener: () => {}, removeEventListener: () => {} };
Object.assign(globalThis, ouvir, { location: { pathname: "/carrinho" } });
globalThis.document = { visibilityState: "visible", ...ouvir };
process.env.STOREFRONT_API = "http://servidor.teste";

const { pricesFor } = await import("../lib/catalog.ts");
const { priceChanges, priceNotice } = await import("../lib/cart-add.ts");
const { fetchCartNow, fetchStock } = await import("../lib/stock-now.ts");
const { useStockCheck } = await import("../lib/cart-stock.ts");
const { POST } = await import("../app/api/carrinho/estoque/route.ts");
const React = (await import("react")).default;
const { CartProvider } = await import("../lib/cart.tsx");

const tick = () => new Promise((r) => setImmediate(r));
// O blister da volta 19 da Designer: guardado a R$ 34,90, hoje R$ 44,90.
const seel = { sku: "seel", qty: 1, stock: 3, slug: "seel", kind: "sealed", name: "Blister Seel", meta: "", seller: "Collecta Oficial", price: 3490, cardPrice: 3839 };
const carta = { sku: "op01", qty: 2, stock: 5, slug: "op01", kind: "single", name: "OP01-120 Shanks", title: "Shanks", meta: "", seller: "Collecta Oficial", price: 1000, cardPrice: 1100 };

const loja = {
  items: [
    { sku: "seel", qty: 1, askBRL: 49.9, cardBRL: 54.89 },
    { sku: "seel", qty: 2, askBRL: 44.9, cardBRL: 49.39 },
    { sku: "op01", qty: 5, askBRL: 10, cardBRL: 11 },
    { sku: "sem-cartao", qty: 1, askBRL: 5 },
  ],
  kits: [{ sku: "seel|x3", baseSKU: "seel", units: 3, askBRL: 120, cardBRL: 132 }],
};

// --- o preço de hoje, pelo mesmo cálculo da página ---

test("G1230.1: o menor Pix e o menor cartão entre os lotes, o kit pelo próprio sku, e só o que o carrinho tem", () => {
  const skus = ["seel", "op01", "sem-cartao", "seel|x3", "sumiu"].map((sku) => ({ sku }));
  assert.deepEqual(pricesFor(skus, loja), {
    seel: { price: 4490, cardPrice: 4939 },
    op01: { price: 1000, cardPrice: 1100 },
    "sem-cartao": { price: 500 },
    "seel|x3": { price: 12000, cardPrice: 13200 },
  });
  assert.deepEqual(pricesFor([{ sku: "op01" }], loja), { op01: { price: 1000, cardPrice: 1100 } });
});

test("G1230.2: a rota devolve o estoque e o preço; servidor fora do ar segue em 503", async () => {
  globalThis.fetch = async () => Response.json(loja);
  const pede = (lines) => POST(new Request("http://site/api/carrinho/estoque", { method: "POST", body: JSON.stringify({ lines }) }));
  const ok = await pede([{ sku: "seel", qty: 1 }, { sku: "sumiu", qty: 1 }]);
  assert.equal(ok.status, 200);
  assert.deepEqual(await ok.json(), { stock: { seel: 3, sumiu: 0 }, prices: { seel: { price: 4490, cardPrice: 4939 } } });
  globalThis.fetch = async () => Response.json({ error: "x" }, { status: 500 });
  assert.equal((await pede([{ sku: "seel", qty: 1 }])).status, 503);
});

// --- o que mudou e o aviso ---

test("G1230.3: preço igual não muda nada; mais caro ou mais barato vem no formato do reprice", () => {
  assert.deepEqual(priceChanges([carta], { op01: { price: 1000, cardPrice: 1100 } }), {});
  assert.deepEqual(priceChanges([seel], { seel: { price: 4490, cardPrice: 4939 } }), { seel: { price: 4490, cardPrice: 4939 } });
  assert.deepEqual(priceChanges([carta], { op01: { price: 900, cardPrice: 990 } }), { op01: { price: 900, cardPrice: 990 } });
  // Sem cartão no catálogo, o cartão é o Pix (como o cardOf do catálogo).
  assert.deepEqual(priceChanges([{ ...carta, cardPrice: undefined }], { op01: { price: 1000 } }), {});
  // Sem preço na resposta (rota de antes, item que saiu) ou preço estranho: a linha fica.
  assert.deepEqual(priceChanges([seel, carta], {}), {});
  assert.deepEqual(priceChanges([seel], { seel: { price: 0 } }), {});
});

test("G1230.4: os textos da Designer, com o nome do carrinho; cartão sozinho troca sem aviso", () => {
  const um = priceChanges([seel, carta], { seel: { price: 4490, cardPrice: 4939 }, op01: { price: 1000, cardPrice: 1100 } });
  assert.equal(
    priceNotice([seel, carta], um),
    "O preço de Blister Seel mudou desde a sua última visita: agora R$ 44,90 no Pix. O total já está atualizado.",
  );
  const titulo = priceChanges([carta], { op01: { price: 1290, cardPrice: 1419 } });
  assert.match(priceNotice([carta], titulo), /^O preço de Shanks mudou .* agora R\$ 12,90 no Pix\./);
  const dois = priceChanges([seel, carta], { seel: { price: 4490, cardPrice: 4939 }, op01: { price: 900, cardPrice: 990 } });
  assert.equal(priceNotice([seel, carta], dois), "2 preços mudaram desde a sua última visita. O total já está atualizado.");
  const soCartao = priceChanges([carta], { op01: { price: 1000, cardPrice: 1111 } });
  assert.deepEqual(soCartao, { op01: { price: 1000, cardPrice: 1111 } });
  assert.equal(priceNotice([carta], soCartao), null);
  assert.equal(priceNotice([carta], {}), null);
});

// --- a conferência do carrinho e do checkout ---

const g = (globalThis.__g1230 = {});

/** Monta o hook com estas linhas; o fetch devolve `resposta` para a rota. */
async function confere(lines, resposta) {
  const repriced = [];
  const avisos = [];
  const capped = [];
  g.cart = { lines, soldOut: [], cap: (s) => capped.push(s), reprice: (p) => repriced.push(p) };
  globalThis.fetch = async () => resposta();
  useStockCheck({ onCut: (n) => avisos.push(n) });
  await tick();
  await tick();
  g.cleanup();
  return { repriced, avisos, capped };
}

test("G1230.5: preço novo troca a linha pelo reprice e avisa; preço igual não chama o reprice", async () => {
  const mudou = await confere([seel, carta], () =>
    Response.json({ stock: { seel: 3, op01: 5 }, prices: { seel: { price: 4490, cardPrice: 4939 }, op01: { price: 1000, cardPrice: 1100 } } }),
  );
  assert.deepEqual(mudou.repriced, [{ seel: { price: 4490, cardPrice: 4939 } }]);
  assert.deepEqual(mudou.avisos, ["O preço de Blister Seel mudou desde a sua última visita: agora R$ 44,90 no Pix. O total já está atualizado."]);
  const igual = await confere([carta], () => Response.json({ stock: { op01: 5 }, prices: { op01: { price: 1000, cardPrice: 1100 } } }));
  assert.deepEqual(igual.repriced, []);
  assert.deepEqual(igual.avisos, []);
  assert.equal(igual.capped.length, 1, "o estoque segue conferido como antes");
});

test("G1230.6: com estoque e preço, o aviso de estoque vem primeiro; item esgotado não entra no aviso de preço", async () => {
  const { repriced, avisos } = await confere([seel, carta], () =>
    Response.json({ stock: { seel: 0, op01: 1 }, prices: { seel: { price: 4490 }, op01: { price: 900, cardPrice: 990 } } }),
  );
  assert.deepEqual(repriced, [{ op01: { price: 900, cardPrice: 990 } }]);
  assert.deepEqual(avisos, [
    "Só restou 1 de OP01-120 Shanks. Ajustamos a quantidade. O preço de Shanks mudou desde a sua última visita: agora R$ 9,00 no Pix. O total já está atualizado.",
  ]);
});

test("G1230.7: rota de antes (sem preço), 503 ou rede fora: a tela fica como está", async () => {
  const antiga = await confere([seel], () => Response.json({ stock: { seel: 3 } }));
  assert.deepEqual([antiga.repriced, antiga.avisos], [[], []]);
  assert.equal(antiga.capped.length, 1);
  const fora = await confere([seel], () => Response.json({ error: "estoque indisponível" }, { status: 503 }));
  assert.deepEqual([fora.repriced, fora.avisos, fora.capped], [[], [], []]);
  const rede = await confere([seel], () => Promise.reject(new TypeError("rede")));
  assert.deepEqual([rede.repriced, rede.avisos, rede.capped], [[], [], []]);
});

test("G1230.8: fetchStock (toque do COMPRAR, pedido pago) segue devolvendo só o estoque", async () => {
  globalThis.fetch = async () => Response.json({ stock: { seel: 2 }, prices: { seel: { price: 4490 } } });
  assert.deepEqual(await fetchStock([{ sku: "seel", qty: 1 }]), { seel: 2 });
  assert.deepEqual(await fetchCartNow([{ sku: "seel", qty: 1 }]), { stock: { seel: 2 }, prices: { seel: { price: 4490 } } });
  globalThis.fetch = async () => Response.json({ prices: {} });
  assert.equal(await fetchCartNow([{ sku: "seel", qty: 1 }]), null);
});

// --- o reprice de verdade troca a linha e o total ---

/** Roda o CartProvider com hooks mínimos e devolve o valor do contexto a cada desenho. */
function provedor() {
  const interno = React.__CLIENT_INTERNALS_DO_NOT_USE_OR_WARN_USERS_THEY_CANNOT_UPGRADE;
  const estados = [];
  const mudou = (antes, deps) => !antes || !deps || deps.some((d, n) => d !== antes[n]);
  return () => {
    let i = 0;
    const efeitos = [];
    const antes = interno.H;
    const memo = (f, deps) => {
      const n = i++;
      if (mudou(estados[n]?.deps, deps)) {
        estados[n] = { deps, v: f() };
      }
      return estados[n].v;
    };
    interno.H = {
      useState: (inicial) => {
        const n = i++;
        estados[n] ??= { v: typeof inicial === "function" ? inicial() : inicial };
        estados[n].set ??= (v) => { estados[n].v = typeof v === "function" ? v(estados[n].v) : v; };
        return [estados[n].v, estados[n].set];
      },
      useRef: (inicial) => (estados[i] ??= { current: inicial }, estados[i++]),
      useEffect: (f, deps) => {
        const n = i++;
        if (mudou(estados[n]?.deps, deps)) {
          estados[n] = { deps };
          efeitos.push(f);
        }
      },
      useMemo: memo,
      useCallback: (f, deps) => memo(() => f, deps),
    };
    let valor;
    try {
      valor = CartProvider({ children: null }).props.value;
    } finally {
      interno.H = antes;
    }
    efeitos.forEach((f) => f());
    return valor;
  };
}

test("G1230.9: o preço que a conferência acha troca a linha e o total do carrinho guardado", async () => {
  guardado.clear();
  guardado.set("collecta.cart.v2", JSON.stringify([seel, carta]));
  globalThis.fetch = async () => Response.json({}, { status: 404 });
  const desenha = provedor();
  desenha();
  const antes = desenha();
  assert.equal(antes.total, 3490 + 2 * 1000);
  antes.reprice(priceChanges(antes.lines, { seel: { price: 4490, cardPrice: 4939 }, op01: { price: 1000, cardPrice: 1100 } }));
  const depois = desenha();
  assert.equal(depois.total, 4490 + 2 * 1000);
  assert.deepEqual(depois.lines.map((l) => [l.sku, l.qty, l.price, l.cardPrice]), [["seel", 1, 4490, 4939], ["op01", 2, 1000, 1100]]);
  assert.equal(JSON.parse(guardado.get("collecta.cart.v2"))[0].price, 4490, "o navegador guarda o preço novo");
});
