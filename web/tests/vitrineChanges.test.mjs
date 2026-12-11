import assert from "node:assert/strict";
import { test } from "node:test";
import { vitrineChanges } from "../src/vitrineChanges.ts";

const saved = {
  phrases: [{ text: "Frase 1" }, { text: "Frase 2", until: "2026-12-24" }],
  barImages: [],
  banner: { title: "Natal", text: "", cta: "", href: "", tiers: [] },
  popups: [],
  heroStyle: "rosa",
  heroSlides: [{ enabled: true, kind: "produto", sku: "abc" }],
};

test("sem mexer, nenhuma mudança", () => {
  assert.equal(vitrineChanges(saved, structuredClone(saved)), 0);
});

test("digitar e apagar volta a zero", () => {
  const now = structuredClone(saved);
  now.phrases[0].from = "";
  now.banner.image = { desktop: "", mobile: "", alt: "" };
  now.heroSlides[0].badge = "";
  assert.equal(vitrineChanges(saved, now), 0);
});

test("cada peça mudada conta uma vez", () => {
  const now = structuredClone(saved);
  now.phrases[0].text = "Outra";
  now.phrases[0].from = "2026-12-12";
  now.banner.title = "Ano novo";
  now.heroStyle = "azul";
  assert.equal(vitrineChanges(saved, now), 3);
});

test("peça nova e peça tirada contam", () => {
  const added = { ...saved, popups: [{ enabled: false, sku: "", title: "", text: "" }] };
  assert.equal(vitrineChanges(saved, added), 1);
  assert.equal(vitrineChanges(saved, { ...saved, heroSlides: [] }), 1);
});
