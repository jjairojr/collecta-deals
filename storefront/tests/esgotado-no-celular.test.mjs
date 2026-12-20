import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

const ler = (arquivo) => readFileSync(new URL(`../${arquivo}`, import.meta.url), "utf8");
const bloco = ler("components/product/SoldOutBox.tsx");

test("botão logo depois do preço só no selado e no acessório; a página da carta não liga", () => {
  assert.match(ler("components/product/SealedDetailView.tsx"), /<SoldOutBox[\s\S]*?\bcompact\b[\s\S]*?\/>/);
  assert.doesNotMatch(/<SoldOutBox[\s\S]*?\/>/.exec(ler("components/product/SingleDetailView.tsx"))[0], /compact/);
  assert.match(bloco, /compact = false/);
});

test("tudo o que muda no esgotado vale só abaixo de 1024px", () => {
  const ligado = [...bloco.matchAll(/compact\s*\? "([^"]+)"/g)].map((m) => m[1].split(" "));
  assert.equal(ligado.length, 5);
  for (const classe of ligado.flat()) {
    assert.match(classe, /^(max-lg|lg):/, classe);
  }
});

test("no celular, PRE-VENDA e ESGOTADO ficam na foto, sem repetir embaixo", () => {
  const pagina = ler("components/product/SealedDetailView.tsx");
  assert.match(pagina, /\{item\.soldOut \? "ESGOTADO" : "PRE-VENDA"\}/);
  assert.match(pagina, /lg:hidden \$\{\s*item\.soldOut \? "bg-outline text-brand-soft" : "bg-brand text-white"/);
  assert.match(pagina, /text-white max-lg:hidden">\s*PRE-VENDA/);
  assert.match(bloco, /compact \? "max-lg:hidden" : ""\}`\}>\s*ESGOTADO/);
});

// O Blister Duplo Eevee tem 45 certas e em 28px passava da tela de 360x640.
test("nome com 45 letras ou mais fica em 24px no celular", () => {
  const pagina = ler("components/product/SealedDetailView.tsx");
  assert.equal("Blister Duplo - Celebração de 30 Anos - Eevee".length, 45);
  assert.match(pagina, /const LONG_NAME = 45;/);
  // Lote 263: conta o nome que o h1 mostra (a troca de exibição do booster 30 Anos JP).
  assert.match(pagina, /shownName\(item\)\.length >= LONG_NAME \? "text-\[24px\]/);
});
