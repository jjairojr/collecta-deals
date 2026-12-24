import "./hooks.mjs";
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

// Lote 277 (E325): no alto de /loja, "Compre no site e retire aqui até 24/12 às 20h", com links
// para /selado/pokemon e /one-piece-card-game. Só links, nada de produto, preço ou estoque. Some
// a partir de 25/12 pela mesma conta do #375.
const { showGiftPickup } = await import("../lib/gift-pickup.ts");

const le = (arquivo) => readFileSync(new URL(`../${arquivo}`, import.meta.url), "utf8");
const cartao = le("components/promo/StorePickupCard.tsx");
const loja = le("app/loja/page.tsx");

test("textos do Designer", () => {
  assert.ok(cartao.includes('STORE_PICKUP_TITLE = "Compre no site e retire aqui até 24/12 às 20h"'));
  assert.ok(cartao.includes('STORE_PICKUP_LINE = "No checkout, escolha a retirada na loja. É grátis."'));
});

test("dois botões, só links, para as páginas certas", () => {
  assert.match(cartao, /label: "SELADOS POKEMON", href: "\/selado\/pokemon", tone: "bg-brand"/);
  assert.match(cartao, /label: "ONE PIECE", href: "\/one-piece-card-game", tone: "bg-royal"/);
  assert.equal((cartao.match(/href: "/g) ?? []).length, 2);
  assert.match(cartao, /arcade-press sticker rounded-\[10px\] \$\{tone\} px-4 py-2\.5 font-pixel text-\[9px\] text-white \[--sh:4px\]/);
  assert.match(cartao, /flex flex-wrap gap-3/);
});

test("nada de produto, preço, estoque ou escassez", () => {
  const codigo = cartao.replace(/\/\*[\s\S]*?\*\//g, "");
  assert.doesNotMatch(codigo, /R\$|brl\(|loadCatalog|estoque|últim|restam|corra|só hoje/i);
});

test("mesmo cartão da página e tamanhos do Designer", () => {
  assert.match(cartao, /<section className="sticker rounded-\[14px\] bg-surface p-6 sm:p-7 \[--sh:6px\]">/);
  assert.match(cartao, /<h2 className="font-display text-\[20px\] font-bold/);
  assert.match(cartao, /<p className="mt-2 text-\[14px\] leading-snug text-white\/90">/);
});

test("fica logo abaixo do H1, antes de Onde fica", () => {
  const h1 = loja.indexOf('heading="h1"');
  const bloco = loja.indexOf("<StorePickupCard initial={showGiftPickup()} />");
  const ondeFica = loja.indexOf('<Panel title="Onde fica">');
  assert.ok(h1 > 0 && bloco > h1 && ondeFica > bloco);
  assert.equal(loja.split("<StorePickupCard").length - 1, 1);
  assert.ok(loja.includes("STORE_MAPS_EMBED_URL") && loja.includes("<WhatsAppLink"));
});

test("some a partir de 25/12, também no navegador", () => {
  assert.equal(showGiftPickup("2026-12-24"), true);
  assert.equal(showGiftPickup("2026-12-25"), false);
  assert.match(cartao, /^"use client";/);
  assert.match(cartao, /useState\(initial\)/);
  assert.match(cartao, /useEffect\(\(\) => \{\s*setShow\(showGiftPickup\(\)\);\s*\}, \[\]\);/);
  assert.match(cartao, /if \(!show\) \{\s*return null;/);
});
