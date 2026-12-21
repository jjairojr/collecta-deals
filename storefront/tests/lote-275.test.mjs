import "./hooks.mjs";
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

// Lote 275 (E321): bloco "Presente de One Piece" no hub /one-piece-card-game, com o Booster OP18 e
// a Booster box OP18 do estoque de hoje e a retirada até 24/12. Esgotado não entra; sem nenhum, ou
// de 25/12 em diante, o bloco some. O mesmo PR põe "em Goiânia" na linha do lote 274.
const { GIFT_SHELF_LINE, giftShelfItems } = await import("../lib/gift-shelf.ts");
const { GIFT_PICKUP_LINE, showGiftPickup } = await import("../lib/gift-pickup.ts");
const { hubFor } = await import("../lib/game-hubs.ts");

const le = (arquivo) => readFileSync(new URL(`../${arquivo}`, import.meta.url), "utf8");
const picks = hubFor("onepiece").giftShelf.picks;

// Produtos inventados, com os nomes do ar em 20/12.
const selado = (name, price, extra = {}) => ({
  kind: "sealed",
  slug: name.toLowerCase().replace(/[^a-z0-9]+/g, "-"),
  sku: name,
  game: "onepiece",
  gameLabel: "One Piece",
  name,
  set: "OP18",
  meta: "",
  language: "Inglês",
  price,
  qty: 3,
  ...extra,
});
const BOOSTER = selado("Booster One Piece OP18 The Dominance of God", 3500);
const BOX = selado("Booster Box One Piece OP18 The Dominance of God", 80000);
const CASE = selado("Case OP18", 900000);

test("título, frase e os 2 produtos, na ordem do Designer", () => {
  assert.equal(hubFor("onepiece").giftShelf.title, "Presente de One Piece");
  assert.equal(GIFT_SHELF_LINE, "Retire na loja em Goiânia até 24/12 às 20h.");
  const items = giftShelfItems(picks, [CASE, BOX, BOOSTER]);
  assert.deepEqual(
    items.map((i) => ({ ...i, detail: i.detail.replace(/\u00a0/g, " ") })),
    [
      { label: "Booster OP18", href: `/selado/${BOOSTER.slug}`, detail: "R$ 35,00 no Pix" },
      { label: "Booster box OP18", href: `/selado/${BOX.slug}`, detail: "24 pacotes · R$ 800,00 no Pix" },
    ],
  );
});

test("o preço vem do produto, não do código", () => {
  const items = giftShelfItems(picks, [selado(BOOSTER.name, 3990), selado(BOX.name, 74900)]);
  assert.match(items[0].detail, /^R\$\s39,90 no Pix$/);
  assert.match(items[1].detail, /^24 pacotes · R\$\s749,00 no Pix$/);
  assert.doesNotMatch(le("lib/gift-shelf.ts") + le("components/promo/GiftShelf.tsx"), /R\$ ?\d/);
});

test("esgotado ou em pré-venda: a linha some; os dois fora, nenhuma linha", () => {
  assert.deepEqual(
    giftShelfItems(picks, [{ ...BOOSTER, soldOut: true }, BOX]).map((i) => i.label),
    ["Booster box OP18"],
  );
  assert.deepEqual(
    giftShelfItems(picks, [BOOSTER, { ...BOX, shipsFrom: "2027-01-10" }]).map((i) => i.label),
    ["Booster OP18"],
  );
  assert.deepEqual(giftShelfItems(picks, [CASE]), []);
  assert.deepEqual(giftShelfItems(picks, []), []);
});

test("sem número de estoque nem escassez no bloco", () => {
  const texto = JSON.stringify(giftShelfItems(picks, [BOOSTER, BOX])) + GIFT_SHELF_LINE;
  assert.doesNotMatch(texto, /\bunidades?\b|últim|restam|só \d|estoque|chega|entrega|envio/i);
});

test("o hub mostra o bloco só com produto e some em 25/12, também no navegador", () => {
  const hub = le("components/hub/GameHubPage.tsx");
  assert.match(hub, /giftShelfItems\(hub\.giftShelf\.picks, boxes\)/);
  assert.match(hub, /hub\.giftShelf && giftItems\.length > 0 && \(\s*<GiftShelf\s+initial=\{showGiftPickup\(\)\}/);
  // Logo depois da linha do Pokémon e antes da caixa de frete, como o cartão do lote 274.
  assert.ok(hub.indexOf("<GiftShelf") > hub.indexOf("<GiftPickupLine"));
  assert.ok(hub.indexOf("<GiftShelf") < hub.indexOf("<ShippingFacts"));
  const fonte = le("components/promo/GiftShelf.tsx");
  assert.match(fonte, /^"use client";/);
  assert.match(fonte, /setShow\(showGiftPickup\(\)\)/);
  assert.match(fonte, /if \(!show \|\| items\.length === 0\) \{\s*return null;/);
  assert.equal(showGiftPickup("2026-12-24"), true);
  assert.equal(showGiftPickup("2026-12-25"), false);
});

test("só o hub de One Piece tem o bloco", () => {
  assert.equal(hubFor("pokemon").giftShelf, undefined);
  assert.equal(hubFor("riftbound").giftShelf, undefined);
});

test('a linha do lote 274 ganha "em Goiânia"', () => {
  assert.equal(GIFT_PICKUP_LINE, "Presente de Natal: retire na loja em Goiânia até 24/12 às 20h");
});
