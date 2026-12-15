import "./hooks.mjs";
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

const { GUIDES, guideBySlug } = await import("../lib/guides.ts");
const { faqJsonLd } = await import("../lib/seo.ts");
const { CHRISTMAS_NOTE } = await import("../lib/christmas.ts");
const { HANDLING_LABEL } = await import("../lib/store.ts");

const le = (arquivo) => readFileSync(new URL(`../${arquivo}`, import.meta.url), "utf8");
const guia = guideBySlug("presente-pokemon");
const natal = guia.faq.find((f) => f.q === "O presente chega antes do Natal?");

// Lote 208, G673.
test("a resposta do Natal conta a postagem, o prazo, o aviso e a retirada, sem prometer data", () => {
  assert.ok(natal.a.includes(`A loja posta em até ${HANDLING_LABEL}, e o prazo do envio conta depois da postagem.`));
  assert.ok(natal.a.includes(`traz o aviso "${CHRISTMAS_NOTE}" Em Goiânia`));
  assert.match(natal.a, /escolher a retirada na loja\.$/);
  assert.doesNotMatch(natal.a, /\d{1,2}\/\d{1,2}|dezembro|garant|chega até/i);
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
