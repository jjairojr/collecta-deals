import "./hooks.mjs";
import test from "node:test";
import assert from "node:assert/strict";
import { registerHooks } from "node:module";
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import ts from "typescript";

// Lote 222, prova pedida pelo CEO em 15/12: na carta, três caminhos põem o mesmo item no
// carrinho (ADICIONAR, COMPRAR AGORA e a barra de baixo), e cada um confere o estoque antes.
// Aqui a página e o carrinho rodam de verdade: o teste toca nos botões, segura cada
// conferência e as solta nas duas ordens. Nada sai para a rede.
process.env.NEXT_PUBLIC_GA_ID = "G-TESTE";
const guardado = new Map();
globalThis.localStorage = {
  getItem: (k) => guardado.get(k) ?? null,
  setItem: (k, v) => guardado.set(k, String(v)),
  removeItem: (k) => guardado.delete(k),
};
globalThis.sessionStorage = globalThis.localStorage;
globalThis.IntersectionObserver = class {
  constructor(avisa) { this.avisa = avisa; }
  observe() { this.avisa([{ intersectionRatio: 0 }]); } // o botão da página está fora da tela: a barra aparece
  disconnect() {}
};
globalThis.__ida = [];

const NAVIGATION = `data:text/javascript,${encodeURIComponent(
  "export const useRouter = () => ({ push: (to) => globalThis.__ida.push(to), refresh() {} }); export const usePathname = () => '/';",
)}`;
const VAZIO = "data:text/javascript,export default () => null; export const getImageProps = (props) => ({ props });";
const TROCA = { "next/navigation": NAVIGATION, "next/link": VAZIO, "next/image": VAZIO };
registerHooks({
  resolve: (spec, ctx, next) => (TROCA[spec] ? { url: TROCA[spec], shortCircuit: true } : next(spec, ctx)),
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
const { CartProvider } = await import("../lib/cart.tsx");
const { default: SingleDetailView } = await import("../components/product/SingleDetailView.tsx");
const { default: Stepper } = await import("../components/ui/Stepper.tsx");
const { tapBootScript } = await import("../lib/first-tap.ts");

const carta = {
  slug: "carta-teste", sku: "single|onepiece|teste|001|||nm", game: "onepiece", gameLabel: "One Piece", name: "Carta Teste",
  set: "OP01", number: "001", condition: "NM", price: 1000, cardPrice: 1100, qty: 5, seller: { name: "Collecta" }, offers: [], priceHistory: [],
};

/** Roda um componente sem navegador: guarda os estados e devolve o desenho mais novo. */
function rodar(Componente, props, contexto, efeitos) {
  const interno = React.__CLIENT_INTERNALS_DO_NOT_USE_OR_WARN_USERS_THEY_CANNOT_UPGRADE;
  const guarda = [];
  return () => {
    let i = 0;
    const antes = interno.H;
    const fila = [];
    interno.H = {
      useState: (inicial) => {
        const n = i++;
        if (!(n in guarda)) {
          guarda[n] = typeof inicial === "function" ? inicial() : inicial;
        }
        return [guarda[n], (v) => { guarda[n] = typeof v === "function" ? v(guarda[n]) : v; }];
      },
      useRef: (inicial) => (guarda[i] ??= { current: inicial }, guarda[i++]),
      useEffect: (f) => void fila.push(f),
      useMemo: (f) => f(),
      useCallback: (f) => f,
      useContext: () => contexto(),
    };
    try {
      const desenho = Componente(props);
      for (const no of todos(desenho)) {
        if (no.props.ref) {
          no.props.ref.current = { setAttribute() {}, removeAttribute() {} };
        }
      }
      if (efeitos) {
        fila.forEach((f) => f());
      }
      return desenho;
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

const passa = () => new Promise((ok) => setTimeout(ok, 0));

/** A carta aberta e pronta, com o carrinho vazio e 5 em estoque. */
function abrir() {
  guardado.clear();
  globalThis.__ida = [];
  const ouve = {};
  const escuta = { addEventListener: (nome, f) => (ouve[nome] = f), removeEventListener() {} };
  globalThis.window = { gtag() {}, dataLayer: [], document: escuta, location: { pathname: "/" }, ...escuta };
  new Function("window", tapBootScript())(window);
  const conferencias = [];
  globalThis.fetch = () =>
    new Promise((ok) => conferencias.push(() => ok(Response.json({ stock: { [carta.sku]: 5 } }))));
  const loja = rodar(CartProvider, { children: null }, null, false);
  const carrinho = () => loja().props.value;
  const pagina = rodar(SingleDetailView, { item: carta }, carrinho, true);
  pagina();
  const achar = (f) => {
    const no = todos(pagina()).find(f);
    assert.ok(no, "o botão está na página");
    return no;
  };
  const clique = (no, compra) => {
    const alvo = { getAttribute: () => compra, setAttribute() {}, removeAttribute() {}, closest: (sel) => (sel !== "[data-compra]" || compra ? alvo : null) };
    ouve.click({ target: alvo });
    no.props.onClick();
  };
  const daPagina = (compra) => () => clique(achar((n) => n.props["data-compra"] === compra), compra);
  return {
    ADICIONAR: daPagina("adicionar"),
    COMPRAR: daPagina("comprar"),
    BARRA: () => clique(achar((n) => n.props["aria-label"] === "Adicionar ao carrinho")),
    MAIS: () => clique(todos(Stepper(achar((n) => n.type === Stepper).props)).find((n) => n.props["aria-label"] === "Aumentar quantidade")),
    /** Responde a conferência de número n, na ordem em que os toques a pediram. */
    responde: async (n) => {
      conferencias[n]();
      await passa();
      await passa();
    },
    conferencias,
    unidades: () => carrinho().lines.reduce((soma, l) => soma + l.qty, 0),
    medido: () => window.dataLayer.filter((m) => m[1] === "add_to_cart").reduce((soma, m) => soma + m[2].items[0].quantity, 0),
  };
}

const CASOS = [
  ["ADICIONAR, +, ADICIONAR", ["ADICIONAR", "MAIS", "ADICIONAR"], 2],
  ["ADICIONAR da página e o da barra", ["ADICIONAR", "BARRA"], 1],
  ["ADICIONAR, +, COMPRAR AGORA", ["ADICIONAR", "MAIS", "COMPRAR"], 2],
  ["ADICIONAR da barra e COMPRAR AGORA", ["BARRA", "COMPRAR"], 1],
  ["ADICIONAR da barra e o da página", ["BARRA", "ADICIONAR"], 1],
];

for (const [nome, toques, pede] of CASOS) {
  test(`o item não entra duas vezes: ${nome}`, async () => {
    for (const ordem of [[0, 1], [1, 0]]) {
      const p = abrir();
      toques.forEach((t) => p[t]());
      assert.equal(p.conferencias.length, 2, "os dois toques conferem o estoque");
      for (const n of ordem) {
        await p.responde(n);
      }
      const quando = ordem[0] === 0 ? "primeira resposta antes" : "segunda resposta antes";
      assert.equal(p.unidades(), pede, quando);
      assert.equal(p.medido(), pede, `GA4, ${quando}`);
      assert.deepEqual(globalThis.__ida, toques.includes("COMPRAR") ? ["/checkout"] : [], quando);
    }
  });
}

test("um toque depois do outro acabar soma, como sempre", async () => {
  const p = abrir();
  p.ADICIONAR();
  await p.responde(0);
  p.BARRA();
  await p.responde(1);
  p.ADICIONAR();
  await p.responde(2);
  assert.equal(p.unidades(), 3);
  assert.equal(p.medido(), 3);
});

test("mexer no + durante a conferência não perde nem muda o toque dado", async () => {
  const p = abrir();
  p.ADICIONAR();
  p.MAIS();
  await p.responde(0);
  assert.equal(p.unidades(), 1);
});
