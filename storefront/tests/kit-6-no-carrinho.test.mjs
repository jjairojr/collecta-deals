import "./hooks.mjs";
import test from "node:test";
import assert from "node:assert/strict";
import { registerHooks } from "node:module";
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import ts from "typescript";

// Lote 168b, provas pedidas pelo CEO em 15/12 (61dcfb2a) e o estoque em kits (G686).
// A página roda de verdade, com o carrinho de verdade: o teste toca nos botões e lê o que
// ficou no carrinho e o que iria no pedido. Nada sai para a rede.
process.env.STOREFRONT_API = "https://collecta-deals-production.up.railway.app";
process.env.STOREFRONT_TOKEN = "teste";
const BOOSTER = "pokemon-30th-booster-jp";
const KIT = "kit-6-boosters-pokemon-30th-celebration-jp";
const catalogo = readFileSync(new URL("./catalogo-168a.json", import.meta.url), "utf8");
globalThis.fetch = async (url) =>
  new URL(String(url)).pathname === "/api/storefront"
    ? new Response(catalogo, { headers: { "content-type": "application/json" } })
    : new Response("", { status: 404 });

const guardado = new Map();
globalThis.localStorage = {
  getItem: (k) => guardado.get(k) ?? null,
  setItem: (k, v) => guardado.set(k, String(v)),
  removeItem: (k) => guardado.delete(k),
};
globalThis.sessionStorage = globalThis.localStorage;
globalThis.__ida = [];

const NAVIGATION = `data:text/javascript,${encodeURIComponent(`
  export const useRouter = () => ({ push: (to) => globalThis.__ida.push(to), replace() {}, refresh() {}, prefetch() {}, back() {} });
  export const usePathname = () => "/";
  export const useSearchParams = () => new URLSearchParams();
  export const useParams = () => ({});
  export const notFound = () => { throw new Error("NEXT_NOT_FOUND"); };
  export const redirect = (to) => { throw new Error("NEXT_REDIRECT " + to); };
  export const permanentRedirect = redirect;
`)}`;
registerHooks({
  resolve(spec, ctx, next) {
    if (spec === "next/navigation") {
      return { url: NAVIGATION, shortCircuit: true };
    }
    return next(spec === "next/link" || spec === "next/headers" || spec === "next/image" ? `${spec}.js` : spec, ctx);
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

const React = (await import("react")).default;
const { renderToStaticMarkup } = await import("react-dom/server");
const { CartProvider } = await import("../lib/cart.tsx");
const { default: SealedDetailView } = await import("../components/product/SealedDetailView.tsx");
const { default: Stepper } = await import("../components/ui/Stepper.tsx");
const { loadSealedDetail } = await import("../lib/catalog.ts");
const { orderLines } = await import("../lib/checkout.ts");
const { sitePack } = await import("../lib/site-pages.ts");

const { item } = await loadSealedDetail(BOOSTER);
const pack = sitePack(KIT);

/** Roda um componente sem navegador: guarda os estados dele e devolve o desenho mais novo. */
function rodar(Componente, props, contexto) {
  const interno = React.__CLIENT_INTERNALS_DO_NOT_USE_OR_WARN_USERS_THEY_CANNOT_UPGRADE;
  const estados = [];
  return () => {
    let i = 0;
    const antes = interno.H;
    interno.H = {
      useState: (inicial) => {
        const n = i++;
        if (!(n in estados)) {
          estados[n] = typeof inicial === "function" ? inicial() : inicial;
        }
        return [estados[n], (v) => { estados[n] = typeof v === "function" ? v(estados[n]) : v; }];
      },
      useRef: (inicial) => (estados[i] ??= { current: inicial }, estados[i++]),
      useEffect: () => {},
      useMemo: (f) => f(),
      useCallback: (f) => f,
      useContext: () => contexto(),
    };
    try {
      return Componente(props);
    } finally {
      interno.H = antes;
    }
  };
}
const todos = (no, lista = []) => {
  for (const filho of [no].flat(Infinity)) {
    if (filho?.props) {
      lista.push(filho);
      todos(filho.props.children, lista);
    }
  }
  return lista;
};

/** A página aberta com este estoque de boosters e o carrinho vazio. */
function abrir(stockLeft, kit = pack) {
  guardado.clear();
  globalThis.__ida = [];
  const loja = rodar(CartProvider, { children: null });
  const carrinho = () => loja().props.value;
  const pagina = rodar(
    SealedDetailView,
    { item: { ...item, stockLeft }, ...(kit ? { title: kit.name, pack: { units: kit.units, slug: kit.slug } } : {}) },
    carrinho,
  );
  const achar = (f) => todos(pagina()).find(f);
  const contador = () => achar((n) => n.type === Stepper).props;
  const mais = () => todos(Stepper(contador())).find((n) => n.props["aria-label"] === "Aumentar quantidade").props;
  return {
    carrinho,
    contador,
    mais,
    tocar: (rotulo) => achar((n) => n.props["aria-label"] === rotulo).props.onClick(),
  };
}

test("1 kit põe 6 boosters no carrinho e no pedido; 2 kits, 12", () => {
  for (const botao of ["Adicionar ao carrinho", "Comprar agora e ir para o checkout"]) {
    for (const [kits, boosters] of [[1, 6], [2, 12]]) {
      const p = abrir(542);
      while (p.contador().value < kits) {
        p.mais().onClick();
      }
      p.tocar(botao);
      const { lines, total } = p.carrinho();
      assert.deepEqual(lines.map((l) => [l.sku, l.qty]), [[item.sku, boosters]], botao);
      assert.equal(total, item.price * boosters);
      // O que o checkout manda ao servidor: o SKU do booster, uma linha só, com o preço de 1 booster.
      assert.deepEqual(orderLines(lines), [{ sku: item.sku, qty: boosters, unitCents: item.price, cardCents: item.cardPrice }]);
      assert.deepEqual(globalThis.__ida, botao.startsWith("Comprar") ? ["/checkout"] : []);
    }
  }
  // O checkout usa essa mesma conta no pedido que envia.
  const checkout = readFileSync(new URL("../components/checkout/CheckoutView.tsx", import.meta.url), "utf8");
  assert.match(checkout, /const payloadLines = useMemo\(\(\) => orderLines\(lines\), \[lines\]\);/);
});

test("o booster avulso segue 1 para 1", () => {
  const p = abrir(542, null);
  p.mais().onClick();
  p.tocar("Adicionar ao carrinho");
  assert.deepEqual(orderLines(p.carrinho().lines).map((l) => [l.sku, l.qty]), [[item.sku, 2]]);
});

test("o contador para no menor entre o estoque em kits e o que cabe na linha do carrinho", () => {
  for (const [estoque, kits] of [[6, 1], [11, 1], [12, 2], [96, 16], [102, 16], [542, 16]]) {
    const p = abrir(estoque);
    for (let toques = 0; toques < 120 && !p.mais().disabled; toques += 1) {
      p.mais().onClick();
    }
    assert.equal(p.contador().value, kits, String(estoque));
    assert.equal(p.mais().disabled, true, String(estoque));
    // O máximo do contador entra inteiro: 16 kits são 96 boosters no carrinho e no pedido.
    p.tocar("Adicionar ao carrinho");
    assert.deepEqual(orderLines(p.carrinho().lines).map((l) => l.qty), [kits * 6], String(estoque));
  }
});

test("o booster avulso segue com o contador até 99", () => {
  const p = abrir(542, null);
  assert.equal(p.contador().max, 99);
  assert.equal(abrir(60, null).contador().max, 60);
});

const tela = (props) => {
  const html = renderToStaticMarkup(
    React.createElement(CartProvider, null, React.createElement(SealedDetailView, { item: { ...item, ...props.item }, ...(props.kit ? { title: pack.name, pack: { units: pack.units, slug: pack.slug } } : {}) })),
  );
  return {
    linha: html.match(/>(RESTAM? [^<]+)</)?.[1],
    barra: html.includes("repeating-linear-gradient(90deg,#F6559B"),
    esgotado: html.includes("ESGOTADO"),
  };
};

test("G686: na página do kit o estoque é em kits", () => {
  const kit = (stockLeft) => tela({ kit: true, item: { stockLeft, stockTotal: stockLeft } });
  assert.deepEqual(kit(542), { linha: "RESTAM 90 KITS", barra: false, esgotado: false });
  assert.deepEqual(kit(12), { linha: "RESTAM 2 KITS", barra: false, esgotado: false });
  assert.deepEqual(kit(11), { linha: "RESTA 1 KIT", barra: false, esgotado: false });
  assert.deepEqual(kit(5), { linha: undefined, barra: false, esgotado: true });
});

test("G686: com parte vendida, o kit não mostra o total nem a barra; o booster segue igual", () => {
  const parte = { stockLeft: 542, stockTotal: 600 };
  assert.deepEqual(tela({ kit: true, item: parte }), { linha: "RESTAM 90 KITS", barra: false, esgotado: false });
  assert.deepEqual(tela({ item: parte }), { linha: "RESTAM 542 DE 600 BOOSTERS", barra: true, esgotado: false });
  assert.deepEqual(tela({ item: { stockLeft: 542, stockTotal: 542 } }), { linha: "RESTAM 542 BOOSTERS", barra: false, esgotado: false });
});
