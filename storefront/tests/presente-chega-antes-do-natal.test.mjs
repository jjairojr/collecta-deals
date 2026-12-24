import "./hooks.mjs";
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

const { CHRISTMAS_ANSWER, GUIDES, guideBySlug, guideFaq } = await import("../lib/guides.ts");
const { faqJsonLd } = await import("../lib/seo.ts");
const { HANDLING_LABEL } = await import("../lib/store.ts");

const le = (arquivo) => readFileSync(new URL(`../${arquivo}`, import.meta.url), "utf8");
const guia = guideBySlug("presente-pokemon");
const natal = guia.faq.find((f) => f.q === "O presente chega antes do Natal?");

// Lote 208, G673.
test("a resposta normal (de 25/12 em diante) conta a postagem, o prazo e a retirada, sem prometer data", () => {
  assert.ok(natal.a.includes(`A loja posta em até ${HANDLING_LABEL}, e o prazo do envio conta depois da postagem.`));
  assert.equal(HANDLING_LABEL, "2 dias úteis");
  assert.match(natal.a, /escolher a retirada na loja\.$/);
  assert.doesNotMatch(natal.a, /\d{1,2}\/\d{1,2}|dezembro|garant|chega até|pode atrasar/i);
  assert.equal(guideFaq(guia, "2026-12-25").find((f) => f.id === natal.id).a, natal.a);
});

// Lote 272 (Lead, texto ao CEO): até 24/12, nenhum envio chega antes do Natal, nem em Goiânia.
test("até 24/12 a resposta do Natal diz que envio não chega e leva à retirada", () => {
  assert.equal(
    CHRISTMAS_ANSWER,
    "Envio pelos Correios ou transportadora não chega antes do Natal, nem em Goiânia. Para o Natal, retire na loja em Goiânia até 24/12 às 20h, de graça: escolha a retirada no checkout.",
  );
  for (const dia of ["2026-12-20", "2026-12-24"]) {
    const faq = guideFaq(guia, dia);
    assert.equal(faq.find((f) => f.id === natal.id).a, CHRISTMAS_ANSWER, dia);
    // As outras perguntas não mudam.
    assert.deepEqual(faq.filter((f) => f.id !== natal.id), guia.faq.filter((f) => f.id !== natal.id));
  }
  assert.match(le("app/guia/[slug]/page.tsx"), /<FaqSection items=\{\[\.\.\.priceFaq, \.\.\.guideFaq\(guide\)\]\} \/>/);
  assert.match(le("app/llms-full.txt/route.ts"), /GUIDES\.flatMap\(\(g\) => guideFaq\(g\)\.map\(/);
});

test("o link do alto leva à pergunta do Natal, e só este guia tem o link", () => {
  assert.deepEqual(guia.question, { label: "Chega antes do Natal?", href: `#${natal.id}` });
  assert.deepEqual(GUIDES.filter((g) => g.question).map((g) => g.slug), ["presente-pokemon"]);
  assert.deepEqual(GUIDES.flatMap((g) => g.faq).filter((f) => f.id), [natal]);
  assert.match(le("components/ui/FaqSection.tsx"), /<div key=\{it\.q\} id=\{it\.id\}/);
  // O link não depende da prateleira: a pergunta está sempre na página.
  assert.match(le("app/guia/[slug]/page.tsx"), /\{guide\.question && \(\s+<a\s+href=\{guide\.question\.href\}/);
});

test("o Google recebe a mesma resposta da tela, sem o endereço interno", () => {
  const dados = faqJsonLd(guia.faq).mainEntity.find((q) => q.name === natal.q);
  assert.deepEqual(dados, {
    "@type": "Question",
    name: natal.q,
    acceptedAnswer: { "@type": "Answer", text: natal.a },
  });
});
