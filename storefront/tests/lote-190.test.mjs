import "./hooks.mjs";
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

// Lote 190: a página do slab fala de slab. Desenho em review/design.md, seção "Página de
// slab PSA 10", e decisões do Lead em review/lotes/lote-190.md.

const { cardDescription, cardHeading, cardTitle, TITLE_MAX } = await import("../lib/titles.ts");
const { singleProductJsonLd } = await import("../lib/seo.ts");
const { showsJapaneseNote, isJapanese } = await import("../lib/card-language.ts");
const { gradeAnswer } = await import("../lib/grade.ts");

const ler = (p) => readFileSync(new URL(`../${p}`, import.meta.url), "utf8");

const pk = (fields) => ({ game: "pokemon", gameLabel: "Pokémon", variant: "", condition: "NM", ...fields });
const slab = (fields) => pk({ condition: "PSA 10", grade: "PSA 10", ...fields });

const charizard = slab({
  slug: "pokemon-charizard-ex-199-special-illustration-rare-psa-10",
  name: "Charizard ex",
  number: "199",
  set: "MEW",
  variant: "Special Illustration Rare",
});
const erika = slab({
  slug: "pokemon-erika-s-invitation-203-special-illustration-rare-psa-10",
  name: "Erika's Invitation",
  number: "203",
  set: "MEW",
  variant: "Special Illustration Rare",
});
const zoroark = slab({
  slug: "pokemon-slab-psa10-zoroark-ex-175-159-nm",
  name: "N's Zoroark ex",
  number: "117",
  set: "SV9",
  variant: "Super Rare JP",
});
const gengar9 = slab({ slug: "pokemon-gengar-ex-088-super-rare-jp-psa-9", name: "Gengar ex", number: "088", set: "SV5K", variant: "Super Rare JP", condition: "PSA 9", grade: "PSA 9" });
const solta = pk({ slug: "pokemon-slowking-019-131-nm", name: "Slowking", number: "019", set: "PRE", variant: "Foil" });

test("G608: a nota vem depois do número no h1, antes da variante", () => {
  assert.equal(cardHeading(charizard), "Charizard ex 199/165 PSA 10 Special Illustration Rare");
  assert.equal(cardHeading(gengar9), "Gengar ex 088 PSA 9 Super Rare");
  // Carta solta segue igual.
  assert.equal(cardHeading(solta), "Slowking 019/131 Foil");
});

test("G608: a nota fica na aba, mesmo quando a variante cai, e a aba tem até 60", () => {
  assert.equal(cardTitle(charizard), "Charizard ex 199/165 PSA 10 – 151 – Pokémon | Collecta");
  assert.equal(cardTitle(erika), "Erika's Invitation 203/165 PSA 10 – 151 – Pokémon | Collecta");
  // Zoroark sem total (exceção do 185, G611): perde "Super Rare", fica a nota.
  assert.equal(cardTitle(zoroark), "N's Zoroark ex 117 PSA 10 JP – SV9 – Pokémon | Collecta");
  for (const c of [charizard, erika, zoroark, gengar9]) {
    assert.ok(cardTitle(c).length <= TITLE_MAX, cardTitle(c));
    assert.ok(cardTitle(c).includes(c.grade), cardTitle(c));
  }
  assert.ok(!cardTitle(solta).includes("PSA"));
});

test("G608: a nota não repete quando o nome ou a variante já a trazem", () => {
  const repetida = slab({ name: "Mew", number: "GG10", set: "CRZGG", variant: "Full Art PSA 10" });
  assert.equal(cardHeading(repetida).match(/PSA 10/g).length, 1);
});

test("G621: o name do JSON-LD do slab tem a nota, como o h1", () => {
  const ld = singleProductJsonLd({ ...charizard, kind: "single", price: 900000, qty: 1, imageURL: "/x.jpg", language: "" });
  assert.equal(ld.name, "Charizard ex 199/165 PSA 10 Special Illustration Rare");
});

test("G609: a meta description do slab diz graduada e lacrada, sem 'conferida uma a uma'", () => {
  const d = cardDescription(charizard);
  assert.match(d, /graduada PSA 10, lacrada no slab\. Em estoque\./);
  assert.doesNotMatch(d, /condição PSA|conferida uma a uma/);
  // Carta solta segue igual.
  assert.match(cardDescription(solta), /condição NM\. Em estoque, conferida uma a uma\./);
});

test("G609: a descrição da página do slab fala de slab e tira JP e cert da versão", () => {
  const view = ler("components/product/SingleDetailView.tsx");
  assert.match(view, /graduada \{item\.grade\} pela \{graderOf\(item\.grade\)\} e\s+lacrada no slab\. O número do certificado está na etiqueta da foto\./);
  assert.match(view, /slabVersion = card\.variant\.replace\(\/\\bcert/);
  // A frase de carta solta segue lá, para quem não tem nota.
  assert.match(view, /condição \{item\.condition\}, conferida uma a uma antes do envio\./);
});

test("h1 de 48px a partir de sm só no slab; carta solta segue em 54px", () => {
  const view = ler("components/product/SingleDetailView.tsx");
  assert.match(view, /item\.grade \? "sm:text-\[48px\]" : "sm:text-\[54px\]"/);
  assert.match(view, /text-\[32px\] font-bold/);
});

test("G612: o slab japonês não mostra o aviso de torneio, mas segue japonês", () => {
  assert.equal(showsJapaneseNote(zoroark), false);
  assert.equal(isJapanese(zoroark.variant), true);
  const solta = pk({ name: "Psyduck", number: "199", set: "M2A", variant: "Art Rare JP" });
  assert.equal(showsJapaneseNote(solta), true);
});

test("G607: a pergunta do slab é 'O que é PSA 10?', com o texto do Designer", () => {
  assert.equal(
    gradeAnswer("PSA 10"),
    "É a nota máxima da PSA, empresa que avalia cartas. A carta vem lacrada no slab, a caixa de acrílico com a nota e o número do certificado na etiqueta.",
  );
  // PSA 9 não é a nota máxima.
  assert.doesNotMatch(gradeAnswer("PSA 9"), /máxima/);
  assert.match(gradeAnswer("PSA 9"), /^É a nota que a PSA/);
  const page = ler("app/carta/[slug]/page.tsx");
  assert.match(page, /O que é \{item\.grade\}\?/);
  assert.match(page, /\{gradeAnswer\(item\.grade\)\}/);
});

test("G607: o envio do slab não cita sleeve e toploader nem inventa a embalagem", () => {
  const page = ler("app/carta/[slug]/page.tsx");
  const envio = page.slice(page.indexOf("Como é o envio?"), page.indexOf("Como pagar?"));
  const [slabLine] = envio.match(/\? "[^"]*"/);
  assert.equal(slabLine, '? "Envio para todo o Brasil com código de rastreio."');
  assert.match(envio, /: "Carta em sleeve e toploader, embalagem rígida/);
});
