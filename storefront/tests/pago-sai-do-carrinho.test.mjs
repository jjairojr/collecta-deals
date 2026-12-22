import "./hooks.mjs";
import test, { beforeEach } from "node:test";
import assert from "node:assert/strict";
import { registerHooks } from "node:module";
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import ts from "typescript";

// Lote 213 (G682), refeito como G961 sobre a main de 22/12: o pedido pago no app do banco
// tira os itens do carrinho ao abrir a loja ou voltar à aba. O CartProvider roda de verdade, com a resposta da loja simulada.
registerHooks({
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
const daSessao = new Map();
globalThis.localStorage = caixa(guardado);
globalThis.sessionStorage = caixa(daSessao);
globalThis.window = globalThis;
globalThis.dataLayer = [];

const React = (await import("react")).default;
const { CartProvider } = await import("../lib/cart.tsx");
const { paidText } = await import("../lib/paid-cart.ts");

const ID = "0123456789abcdef";
const HORA = 60 * 60 * 1000;
const item = (sku) => ({ sku, stock: 9, slug: sku, kind: "sealed", name: sku, meta: "", seller: "Collecta Oficial", price: 100, cardPrice: 110 });
const resumo = (p) => p.carrinho().lines.map((l) => [l.sku, l.qty]);
const espera = () => new Promise((r) => setTimeout(r, 5));

let perguntas;
let responde;
globalThis.fetch = async (url, init) => {
  perguntas.push([String(url), init?.method ?? "GET"]);
  return responde();
};
const pedido = (status, number = 1234) => () => Response.json({ id: ID, number, status });

beforeEach(() => {
  guardado.clear();
  daSessao.clear();
  globalThis.dataLayer.length = 0;
  perguntas = [];
  responde = pedido("paid");
});

/** Uma aba com a loja aberta neste endereço: roda o CartProvider e os efeitos dele. */
function aba(pathname = "/") {
  const ouvintes = [];
  const ouvir = {
    addEventListener: (tipo, f) => ouvintes.push([tipo, f]),
    removeEventListener: () => {},
  };
  const naAba = (f) => {
    Object.assign(globalThis, ouvir, { location: { pathname } });
    globalThis.document = { visibilityState: "visible", ...ouvir };
    return f();
  };
  const interno = React.__CLIENT_INTERNALS_DO_NOT_USE_OR_WARN_USERS_THEY_CANNOT_UPGRADE;
  const estados = [];
  const mudou = (antes, deps) => !antes || !deps || deps.some((d, n) => d !== antes[n]);
  const desenhar = () => {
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
  const p = {
    carrinho: () => naAba(() => (desenhar(), desenhar())),
    voltar: () => naAba(() => ouvintes.filter(([t]) => t === "visibilitychange").forEach(([, f]) => f())),
    ir: (para) => { pathname = para; },
  };
  p.carrinho();
  return p;
}

/** O que o navegador guarda depois de gerar o Pix: carrinho cheio e o pedido criado há tanto tempo. */
function comprou(idade, { noPedido = [["caixa", 2]], noCarrinho = noPedido } = {}) {
  guardado.set("collecta.cart.v2", JSON.stringify(noCarrinho.map(([sku, qty]) => ({ ...item(sku), qty }))));
  guardado.set("collecta.cart-order", JSON.stringify({
    id: ID, lines: noPedido.map(([sku, qty]) => ({ sku, qty })), ...(idade === null ? {} : { at: Date.now() - idade }),
  }));
  if (idade !== null && idade < 2 * HORA) {
    guardado.set("collecta.recent-orders", JSON.stringify([{ id: ID, number: 1234, at: Date.now() - idade }]));
  }
}

for (const [nome, idade, link] of [["pago há 1 h", HORA, true], ["pago há 7 dias", 7 * 24 * HORA, false], ["pago, com o pedido guardado sem hora", null, false]]) {
  test(`${nome}: os itens saem, 1 vez só`, async () => {
    for (const status of ["paid", "shipped", "delivered"]) {
      recomeca(status);
      comprou(idade);
      const p = aba();
      assert.deepEqual(resumo(p), [["caixa", 2]], "nada espera pela resposta");
      await espera();
      const { paid, add } = p.carrinho();
      assert.deepEqual(resumo(p), []);
      assert.equal(paid.number, 1234);
      assert.equal(Boolean(paid.link), link, "link do pedido só nas primeiras 2 h");
      assert.equal(paidText(paid, paid.rest), "Seu pedido #1234 já está pago. O que você comprou nele saiu do carrinho.");
      // Comprar de novo o mesmo item depois: ele fica.
      add(item("caixa"), 2);
      p.voltar();
      await espera();
      aba();
      await espera();
      assert.deepEqual(resumo(p), [["caixa", 2]]);
      assert.deepEqual(perguntas, [[`/api/pedido/${ID}`, "GET"]]);
    }
  });
}
function recomeca(status) {
  guardado.clear();
  perguntas = [];
  responde = pedido(status);
}

test("o que entrou depois do pedido fica, e comprou 1 e pôs mais 1 do mesmo: fica 1", async () => {
  comprou(HORA, { noPedido: [["caixa", 1]], noCarrinho: [["caixa", 2], ["booster", 3]] });
  const p = aba();
  await espera();
  assert.deepEqual(resumo(p), [["caixa", 1], ["booster", 3]]);
  const { paid } = p.carrinho();
  assert.equal(paidText(paid, paid.rest), "Seu pedido #1234 já está pago. O que você comprou nele saiu do carrinho. O resto continua aqui.");
});

const semMudar = {
  pendente: pedido("pending"),
  recusado: pedido("failed"),
  vencido: pedido("expired"),
  cancelado: pedido("cancelled"),
  "sem estoque": pedido("oversold"),
  estornado: pedido("refunded"),
  "não encontrado": () => new Response("{}", { status: 404 }),
  "loja fora do ar": () => new Response("", { status: 503 }),
  "resposta que não é JSON": () => new Response("<html>", { status: 200 }),
  "resposta nula": () => Response.json(null),
  "pago sem número": () => Response.json({ status: "paid" }),
  "sem conexão": () => { throw new TypeError("Failed to fetch"); },
};
for (const [nome, resposta] of Object.entries(semMudar)) {
  test(`${nome}: o carrinho e o que está guardado não mudam`, async () => {
    for (const idade of [HORA, 7 * 24 * HORA]) {
      perguntas = [];
      comprou(idade);
      responde = resposta;
      const antes = [...guardado];
      const p = aba();
      await espera();
      assert.deepEqual(resumo(p), [["caixa", 2]]);
      assert.equal(p.carrinho().paid, null);
      assert.deepEqual([...guardado], antes);
      assert.equal(perguntas.length, 1, "sem repetição automática");
    }
  });
}

test("pergunta a cada volta nas primeiras 2 h; depois, uma vez por página aberta", async () => {
  responde = pedido("pending");
  for (const [idade, vezes] of [[HORA, 4], [3 * HORA, 1]]) {
    perguntas = [];
    comprou(idade);
    const p = aba();
    for (let n = 0; n < 3; n += 1) {
      await espera();
      p.voltar();
    }
    await espera();
    assert.equal(perguntas.length, vezes);
  }
});

test("pagou no app do banco com a aba aberta: ao voltar, os itens saem", async () => {
  responde = pedido("pending");
  comprou(HORA / 2);
  const p = aba("/carrinho");
  await espera();
  responde = pedido("paid");
  p.voltar();
  await espera();
  assert.deepEqual(resumo(p), []);
});

test("sem pergunta: carrinho vazio, sem pedido guardado, na página do pedido e no checkout das 2 h", async () => {
  comprou(HORA, { noCarrinho: [] });
  aba();
  comprou(HORA);
  aba(`/pedido/${ID}`);
  aba("/checkout");
  guardado.delete("collecta.cart-order"); // pedido de outro navegador
  const p = aba();
  await espera();
  assert.deepEqual(perguntas, []);
  assert.deepEqual(resumo(p), [["caixa", 2]]);
});

test("duas abas abertas: os itens saem uma vez, e a outra aba mostra o mesmo carrinho", async () => {
  comprou(HORA, { noPedido: [["caixa", 1]], noCarrinho: [["caixa", 2]] });
  const a = aba();
  const b = aba();
  await espera();
  b.voltar();
  assert.deepEqual(resumo(a), [["caixa", 1]]);
  assert.deepEqual(resumo(b), [["caixa", 1]]);
});

test("o carrinho que chega pelo link do Instagram não perde itens para a resposta atrasada", async () => {
  comprou(HORA);
  let soltar;
  responde = () => new Promise((r) => { soltar = () => r(pedido("paid")()); });
  const p = aba();
  const { clear, add } = p.carrinho();
  clear();
  add(item("caixa"), 2);
  soltar();
  await espera();
  assert.deepEqual(resumo(p), [["caixa", 2]]);
  assert.equal(p.carrinho().paid, null);
});

test("COMPRAR AGORA antes da resposta: o checkout esvazia com o motivo guardado para a tela", async () => {
  comprou(3 * HORA, { noPedido: [["caixa", 1]] });
  let soltar;
  responde = () => new Promise((r) => { soltar = () => r(pedido("paid")()); });
  const p = aba("/selado/caixa");
  p.carrinho().ensure(item("caixa"), 1);
  p.ir("/checkout");
  soltar();
  await espera();
  assert.deepEqual(resumo(p), []);
  assert.equal(p.carrinho().paid.number, 1234);
  const checkout = readFileSync(new URL("../components/checkout/CheckoutView.tsx", import.meta.url), "utf8");
  assert.match(checkout, /paid && !recentShown \? paidText\(paid\) : null\) \?\? notice \?\? linkNote/);
});

test("o aviso some quando a pessoa sai do carrinho", async () => {
  comprou(HORA);
  const p = aba("/carrinho");
  await espera();
  p.carrinho().dismissPaid();
  assert.equal(p.carrinho().paid, null);
});

test("não guarda dado novo no aparelho nem manda evento ao Google", async () => {
  for (const idade of [HORA, 7 * 24 * HORA]) {
    for (const status of ["paid", "pending"]) {
      guardado.clear();
      comprou(idade);
      const chaves = new Set(guardado.keys());
      responde = pedido(status);
      aba();
      await espera();
      assert.deepEqual([...guardado.keys()].filter((k) => !chaves.has(k)), []);
      assert.deepEqual([...daSessao.keys()], []);
    }
  }
  assert.deepEqual(globalThis.dataLayer, []);
});

// G961 (pedido do Lead, 22/12): o caso que a main ainda não cobre. Depois de 2 h o checkout já
// não confere o pedido, e a home e o /carrinho nunca conferiam.
for (const pagina of ["/", "/carrinho"]) {
  test(`G961: pago há mais de 2 h, os itens somem em ${pagina}; o que não é do pedido fica`, async () => {
    for (const idade of [2 * HORA + 60 * 1000, 26 * HORA]) {
      recomeca("paid");
      comprou(idade, { noPedido: [["caixa", 1]], noCarrinho: [["caixa", 1], ["booster", 2]] });
      const p = aba(pagina);
      await espera();
      assert.deepEqual(resumo(p), [["booster", 2]]);
      assert.equal(p.carrinho().paid.number, 1234);
      assert.equal(p.carrinho().paid.link, undefined, "depois de 2 h, sem link do pedido");
      assert.deepEqual(perguntas, [[`/api/pedido/${ID}`, "GET"]]);
    }
  });

  test(`G961: pedido de outra compra ainda sem pagamento, há mais de 2 h, nada sai em ${pagina}`, async () => {
    for (const status of ["pending", "expired", "cancelled"]) {
      recomeca(status);
      comprou(3 * HORA, { noPedido: [["caixa", 1]], noCarrinho: [["caixa", 1], ["booster", 2]] });
      const p = aba(pagina);
      await espera();
      assert.deepEqual(resumo(p), [["caixa", 1], ["booster", 2]]);
      assert.equal(p.carrinho().paid, null);
    }
  });
}

test("G961: esvaziar o carrinho também tira o aviso do pedido pago", async () => {
  comprou(3 * HORA, { noPedido: [["caixa", 1]], noCarrinho: [["caixa", 1], ["booster", 2]] });
  const p = aba("/carrinho");
  await espera();
  assert.equal(p.carrinho().paid.number, 1234);
  p.carrinho().clear();
  assert.equal(p.carrinho().paid, null);
});

test("G961: pedido guardado com número estranho não vira consulta", async () => {
  for (const id of ["../conta", "ABCDEF0123456789", "0123", ""]) {
    perguntas = [];
    comprou(3 * HORA);
    guardado.set("collecta.cart-order", JSON.stringify({ id, lines: [{ sku: "caixa", qty: 2 }], at: Date.now() - 3 * HORA }));
    const p = aba();
    await espera();
    assert.deepEqual(perguntas, []);
    assert.deepEqual(resumo(p), [["caixa", 2]]);
  }
});
