import "./hooks.mjs";
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

// G1348 (design.md "G1348"): o "Ver a política" tem 45 px de toque, com a folga quase toda em
// cima (embaixo começa a do "Só 1 pacote?", G1344). A margem negativa anula a folga.
const ler = (f) => readFileSync(new URL(`../${f}`, import.meta.url), "utf8");
const CLASSE = "-mt-[22px] -mb-1 inline-block pt-[22px] pb-1 underline underline-offset-2";

test("G1348: o link da política usa a classe do Designer, inteira e nesta ordem", () => {
  const linha = ler("components/product/ReturnLine.tsx");
  const links = [...linha.matchAll(/<Link href=\{RETURN_POLICY_PATH\} className="([^"]*)">/g)];
  assert.equal(links.length, 1, "1 só link da política");
  assert.equal(links[0][1], CLASSE);
  const classes = links[0][1].split(" ");
  // A folga de cima é anulada pela margem de cima do mesmo tamanho, e a de baixo também.
  assert.ok(classes.includes("pt-[22px]") && classes.includes("-mt-[22px]"));
  assert.ok(classes.includes("pb-1") && classes.includes("-mb-1"));
  // pt-5 (43 px no WebKit), pt-[21px] (44 justos), o py-1 -my-1 antigo e "inline" ficam de fora.
  assert.ok(!classes.some((c) => /^(-?my-|-?py-|pt-5$|pt-\[21px\]$|inline$)/.test(c)), links[0][1]);
});

test("G1348: o mesmo ReturnLine vale para o selado e para a carta", () => {
  for (const f of ["components/product/SealedDetailView.tsx", "components/product/SingleDetailView.tsx"]) {
    const v = ler(f);
    assert.equal(v.split("<ReturnLine ").length, 2, f);
    assert.doesNotMatch(v, /RETURN_POLICY_PATH/, `${f}: sem outro link da política`);
  }
});
