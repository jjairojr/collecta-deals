import "./hooks.mjs";
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

const { CHRISTMAS_ANSWER, GUIDES, guideBySlug, guideFaq } = await import("../lib/guides.ts");
const { faqJsonLd } = await import("../lib/seo.ts");
const { HANDLING_LABEL } = await import("../lib/store.ts");

const le = (arquivo) => readFileSync(new URL(`../${arquivo}`, import.meta.url), "utf8");
const { GIFT_GUIDE_SLUG } = await import("../lib/gift-pickup.ts");
const guia = guideBySlug(GIFT_GUIDE_SLUG);
// G1246: o guia vale o ano todo. A pergunta do Natal virou a do prazo, sem id e sem data.
const prazo = guia.faq.find((f) => f.q === "Quanto tempo o presente leva para chegar?");

// Lote 208, G673.
test("a resposta do prazo conta a postagem, o prazo e a retirada, sem prometer data", () => {
  assert.ok(prazo.a.includes(`A loja posta em até ${HANDLING_LABEL}, e o prazo do envio conta depois da postagem.`));
  assert.equal(HANDLING_LABEL, "2 dias úteis");
  assert.match(prazo.a, /escolher a retirada na loja\.$/);
  assert.doesNotMatch(prazo.a, /\d{1,2}\/\d{1,2}|dezembro|natal|garant|chega até|pode atrasar/i);
  assert.equal(prazo.id, undefined);
  assert.equal(guia.faq.some((f) => /natal/i.test(f.q + f.a)), false);
});

// G1246: nenhuma pergunta muda com a data, nem em dezembro.
test("as perguntas são as mesmas em qualquer dia, também antes do Natal", () => {
  for (const dia of ["2026-12-26", "2027-06-10", "2027-12-20", "2027-12-24T19:00"]) {
    assert.deepEqual(guideFaq(guia, dia), guia.faq, dia);
  }
  // A resposta do Natal do lote 272 fica guardada para outra G, perto do Natal de 2027.
  assert.match(CHRISTMAS_ANSWER, /^Envio pelos Correios ou transportadora não chega antes do Natal/);
  assert.match(le("app/guia/[slug]/page.tsx"), /<FaqSection items=\{\[\.\.\.priceFaq, \.\.\.guideFaq\(guide\)\]\} \/>/);
  assert.match(le("app/llms-full.txt/route.ts"), /GUIDES\.flatMap\(\(g\) => guideFaq\(g\)\.map\(/);
});

test("nenhum guia tem o link do alto para a pergunta do Natal", () => {
  assert.equal(guia.question, undefined);
  assert.deepEqual(GUIDES.filter((g) => g.question).map((g) => g.slug), []);
  assert.deepEqual(GUIDES.flatMap((g) => g.faq).filter((f) => f.id), []);
  // A página segue pronta para o link, se ele voltar.
  assert.match(le("app/guia/[slug]/page.tsx"), /\{guide\.question && \(\s+<a\s+href=\{guide\.question\.href\}/);
});

test("o Google recebe a mesma resposta da tela", () => {
  const dados = faqJsonLd(guia.faq).mainEntity.find((q) => q.name === prazo.q);
  assert.deepEqual(dados, {
    "@type": "Question",
    name: prazo.q,
    acceptedAnswer: { "@type": "Answer", text: prazo.a },
  });
});
