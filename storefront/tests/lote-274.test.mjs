import "./hooks.mjs";
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

// Lote 274 (E320, E316, E319): até 24/12, a home e o /pokemon-tcg dizem que o presente de Natal sai
// pela retirada na loja, com link para o guia de presente. O link do guia sobe para perto do topo
// do /pokemon-tcg. De 25/12 em diante a linha some. Nenhuma data de entrega por envio.
const { GIFT_GUIDE_SLUG, GIFT_PICKUP_LINE, showGiftPickup } = await import("../lib/gift-pickup.ts");
const { guideBySlug, guidePath } = await import("../lib/guides.ts");
const { hubFor } = await import("../lib/game-hubs.ts");

const le = (arquivo) => readFileSync(new URL(`../${arquivo}`, import.meta.url), "utf8");

test("a linha aparece até 24/12 e some em 25/12", () => {
  for (const hoje of ["2026-12-01", "2026-12-20", "2026-12-23", "2026-12-24"]) {
    assert.equal(showGiftPickup(hoje), true, hoje);
  }
  for (const hoje of ["2026-12-25", "2026-12-26", "2027-01-02"]) {
    assert.equal(showGiftPickup(hoje), false, hoje);
  }
});

test("o texto fala da retirada e não promete entrega", () => {
  assert.equal(GIFT_PICKUP_LINE, "Presente de Natal: retire na loja em Goiânia até 24/12 às 20h");
  assert.doesNotMatch(GIFT_PICKUP_LINE, /chega|entrega|envio|pode/i);
});

test("o link leva ao guia de presente", () => {
  const guia = guideBySlug(GIFT_GUIDE_SLUG);
  assert.ok(guia);
  // G1246: endereço novo; o antigo leva a ele com 308 (next.config.mjs).
  assert.equal(guidePath(guia), "/guia/presente-pokemon-ate-100");
  assert.equal(hubFor("pokemon").giftGuide, GIFT_GUIDE_SLUG);
  assert.ok(hubFor("onepiece"));
  assert.equal(hubFor("onepiece").giftGuide, undefined);
});

test("a linha some no navegador em 25/12, mesmo com a página montada antes", () => {
  const fonte = le("components/promo/GiftPickupLine.tsx");
  assert.match(fonte, /^"use client";/);
  assert.match(fonte, /useEffect\(\(\) => \{\s*setShow\(showGiftPickup\(\)\);/);
  assert.match(fonte, /useState\(initial\)/);
});

test("home: a linha vem no alto, antes do torneio e do carrossel", () => {
  const home = le("app/page.tsx");
  const linha = home.indexOf("<GiftPickupLine bar initial={showGiftPickup()} href={guidePath(gift)} />");
  assert.ok(linha > 0);
  assert.ok(linha < home.indexOf("<NextEventBar"));
  assert.ok(linha < home.indexOf("<HeroCarousel"));
});

test("/pokemon-tcg: o guia e a linha sobem para perto do topo", () => {
  const hub = le("components/hub/GameHubPage.tsx");
  const chip = hub.indexOf("PRESENTE {pixelText(gameName)}");
  const linha = hub.indexOf("<GiftPickupLine initial={showGiftPickup()}");
  const estoque = hub.indexOf("Selados ${gameName} em estoque");
  assert.ok(chip > 0 && linha > 0);
  assert.ok(linha < hub.indexOf("<ShippingFacts"), "logo depois da abertura, antes da caixa de frete");
  assert.ok(chip < estoque, "o atalho do guia fica na fileira de cima");
  // A lista de guias do fim da página continua.
  assert.ok(hub.indexOf("<GuideLinks") > estoque);
});
