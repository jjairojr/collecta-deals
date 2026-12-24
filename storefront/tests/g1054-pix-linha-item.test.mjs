import "./hooks.mjs";
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { registerHooks } from "node:module";
import { fileURLToPath } from "node:url";
import ts from "typescript";

// G1054 (design.md, "G1054"): abaixo do valor de cada item do carrinho, "no Pix", ou "Pix ou
// cartão" quando o cartão custa o mesmo (a regra do Resumo), e com 2 ou mais unidades a conta
// "· 2 × R$ 35,00". O valor grande não muda. O carrinho é desenhado de verdade, com itens inventados.
const de = (globalThis.g1054 = { lines: [] });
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
      return faz(`export const useSearchParams = () => new URLSearchParams("");
        export const useRouter = () => ({ replace() {}, push() {} }); export const usePathname = () => "/";`);
    }
    if (spec === "@/lib/cart") {
      return faz(`const n = () => {}; export const useCart = () => { const { lines } = globalThis.g1054;
        return { lines, soldOut: [], count: lines.length, total: lines.reduce((s, l) => s + l.price * l.qty, 0), lastAdded: null,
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
const { brl } = await import("../lib/format.ts");
const { default: CartView } = await import("../components/cart/CartView.tsx");
const { AccountProvider } = await import("../lib/account.tsx");

const texto = (html) => html.replace(/<!-- -->/g, "").replace(/<[^>]+>/g, "").replace(/&#x27;/g, "'").replace(/\s+/g, " ").trim();

let n = 0;
/** Item inventado. Sem cardPrice, o cartão custa o mesmo que o Pix. */
const item = (extra) => {
  n += 1;
  return { slug: `selado-inventado-${n}`, sku: `sealed|pokemon|selado inventado ${n}|||`, kind: "sealed", name: `Selado inventado ${n}`,
    meta: "Pokémon", seller: "collecta", price: 3500, qty: 1, stock: 20, ...extra };
};
const carrinho = (lines) => {
  de.lines = lines;
  return renderToStaticMarkup(h(AccountProvider, null, h(CartView, { freeShippingMinBRL: 300, boosterDeal: null })));
};
const VALOR = '<div class="font-pixel text-[13px] text-brand">';
const LINHA = '<div class="mt-1 whitespace-nowrap text-xs text-muted">';
/** O valor grande e a linha nova de cada item, na ordem do carrinho. */
const blocos = (html) =>
  [...html.matchAll(/<div class="ml-auto text-right sm:ml-0"><div class="font-pixel text-\[13px\] text-brand">([^<]*)<\/div><div class="mt-1 whitespace-nowrap text-xs text-muted">([^]*?)<\/div><\/div>/g)]
    .map((m) => ({ valor: texto(m[1]), linha: texto(m[2]) }));
const um = (l) => {
  const b = blocos(carrinho([l]));
  assert.equal(b.length, 1, "1 bloco de valor por item");
  return b[0];
};

test("G1054.1: 1 unidade com o cartão mais caro diz só \"no Pix\", sem conta", () => {
  const html = carrinho([item({ cardPrice: 3700 })]);
  assert.ok(html.includes(VALOR) && html.includes(LINHA), "classes do desenho");
  const [b] = blocos(html);
  assert.deepEqual(b, { valor: brl(3500), linha: "no Pix" });
  assert.doesNotMatch(b.linha, /×/);
});

test("G1054.2: 2 unidades com o cartão mais caro: \"no Pix · 2 × R$ 35,00\"", () => {
  assert.deepEqual(um(item({ cardPrice: 3700, qty: 2 })), { valor: brl(7000), linha: `no Pix · 2 × ${brl(3500)}` });
  assert.equal(`no Pix · 2 × ${brl(3500)}`.replace(/\s/g, " "), "no Pix · 2 × R$ 35,00");
});

test("G1054.3: cartão igual ao Pix diz \"Pix ou cartão\", como o Resumo", () => {
  assert.deepEqual(um(item({})), { valor: brl(3500), linha: "Pix ou cartão" });
  // cardPrice igual ao preço também é "o mesmo".
  assert.deepEqual(um(item({ cardPrice: 3500 })), { valor: brl(3500), linha: "Pix ou cartão" });
});

test("G1054.4: 3 unidades com cartão igual: \"Pix ou cartão · 3 × R$ …\"; a conta só com 2 ou mais", () => {
  assert.deepEqual(um(item({ qty: 3, price: 11990 })), { valor: brl(35970), linha: `Pix ou cartão · 3 × ${brl(11990)}` });
  assert.deepEqual(um(item({ qty: 10, price: 119900, cardPrice: 125900 })), { valor: brl(1199000), linha: `no Pix · 10 × ${brl(119900)}` });
  assert.doesNotMatch(um(item({ qty: 1 })).linha, /×/);
});

test("G1054.5: o valor grande e a unidade são o preço do Pix, cada item com a sua linha", () => {
  const lines = [item({ cardPrice: 3700, qty: 2 }), item({ price: 990 }), item({ price: 2500, cardPrice: 2700 })];
  const b = blocos(carrinho(lines));
  assert.deepEqual(b, [
    { valor: brl(7000), linha: `no Pix · 2 × ${brl(3500)}` },
    { valor: brl(990), linha: "Pix ou cartão" },
    { valor: brl(2500), linha: "no Pix" },
  ]);
  // Nada do preço do cartão por item: 37,00, 74,00 e 27,00 não aparecem nos blocos.
  for (const v of [3700, 7400, 2700]) {
    assert.ok(b.every((x) => !x.valor.includes(brl(v)) && !x.linha.includes(brl(v))), brl(v));
  }
});
