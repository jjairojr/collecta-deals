// G812 (design.md 19/12 T3, versão leve): devolução, loja física e CNPJ embaixo do COMPRAR AGORA.
import "./hooks.mjs";
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

const { TRUST_FACTS } = await import("../lib/trust.ts");
const { STORE } = await import("../lib/store.ts");

const read = (f) => readFileSync(new URL(`../${f}`, import.meta.url), "utf8");
const page = read("components/product/SealedDetailView.tsx");
const policy = read("app/politica-de-devolucao/page.tsx");

test("os textos são os do Designer e só dizem o que a política diz", () => {
  assert.equal(TRUST_FACTS.returnsSealed, "7 dias para desistir depois de receber, com o lacre intacto.");
  assert.equal(TRUST_FACTS.returnsItem, "7 dias para desistir depois de receber.");
  assert.equal(TRUST_FACTS.short, "Loja física em Goiânia · CNPJ 68.804.333/0001-07");
  assert.ok(TRUST_FACTS.short.includes(STORE.cnpj));
  assert.match(policy, /7 dias/);
  assert.match(policy, /lacre original intacto/);
  for (const t of [TRUST_FACTS.returnsSealed, TRUST_FACTS.returnsItem, TRUST_FACTS.short]) {
    assert.doesNotMatch(t, /—|frete|grátis|estrela|avalia|troca|estorno/i, t);
  }
});

test("na página: logo depois do COMPRAR AGORA e da linha do frete, no mesmo bloco", () => {
  const buy = page.indexOf("COMPRAR AGORA\n              </button>");
  const quote = page.indexOf("<ShippingQuote");
  const returns = page.indexOf("TRUST_FACTS.returnsSealed");
  const short = page.indexOf("{TRUST_FACTS.short}");
  const specs = page.indexOf("{/* Specs */}");
  assert.ok(buy > 0 && quote > buy && returns > quote && short > returns && specs > short);
  assert.doesNotMatch(page.slice(buy, short), /max-lg:order-1/);
  // Fora do ramo do esgotado, como os botões.
  const sold = page.indexOf("{item.soldOut ? (\n            <SoldOutBox");
  const selling = page.indexOf(") : (", sold);
  assert.ok(sold > 0 && selling < buy);
  // Acessório sem "lacre".
  assert.match(page, /\{sealed \? TRUST_FACTS\.returnsSealed : TRUST_FACTS\.returnsItem\}/);
});

test("medidas e link do desenho: 12 e 11 px em text-muted, Ver política na mesma aba", () => {
  assert.match(page, /<p className="mt-3 text-center text-\[12px\] leading-\[18px\] text-muted">/);
  assert.match(
    page,
    /<Link href="\/politica-de-devolucao" className="-my-3 inline-block py-3 text-brand-soft underline">\s*Ver política\s*<\/Link>/,
  );
  assert.match(page, /<p className="mt-1 text-center text-\[11px\] leading-4 text-muted">\{TRUST_FACTS\.short\}<\/p>/);
  const block = page.slice(page.indexOf("TRUST_FACTS.returnsSealed") - 300, page.indexOf("{TRUST_FACTS.short}") + 30);
  assert.doesNotMatch(block, /text-faint|target="_blank"|#/);
});
