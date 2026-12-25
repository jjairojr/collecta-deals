import "./hooks.mjs";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { registerHooks } from "node:module";
import { fileURLToPath } from "node:url";
import test from "node:test";
import ts from "typescript";

// G1106 (Explorer, E462b): 6 boosters avulsos custam mais que Kit 5 + 1, e nada avisa.
// (1) No carrinho, quando os avulsos do booster da oferta já somam um kit, a sugestão troca
// pelo maior kit que cabe e mostra a economia com os preços que já existem. Com menos que o
// menor kit, segue a sugestão de antes. (2) Na página, o link ?kit=6 (sem Kit 6) abre com 6
// no seletor, e a barra do celular mostra a conta e o total dos 6, não o preço de 1.
// Preço, kit e desconto não mudam. Só dado inventado, sem rede.

const FAKE_REACT = `
  export function useRef(v) { return { current: v ?? null }; }
  export function useEffect() {}
`;
const FAKE_CART = `export function useCart() { return globalThis.__g1106cart; }`;
const FAKE_ANALYTICS = `
  const ev = (name) => (...args) => globalThis.__g1106ev.push([name, ...args]);
  export const cartLineItem = (l) => ({ sku: l.sku, qty: l.qty, price: l.price });
  export const trackAddToCart = ev("add_to_cart");
  export const trackRemoveFromCart = ev("remove_from_cart");
  export const trackViewItemList = ev("view_item_list");
`;
const data = (src) => `data:text/javascript,${encodeURIComponent(src)}`;
registerHooks({
  resolve(spec, ctx, next) {
    if (ctx.parentURL?.endsWith("/components/cart/CartKitOffer.tsx")) {
      if (spec === "react") return { url: data(FAKE_REACT), shortCircuit: true };
      if (spec === "@/lib/cart") return { url: data(FAKE_CART), shortCircuit: true };
      if (spec === "@/lib/analytics") return { url: data(FAKE_ANALYTICS), shortCircuit: true };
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

const offers = await import("../lib/offers.ts");
const { pickBoosterKit } = offers;
const boosterKitSwap = (...args) => offers.boosterKitSwap(...args);
const { addLine, addedUnits, lineCap, lineKey } = await import("../lib/cart-add.ts");
const { kitToCartLine, sealedToCartLine } = await import("../lib/cart-lines.ts");
const { brl } = await import("../lib/format.ts");
const { kitFromSearch, kitLinkPick } = await import("../lib/stock.ts");
const { default: CartKitOffer } = await import("../components/cart/CartKitOffer.tsx");
const { default: BuyBar } = await import("../components/product/BuyBar.tsx");
const { renderToStaticMarkup } = await import("react-dom/server");
const { createElement } = await import("react");
const read = (p) => readFileSync(new URL(`../${p}`, import.meta.url), "utf8");
const esc = (s) => s.replace(/&/g, "&amp;");

// Booster inventado, com os kits de hoje (2, 3, 5 e 10) e sem Kit 6.
const UNIT = 7490;
const KITS = [
  { sku: "B30-K2", units: 2, price: 13980, cardPrice: 15380 },
  { sku: "B30-K3", units: 3, price: 20370, cardPrice: 22410 },
  { sku: "B30-K5", units: 5, price: 31450, cardPrice: 34600 },
  { sku: "B30-K10", units: 10, price: 59900, cardPrice: 65890 },
];
const booster = (over = {}) => ({
  kind: "sealed",
  slug: "booster-30-anos-jp",
  sku: "B30",
  name: "Booster coleção de 30 Anos Japonês",
  set: "30 Anos",
  meta: "Japonês",
  price: UNIT,
  cardPrice: 8240,
  qty: 200,
  kits: KITS,
  ...over,
});
const offerFor = (item) => pickBoosterKit([item]);
const loose = (item, qty) => ({ ...sealedToCartLine(item, item.qty), qty });
const total = (lines) => lines.reduce((s, l) => s + l.price * l.qty, 0);

// O carrinho de mentira usa as mesmas contas do carrinho de verdade (lib/cart-add).
function fakeCart(lines) {
  const cart = {
    lines,
    add(line, qty = 1) {
      const before = cart.lines;
      cart.lines = addLine(before, line, qty);
      return addedUnits(before, line, qty);
    },
    setQty(line, qty) {
      const key = lineKey(line);
      const capped = Math.min(qty, lineCap(line.stock));
      cart.lines = capped <= 0 ? cart.lines.filter((l) => lineKey(l) !== key) : cart.lines.map((l) => (lineKey(l) === key ? { ...l, qty: capped } : l));
    },
  };
  return cart;
}
function view(offer, cart) {
  globalThis.__g1106cart = cart;
  globalThis.__g1106ev = [];
  const el = CartKitOffer({ offer });
  return { el, html: el ? renderToStaticMarkup(el) : "", button: el ? findButton(el) : null };
}
function findButton(el) {
  if (!el || typeof el !== "object") return null;
  if (el.type === "button") return el;
  for (const c of [].concat(el.props?.children ?? [])) {
    const b = findButton(c);
    if (b) return b;
  }
  return null;
}

test("G1106 troca: o maior kit que cabe nos avulsos, com a economia do carrinho", () => {
  const item = booster();
  const offer = offerFor(item);
  assert.equal(offer.kit.sku, "B30-K2", "a oferta de antes segue sendo o kit mais barato");
  const casos = [
    [1, undefined],
    [2, ["B30-K2", 2 * UNIT - 13980]],
    [4, ["B30-K3", 3 * UNIT - 20370]],
    [5, ["B30-K5", 5 * UNIT - 31450]],
    [6, ["B30-K5", 6000]],
    [9, ["B30-K5", 6000]],
    [10, ["B30-K10", 10 * UNIT - 59900]],
    [11, ["B30-K10", 15000]],
  ];
  for (const [n, esperado] of casos) {
    const swap = boosterKitSwap(offer, [loose(item, n)]);
    assert.deepEqual(swap && [swap.kit.sku, swap.saving], esperado, `${n} avulsos`);
  }
  // 6 avulsos: R$ 449,40; Kit 5 + 1: R$ 389,40; a economia mostrada é a diferença, R$ 60,00.
  assert.equal(6 * UNIT, 44940);
  assert.equal(31450 + UNIT, 38940);
});

test("G1106 troca: estoque, kit no limite, kit sem economia e outro produto", () => {
  // Estoque de 8: o Kit 10 não fecha, fica o Kit 5.
  const pouco = booster({ qty: 8 });
  assert.equal(boosterKitSwap(offerFor(pouco), [loose(pouco, 11)]).kit.sku, "B30-K5");
  // O Kit 5 já no carrinho no limite do estoque (200 / 5 = 40): cai para o Kit 3.
  const item = booster();
  const kit5 = { ...sealedToCartLine(item, 40), sku: "B30-K5", price: 31450, qty: 40 };
  assert.equal(boosterKitSwap(offerFor(item), [loose(item, 6), kit5]).kit.sku, "B30-K3");
  // Kit que não sai mais barato que os avulsos não entra.
  const caro = booster({ kits: KITS.map((k) => (k.units === 5 ? { ...k, price: 5 * UNIT } : k)) });
  assert.equal(boosterKitSwap(offerFor(caro), [loose(caro, 6)]).kit.sku, "B30-K3");
  // A conta usa o preço da linha do carrinho.
  const linha = { ...loose(item, 6), price: 7000 };
  assert.equal(boosterKitSwap(offerFor(item), [linha]).saving, 5 * 7000 - 31450);
  // Sem oferta, sem avulso desse booster, ou avulso de outro produto: nada.
  assert.equal(boosterKitSwap(undefined, [loose(item, 6)]), undefined);
  assert.equal(boosterKitSwap(offerFor(item), []), undefined);
  const outro = booster({ slug: "outro", sku: "OUTRO" });
  assert.equal(boosterKitSwap(offerFor(item), [loose(outro, 6)]), undefined);
});

test("G1106 carrinho com 1 avulso: a sugestão de antes (somar o Kit 2)", () => {
  const item = booster();
  const { html, button } = view(offerFor(item), fakeCart([loose(item, 1)]));
  assert.match(html, /\+ ADD/);
  assert.ok(html.includes(esc(`${brl(13980)} no Pix · ${brl(6990)} cada (avulso ${brl(UNIT)})`)));
  assert.equal(button.props["aria-label"], `Adicionar ${item.name} Kit 2 un ao carrinho`);
  assert.doesNotMatch(html, /TROCAR|economiza/);
});

for (const [n, sku, units, depois] of [
  [5, "B30-K5", 5, 0],
  [6, "B30-K5", 5, 1],
  [11, "B30-K10", 10, 1],
]) {
  test(`G1106 carrinho com ${n} avulsos: troca pelo Kit ${units}, e o total cai o que a caixa diz`, () => {
    const item = booster();
    const offer = offerFor(item);
    const cart = fakeCart([loose(item, n)]);
    const kit = KITS.find((k) => k.sku === sku);
    const saving = units * UNIT - kit.price;
    const { html, button } = view(offer, cart);
    assert.ok(html.includes(`Kit ${units} un`), html);
    assert.ok(
      html.includes(esc(`Kit com ${units} unidades: sai a ${brl(Math.round(kit.price / units))} cada e você economiza ${brl(saving)}.`)),
      html,
    );
    assert.match(html, />TROCAR</);
    assert.doesNotMatch(html, /\+ ADD|Kit 2 un/);
    assert.equal(button.props["aria-label"], `Trocar ${units} unidades avulsas por ${item.name} Kit ${units} un`);

    const antes = total(cart.lines);
    button.props.onClick();
    button.props.onClick(); // dois toques seguidos trocam uma vez
    const kitLine = cart.lines.find((l) => l.sku === sku);
    const avulso = cart.lines.find((l) => l.sku === item.sku);
    assert.equal(kitLine.qty, 1);
    assert.equal(kitLine.price, kit.price);
    assert.equal(avulso?.qty ?? 0, depois);
    assert.equal(antes - total(cart.lines), saving, "a economia da caixa é a do carrinho");
    assert.equal(cart.lines.reduce((s, l) => s + (l.sku === sku ? units : 1) * l.qty, 0), n, "as mesmas unidades");
    assert.deepEqual(
      globalThis.__g1106ev.map((e) => e[0]),
      ["add_to_cart", "remove_from_cart"],
    );
    assert.equal(globalThis.__g1106ev[1][1].qty, units);

    // Depois da troca não sobra sugestão: nem outra troca, nem somar o Kit 2.
    assert.equal(view(offer, cart).el, null);
  });
}

test("G1106 carrinho: kit que não entra não tira os avulsos", () => {
  const item = booster();
  const cart = fakeCart([loose(item, 6)]);
  cart.add = () => 0;
  const { button } = view(offerFor(item), cart);
  button.props.onClick();
  assert.deepEqual(cart.lines, [loose(item, 6)]);
  assert.deepEqual(globalThis.__g1106ev, []);
});

test("G1106 carrinho: com um kit do booster já no carrinho e sem avulsos que somem outro, nada", () => {
  const item = booster();
  const kit5 = { ...sealedToCartLine(item, 40), sku: "B30-K5", price: 31450, qty: 1 };
  assert.equal(view(offerFor(item), fakeCart([kit5, loose(item, 1)])).el, null);
  // Sem nada no carrinho, nada, como antes.
  assert.equal(view(offerFor(item), fakeCart([])).el, null);
});

test("G1106 carrinho: com um Kit 2 antes e 5 avulsos depois, troca os 5 pelo Kit 5 e o Kit 2 fica", () => {
  const item = booster();
  const offer = offerFor(item);
  const kit2 = { ...kitToCartLine(item, KITS[0], item.qty), qty: 1 };
  const cart = fakeCart([kit2, loose(item, 5)]);
  const { html, button } = view(offer, cart);
  assert.match(html, />TROCAR</);
  assert.ok(html.includes("Kit 5 un"), html);
  const antes = total(cart.lines);
  button.props.onClick();
  assert.equal(cart.lines.find((l) => l.sku === "B30-K2")?.qty, 1);
  assert.equal(cart.lines.find((l) => l.sku === "B30-K5")?.qty, 1);
  assert.equal(cart.lines.find((l) => l.sku === item.sku), undefined);
  assert.equal(antes - total(cart.lines), 5 * UNIT - 31450);
});

// (2) A barra do celular na página do selado.
const pagina = read("components/product/SealedDetailView.tsx");
const barra = pagina.match(/<BuyBar[\s\S]*?<\/BuyBar>/g)[1];
function prop(fonte, nome) {
  const inicio = fonte.indexOf(`${nome}={`);
  assert.ok(inicio >= 0, nome);
  let fundo = 0;
  for (let i = inicio + nome.length + 1; i < fonte.length; i++) {
    if (fonte[i] === "{") fundo++;
    if (fonte[i] === "}" && --fundo === 0) return fonte.slice(inicio + nome.length + 2, i);
  }
  throw new Error(nome);
}
const countExpr = pagina.match(/const barCount = ([^;]+);/)?.[1];
const barProps = new Function(
  "qty", "price", "brl", "christmasMail", "preorder", "kit", "barTitle", "item",
  `const barCount = (${countExpr}); return { title: (${prop(barra, "title")}), price: (${prop(barra, "price")}) };`,
);
const bar = ({ qty, kit, barTitle }) => {
  const item = booster();
  const price = kit ? kit.price : item.price;
  return barProps(qty, price, brl, false, false, kit, barTitle, item);
};
const pinta = (p) => renderToStaticMarkup(createElement(BuyBar, { ...p, priceNote: "no Pix" }, createElement("button", null, "ADICIONAR")));

test("G1106 link ?kit=6 sem Kit 6: 6 no seletor e a barra com a conta e o total dos 6", () => {
  const item = booster();
  const picked = kitLinkPick(kitFromSearch("?kit=6"), { ...item, stockLeft: item.qty });
  assert.deepEqual(picked, { qty: 6 });
  const p = bar({ qty: picked.qty });
  assert.deepEqual(p, { title: `6 × ${brl(UNIT)}`, price: brl(44940) });
  const html = pinta(p);
  assert.ok(html.includes(esc(`6 × ${brl(UNIT)}`)));
  assert.ok(html.includes(`<strong class="text-[18px]">${brl(44940)}</strong>`));
  assert.ok(!html.includes(`>${brl(UNIT)}</strong>`));
});

test("G1106 barra: com 1 fica igual; com 5 e 11 avulsos e com 2 kits, o total da quantidade", () => {
  const item = booster();
  assert.deepEqual(bar({ qty: 1 }), { title: item.name, price: brl(UNIT) });
  assert.deepEqual(bar({ qty: 1, barTitle: "O preço é de 1 lata" }), { title: "O preço é de 1 lata", price: brl(UNIT) });
  assert.deepEqual(bar({ qty: 5 }), { title: `5 × ${brl(UNIT)}`, price: brl(5 * UNIT) });
  assert.deepEqual(bar({ qty: 11 }), { title: `11 × ${brl(UNIT)}`, price: brl(11 * UNIT) });
  const kit5 = KITS[2];
  assert.deepEqual(bar({ qty: 1, kit: kit5 }), { title: "Kit 5 unidades", price: brl(31450) });
  assert.deepEqual(bar({ qty: 2, kit: kit5 }), { title: `2 × ${brl(31450)}`, price: brl(62900) });
});

test("G1106 sem texto novo de promoção nem Kit 6", () => {
  const offer = read("components/cart/CartKitOffer.tsx");
  assert.doesNotMatch(offer + read("lib/offers.ts"), /Kit 6|kit6|units: 6/i);
  // A frase da economia é a mesma da página do kit.
  assert.match(pagina, /Kit com \{kit\.units\} unidades: sai a\{" "\}/);
  assert.match(offer, /Kit com \{kit\.units\} unidades: sai a \{brl\(each\)\} cada e você economiza \{brl\(swap\.saving\)\}\./);
  assert.equal((offer.match(/LEVE MAIS, PAGUE MENOS/g) ?? []).length, 1);
});
