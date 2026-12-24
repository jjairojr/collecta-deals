import "./hooks.mjs";
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { registerHooks } from "node:module";
import { fileURLToPath } from "node:url";
import ts from "typescript";

// Lote 242, ponto do QA: quem chegava do app com a loja lenta via o carrinho velho deste navegador,
// com o FINALIZAR funcionando, e o pedido saía com os itens errados. A tela é desenhada de verdade;
// o carrinho guardado e o endereço vêm daqui.
const de = (globalThis.chegada = { lines: [], soldOut: [], endereco: "" });
const faz = (fonte) => ({ url: `data:text/javascript,${encodeURIComponent(fonte)}`, shortCircuit: true });
registerHooks({
  resolve(spec, ctx, next) {
    if (spec === "next/link") {
      return faz(`import { createElement } from ${JSON.stringify(import.meta.resolve("react"))};
        export default ({ href, children, prefetch, ...p }) => createElement("a", { href, ...p }, children);`);
    }
    if (spec === "next/image") {
      return faz("export default () => null");
    }
    if (spec === "next/navigation") {
      return faz(`export const useSearchParams = () => new URLSearchParams(globalThis.chegada.endereco);
        export const useRouter = () => ({ replace() {}, push() {} }); export const usePathname = () => "/";`);
    }
    if (spec === "@/lib/cart") {
      return faz(`const n = () => {}; export const useCart = () => { const { lines, soldOut } = globalThis.chegada;
        return { lines, soldOut, count: lines.length, total: lines.reduce((s, l) => s + l.price * l.qty, 0), lastAdded: null,
          add: n, ensure: n, setQty: n, remove: n, clear: n, settle: n, reprice: n, cap: n }; };`);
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

const { createElement: h } = await import("react");
const { renderToStaticMarkup } = await import("react-dom/server");
const { default: CartView } = await import("../components/cart/CartView.tsx");
const { AccountProvider } = await import("../lib/account.tsx");
const le = (f) => readFileSync(new URL(`../${f}`, import.meta.url), "utf8");

const item = { slug: "booster-velho", sku: "sealed|pokemon|booster velho|||", kind: "sealed", name: "Booster velho", meta: "Pokémon", seller: "collecta", price: 1000, cardPrice: 1100, qty: 1, stock: 20 };
const tela = (endereco, guardado = {}) => {
  Object.assign(de, { lines: [], soldOut: [], endereco }, guardado);
  return renderToStaticMarkup(h(AccountProvider, null, h(CartView, { freeShippingMinBRL: 300, boosterDeal: null })));
};
const ESPERA = /role="status"[^>]*>CARREGANDO SEU CARRINHO\.\.\./;

test("chegada pelo app ou pelo link: só a espera, com qualquer carrinho guardado", () => {
  for (const endereco of ["origem=app", "origem=link"]) {
    for (const guardado of [{}, { lines: [item] }, { soldOut: [item] }, { lines: [item], soldOut: [item] }]) {
      const html = tela(endereco, guardado);
      assert.match(html, ESPERA);
      assert.doesNotMatch(html, /Booster velho|Carrinho vazio|FINALIZAR|href="\/checkout"|WhatsApp/);
    }
  }
});

test("link vencido e carrinho aberto direto: a tela de hoje, sem espera", () => {
  for (const endereco of ["", "origem=app&erro=1"]) {
    assert.match(tela(endereco, { lines: [item] }), /Booster velho[\s\S]*FINALIZAR/);
    assert.match(tela(endereco), /Carrinho vazio/);
    assert.doesNotMatch(tela(endereco, { lines: [item] }), ESPERA);
  }
});

test("a espera acaba sozinha, e resposta com erro ou atrasada não troca o carrinho", async () => {
  const fonte = le("components/cart/CartView.tsx");
  const trecho = fonte.slice(fonte.indexOf("const giveUp = new AbortController();"), fonte.indexOf("}, [fromApp, fromLink, handoffFailed, clear"));
  const js = ts.transpileModule(`const chega = async () => {${trecho.replace('fetch("/api', 'return fetch("/api')}}`, {
    compilerOptions: { target: ts.ScriptTarget.ES2022 },
  }).outputText;
  const vez = async (busca, fromLink = false) => {
    const feito = [];
    const prazos = [];
    const nomes = {
      fetch: busca,
      window: { setTimeout: (f, ms) => (prazos.push(ms), setTimeout(f, 5)), clearTimeout },
      ARRIVAL_MS: 12000, LINK_EXPIRED: "link", HANDOFF_EXPIRED: "app", fromLink,
      handoffNotice: () => "chegou",
      clear: () => feito.push("limpa"),
      add: (l) => feito.push(`põe ${l.name}`),
      setNotice: (t) => feito.push(`aviso ${t}`),
      setImporting: (v) => feito.push(`espera ${v}`),
      refresh: () => {},
      router: { replace: () => {} },
    };
    await new Function(...Object.keys(nomes), `${js}; return chega();`)(...Object.values(nomes));
    assert.deepEqual(prazos, [12000]);
    return feito;
  };
  const muda = (_, { signal }) => new Promise((_, nega) => signal.addEventListener("abort", () => nega(signal.reason)));
  assert.deepEqual(await vez(async () => Response.json({ lines: [item], missing: 0 })), ["limpa", "põe Booster velho", "aviso chegou", "espera false"]);
  // Sem resposta, com erro ou fora do ar: o carrinho deste navegador fica, sempre com o aviso antes.
  for (const busca of [muda, async () => Response.json({ error: "x" }, { status: 502 }), async () => Promise.reject(new TypeError("rede"))]) {
    assert.deepEqual(await vez(busca), ["aviso app", "espera false"]);
    assert.deepEqual(await vez(busca, true), ["aviso link", "espera false"]);
  }
  // O prazo do navegador passa do prazo do servidor com a loja.
  const ms = (f, nome) => Number(le(f).match(new RegExp(`const ${nome} = ([\\d_]+);`))[1].replace("_", ""));
  assert.ok(ms("components/cart/CartView.tsx", "ARRIVAL_MS") > ms("lib/catalog.ts", "STOCK_TIMEOUT_MS") + 2000);
});

test("antes do código da loja, a mesma espera no lugar do branco", () => {
  assert.match(le("app/carrinho/page.tsx"), /<Suspense\s+fallback=\{\s*<Container narrow className="py-16">\s*<CartWaiting \/>/);
});
