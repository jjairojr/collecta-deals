import "./hooks.mjs";
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

// Lote 285 (G861, G862, G863): buscas de Natal que davam zero. Catálogo do site de 11/12/2026
// (o mesmo da busca.test.mjs).
const { searchCatalog, isGiftSearch } = await import("../lib/search.ts");
const { priceCap } = await import("../lib/gift-search.ts");

const raw = JSON.parse(readFileSync(new URL("./busca-catalogo.json", import.meta.url), "utf8"));
const CATALOG = {
  singles: raw.singles.map((s) => ({ kind: "single", set: "", language: "", ...s })),
  sealed: raw.sealed.map((s) => ({ kind: "sealed", set: "", ...s })),
  accessories: raw.accessories.map((s) => ({ kind: "accessory", game: "acessorios", set: "", ...s })),
  soldOut: { singles: [], sealed: [], accessories: [] },
};
const find = (term) => searchCatalog(CATALOG, term);
const id = (p) => `${p.game}|${p.name}|${p.number ?? ""}|${p.variant ?? ""}`;
const lista = (r) => ({ total: r.total, sealed: r.sealed.map(id), singles: r.singles.map(id), accessories: r.accessories.map(id) });

test("G861: amigo secreto, amigo oculto, lembrancinha, criança, menino e Papai Noel são busca de presente", () => {
  const sim = [
    "amigo secreto",
    "Amigo Oculto",
    "amigos secretos",
    "presente amigo secreto",
    "lembrancinha",
    "lembrancinhas de natal",
    "criança",
    "crianças",
    "CRIANCA",
    "menino",
    "meninos",
    "papai noel",
    "Papai Noel",
  ];
  for (const term of sim) {
    assert.equal(isGiftSearch(term), true, term);
  }
  // Sozinhas, "amigo", "papai", "noel", "secreto" e "oculto" não são presente.
  for (const term of ["amigo", "papai", "noel", "secreto", "oculto", "amigo de infancia", "menina", "booster", "lata"]) {
    assert.equal(isGiftSearch(term), false, term);
  }
});

test("G861: \"menos de N\" e \"abaixo de N\" viram teto de preço, como o \"até N\"", () => {
  const casos = {
    "menos de 50": 50,
    "abaixo de 50": 50,
    "MENOS DE 100 REAIS": 100,
    "abaixo de R$ 49,90": 49.9,
    "presente menos de 100": 100,
    "booster abaixo de 60": 60,
    "lembrancinha menos de 30 reais": 30,
  };
  for (const [term, cap] of Object.entries(casos)) {
    assert.equal(priceCap(term), cap, term);
  }
  // Idade não é preço, e sem número não há teto.
  for (const term of ["menos de 10 anos", "crianca menos de 10 anos", "menos", "abaixo", "menos de", "menos de 0"]) {
    assert.equal(priceCap(term), undefined, term);
  }
});

test("G861: o número de \"menos de N\" não vira sugestão de carta", () => {
  for (const term of ["menos de 50", "abaixo de 30", "presente menos de 30"]) {
    assert.deepEqual(find(term).parts, [], term);
  }
  // "booster 30" seria o dos 30 Anos: com "menos de", o 30 é preço e só o booster fica.
  assert.deepEqual(find("booster xyzw menos de 30").parts, ["booster"]);
});

test("G862: \"latinha\" e \"latinhas\" acham a lata, igual a \"lata\"", () => {
  const lata = lista(find("lata"));
  assert.ok(lata.total > 0);
  assert.deepEqual(lista(find("latinha")), lata);
  assert.deepEqual(lista(find("latinhas")), lista(find("latas")));
  assert.deepEqual(lista(find("latinhas 30 anos")), lista(find("lata 30 anos")));
  assert.ok(find("latinhas 30 anos").sealed.some((s) => /Mini Lata/.test(s.name)));
});

test("G863: \"lacrada\" e \"lacradas\" valem como \"lacrado\"", () => {
  assert.ok(find("lacrado").total > 0);
  assert.deepEqual(lista(find("lacrada")), lista(find("lacrado")));
  assert.deepEqual(lista(find("lacradas")), lista(find("lacrados")));
  assert.deepEqual(lista(find("caixa lacrada pokemon")), lista(find("caixa lacrado pokemon")));
  assert.ok(find("caixa lacrada pokemon").total > 0);
});
