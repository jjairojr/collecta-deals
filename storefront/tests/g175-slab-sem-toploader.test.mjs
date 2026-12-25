import "./hooks.mjs";
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

// G175: depois de pôr uma slab (PSA 10 etc.), o aviso não oferece o toploader, que não cabe
// nela. Carta crua segue com a oferta. Regra em review/design.md, R1 da rodada de 24/12 noite.
const { toastOffer } = await import("../lib/cart-notice.ts");
const { singleToCartLine } = await import("../lib/cart-lines.ts");

const toploader = { sku: "ACC-TOPLOADER", kind: "accessory", name: "TopLoader Rígido" };
const carta = (condition, extra = {}) => ({
  slug: `carta-${condition}`,
  sku: `SKU-${condition}`,
  name: "Charizard VSTAR",
  set: "S12A",
  number: "014",
  variant: "JP",
  condition,
  price: 65700,
  qty: 1,
  ...extra,
});
const noCarrinho = (item) => {
  const line = { ...singleToCartLine(item), qty: 1 };
  return { line, added: { key: line.sku, sku: line.sku, kind: line.kind } };
};

test("G175.1: slab PSA 10 não recebe a oferta do toploader", () => {
  const { line, added } = noCarrinho(carta("PSA 10"));
  assert.equal(line.meta, "S12A · 014 · JP · PSA 10");
  assert.equal(toastOffer(toploader, added, [line]), undefined);
});

test("G175.2: as outras notas também ficam sem oferta (BGS, CGC, SGC, TAG)", () => {
  for (const nota of ["BGS 9.5", "CGC 10", "SGC 10", "TAG 10", "psa 9"]) {
    const { line, added } = noCarrinho(carta(nota));
    assert.equal(toastOffer(toploader, added, [line]), undefined, nota);
  }
});

test("G175.3: carta crua segue recebendo a oferta", () => {
  for (const cond of ["NM", "SP", "MP", "Near Mint"]) {
    const { line, added } = noCarrinho(carta(cond));
    assert.equal(toastOffer(toploader, added, [line]), toploader, cond);
  }
});

test("G175.4: a nota é da linha que acabou de entrar, não de outra do carrinho", () => {
  const slab = noCarrinho(carta("PSA 10"));
  const crua = noCarrinho(carta("NM"));
  assert.equal(toastOffer(toploader, crua.added, [slab.line, crua.line]), toploader);
  assert.equal(toastOffer(toploader, slab.added, [crua.line, slab.line]), undefined);
});

test("G175.5: o resto da regra fica como antes", () => {
  const { line, added } = noCarrinho(carta("NM"));
  assert.equal(toastOffer(undefined, added, [line]), undefined, "sem acessório no estoque");
  assert.equal(toastOffer(toploader, null, [line]), undefined, "nada adicionado");
  assert.equal(toastOffer(toploader, { ...added, kind: "sealed" }, [line]), undefined, "selado");
  const jaTem = { ...line, sku: toploader.sku, meta: "" };
  assert.equal(toastOffer(toploader, added, [line, jaTem]), undefined, "toploader já no carrinho");
  assert.equal(toastOffer(toploader, { ...added, sku: toploader.sku }, [line]), undefined, "o próprio acessório");
});

test("G175.6: o aviso usa a regra, e o comentário não promete oferta para slab", () => {
  const toast = readFileSync(new URL("../components/cart/CartToast.tsx", import.meta.url), "utf8");
  assert.match(toast, /const offer = toastOffer\(accessory, lastAdded, lines\);/);
  assert.doesNotMatch(toast, /graded slab/);
});
