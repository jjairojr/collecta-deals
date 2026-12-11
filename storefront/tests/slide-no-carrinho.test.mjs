import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

const hero = readFileSync(new URL("../components/home/HeroCarousel.tsx", import.meta.url), "utf8");

test("slide com tudo no carrinho: o botão abre o carrinho, sem evento nenhum", () => {
  assert.match(hero, /inCart\(slide\) >= lineCap\(slide\.line\.stock\)/);
  const onBuy = hero.slice(hero.indexOf("const onBuy"), hero.indexOf("const onView"));
  const open = onBuy.indexOf('router.push("/carrinho")');
  assert.ok(open > 0);
  for (const event of ["add(slide.line", "trackSelectPromotion(", "trackAddToCartFrom("]) {
    assert.ok(onBuy.indexOf(event) > onBuy.indexOf("return;", open), event);
  }
});
