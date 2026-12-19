import "./hooks.mjs";
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { registerHooks } from "node:module";
import { fileURLToPath } from "node:url";
import ts from "typescript";

// Lote 245 (G761 e G763): quem abre ou recarrega o checkout com o carrinho cheio não vê "Nada
// para pagar" antes de o carrinho guardado ser lido; o /carrinho não fica em branco; e o
// FINALIZAR mostra que recebeu o toque. As telas são desenhadas de verdade; o carrinho, a leitura
// e a troca de página vêm daqui.
const de = globalThis.lote245 = { lines: [], lida: false, abrindo: false, endereco: "" };
const faz = (fonte) => ({ url: `data:text/javascript,${encodeURIComponent(fonte)}`, shortCircuit: true });
registerHooks({
  resolve(spec, ctx, next) {
    if (spec === "next/link") {
      return faz(`import { createElement } from "react";
        export default ({ href, children, prefetch, ...p }) => createElement("a", { href, ...p }, children);
        export const useLinkStatus = () => ({ pending: globalThis.lote245.abrindo });`.replace('"react"', JSON.stringify(import.meta.resolve("react"))));
    }
    if (spec === "next/image") {
      return faz("export default () => null");
    }
    if (spec === "next/navigation") {
      return faz(`export const useSearchParams = () => new URLSearchParams(globalThis.lote245.endereco);
        export const useRouter = () => ({ replace() {}, push() {} }); export const usePathname = () => "/";`);
    }
    if (spec === "@/lib/cart") {
      return faz(`const n = () => {}; export const useCart = () => { const { lines } = globalThis.lote245;
        return { lines, soldOut: globalThis.lote245.soldOut ?? [], count: lines.reduce((s, l) => s + l.qty, 0), total: lines.reduce((s, l) => s + l.price * l.qty, 0), lastAdded: null,
          add: n, ensure: n, setQty: n, remove: n, clear: n, settle: n, reprice: n, cap: n }; };`);
    }
    if (spec === "@/lib/cart-read") {
      return faz("export const useCartRead = () => globalThis.lote245.lida;");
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
const { default: CheckoutView } = await import("../components/checkout/CheckoutView.tsx");
const { AccountProvider } = await import("../lib/account.tsx");
const desenha = (tela, props) => renderToStaticMarkup(h(AccountProvider, null, h(tela, props)));
const le = (f) => readFileSync(new URL(`../${f}`, import.meta.url), "utf8");

const item = { slug: "booster-de-teste", sku: "sealed|pokemon|booster de teste|||", kind: "sealed", name: "Booster de teste", meta: "Pokémon", seller: "collecta", price: 1000, cardPrice: 1100, qty: 1, stock: 20 };
const carrinho = (estado) => {
  Object.assign(de, { lines: [], soldOut: [], lida: false, abrindo: false, endereco: "" }, estado);
  return desenha(CartView, { freeShippingMinBRL: 300, boosterDeal: null });
};
const checkout = (estado) => {
  Object.assign(de, { lines: [], soldOut: [], lida: false, abrindo: false, endereco: "" }, estado);
  return desenha(CheckoutView, { freeShippingMinBRL: 300 });
};
const ESPERA = /role="status"[^>]*>CARREGANDO SEU CARRINHO\.\.\./;
const VAZIO = /nada para pagar|seu carrinho est[aá] vazio|carrinho vazio/i;

test("antes de ler o guardado, checkout e carrinho esperam; nenhum diz que está vazio", () => {
  for (const tela of [checkout({}), carrinho({})]) {
    assert.match(tela, ESPERA);
    assert.doesNotMatch(tela, VAZIO);
  }
});

test("lido e vazio de verdade: a tela de hoje", () => {
  for (const tela of [checkout({ lida: true }), carrinho({ lida: true })]) {
    assert.match(tela, VAZIO);
    assert.doesNotMatch(tela, ESPERA);
  }
});

test("lido com itens: o checkout e o carrinho de hoje, sem espera", () => {
  for (const tela of [checkout({ lida: true, lines: [item] }), carrinho({ lida: true, lines: [item] })]) {
    assert.doesNotMatch(tela, ESPERA);
    assert.doesNotMatch(tela, VAZIO);
    assert.match(tela, /Booster de teste|Entrega/);
  }
});

test("chegada pelo app ou por link: espera o carrinho de lá, sem mostrar vazio nem o carrinho velho", () => {
  for (const endereco of ["origem=app", "origem=link"]) {
    for (const velho of [{ lines: [] }, { lines: [item] }, { lines: [], soldOut: [item] }]) {
      const tela = carrinho({ lida: true, ...velho, endereco });
      assert.match(tela, ESPERA);
      assert.doesNotMatch(tela, VAZIO);
      assert.doesNotMatch(tela, /Booster de teste/);
    }
  }
  // Código vencido: nada vem de lá, o carrinho deste navegador fica à vista como hoje.
  assert.match(carrinho({ lida: true, lines: [item], endereco: "origem=app&erro=1" }), /Booster de teste/);
  // Chegou, veio vazio ou falhou: a espera acaba nos três casos.
  assert.match(le("components/cart/CartView.tsx"), /\.finally\(\(\) => \{\s*setImporting\(false\);/);
});

test("a leitura não depende do armazenamento: bloqueado, a espera acaba do mesmo jeito", () => {
  const fonte = le("lib/cart-read.tsx");
  assert.match(fonte, /useEffect\(\(\) => setRead\(true\), \[\]\)/);
  assert.doesNotMatch(fonte, /localStorage|cartStorage/);
  // Em volta do CartProvider, no mesmo desenho que traz os itens.
  assert.match(le("app/layout.tsx"), /<CartReadProvider>\s*<CartProvider>[\s\S]*<\/CartProvider>\s*<\/CartReadProvider>/);
});

test("/carrinho aberto direto: a mesma espera no lugar do branco, antes do código da loja", () => {
  assert.match(le("app/carrinho/page.tsx"), /<Suspense\s+fallback=\{\s*<Container narrow className="py-16">\s*<CartWaiting \/>/);
});

test("FINALIZAR: os dois botões mostram que receberam o toque, e voltam ao normal", () => {
  const botoes = (tela) => tela.match(/<a href="\/checkout"[\s\S]*?<\/a>/g);
  const parado = botoes(carrinho({ lida: true, lines: [item] }));
  const abrindo = botoes(carrinho({ lida: true, lines: [item], abrindo: true }));
  assert.equal(parado.length, 2);
  assert.equal(abrindo.length, 2);
  for (const b of parado) {
    assert.doesNotMatch(b, /ABRINDO|Abrindo/);
  }
  for (const b of abrindo) {
    assert.match(b, /^<a [^>]*class="relative /, "o aviso cobre o botão, sem mudar o tamanho");
    assert.match(b, /role="status"[^>]*>Abrindo o checkout</);
    assert.match(b, /absolute inset-0[\s\S]*ABRINDO\.\.\./);
    assert.match(b, /FINALIZAR( COMPRA)?<\/a>$/, "o nome do botão continua lá");
  }
});

test("segundo toque com o checkout abrindo: não conta evento nem abre de novo", () => {
  const fonte = le("components/cart/CartView.tsx").match(/const startCheckout = \(e: MouseEvent\) => (\{[\s\S]*?\n  \});/)[1];
  const roda = new Function("e", "opening", "trackBeginCheckout", "lines", "total", fonte.slice(1, -1));
  const vez = (aberto) => {
    const r = { parou: 0, eventos: 0 };
    roda({ preventDefault: () => r.parou++ }, { current: aberto }, () => r.eventos++, [item], 1000);
    return r;
  };
  assert.deepEqual(vez(false), { parou: 0, eventos: 1 }, "o primeiro toque segue como hoje");
  assert.deepEqual(vez(true), { parou: 1, eventos: 0 });
  // Voltou, ou a troca de página não aconteceu: solta a trava.
  assert.match(le("components/cart/OpeningCheckout.tsx"), /opening\.current = true;\s*return \(\) => \{\s*opening\.current = false;/);
});
