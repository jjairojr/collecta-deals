// Lote 233: acertos da página da carta depois do lote 145 (G733 a G736).
import "./hooks.mjs";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";

const { CONDITION_CODES, CONDITION_MEANINGS, conditionLabel } = await import("../lib/condition.ts");

const read = (path) => readFileSync(new URL(`../${path}`, import.meta.url), "utf8");
const carta = read("components/product/SingleDetailView.tsx");
const selado = read("components/product/SealedDetailView.tsx");

test("G733: a foto da carta pede no celular o tamanho em que aparece (185 px)", () => {
  assert.match(carta, /max-lg:max-w-\[185px\]/);
  assert.match(carta, /sizes="\(min-width: 1024px\) 520px, 185px"/);
});

test("G734: foto que não carregou não tem botão de abrir, na carta e no selado", () => {
  for (const page of [carta, selado]) {
    assert.match(page, /onFail=\{\(\) => setBrokenPhoto\(item\.imageURL\)\}/);
    assert.match(page, /\{item\.imageURL && item\.imageURL !== brokenPhoto && \(\s+<button/);
  }
  // a que falhou antes de a página ficar pronta também conta
  assert.match(read("components/ui/ArtPlaceholder.tsx"), /art\.current\?\.complete && art\.current\.naturalWidth === 0\) \{\s+fail\(\);/);
});

test("G735: as condições dos textos são as da loja, com os mesmos nomes", () => {
  assert.equal(CONDITION_CODES, "NM, SP, MP, HP");
  assert.equal(CONDITION_MEANINGS, "NM é quase nova, SP é pouco uso, MP é uso moderado e HP é muito uso");
  for (const code of CONDITION_CODES.split(", ")) {
    assert.ok(CONDITION_MEANINGS.includes(`${code} é ${conditionLabel(code).split(" · ")[1].toLowerCase()}`));
  }
  for (const path of ["app/carta/[slug]/page.tsx", "components/singles/CategoryExtras.tsx", "app/llms-full.txt/route.ts"]) {
    assert.doesNotMatch(read(path), /\bLP\b/, path);
  }
});

test("G736: a foto aberta fica na frente do aviso do carrinho e atrás do pop-up de saída", () => {
  const z = (path, re) => Number(read(path).match(re)[1]);
  const viewer = z("components/ui/ArtViewer.tsx", /fixed inset-0 z-\[(\d+)\]/);
  assert.ok(viewer > z("components/cart/ToastBox.tsx", /fixed z-(\d+)/));
  assert.ok(viewer < z("components/promo/ExitPopup.tsx", /fixed inset-0 z-\[(\d+)\]/));
});
