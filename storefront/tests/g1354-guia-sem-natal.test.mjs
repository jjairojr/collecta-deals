import "./hooks.mjs";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";

// G1354 (gaps.md; Explorer 27/12): depois de 25/12 o guia de presente e a pergunta dele no llms
// não falam mais de Natal, pela data de Brasília. Textos da Designer na G929 (design.md "Rodada
// 21/12 noite · G929"): título "Presente Pokémon: o que comprar", metaTitle "Presente Pokémon:
// ideias por preço e idade", e saem a pergunta "O presente chega antes do Natal?" e o link do
// alto para ela. A devolução perde o "não do Natal" o ano todo. O endereço não muda.

const { GUIDES, guideBySlug, guideFaq, guideMeta, guideNow } = await import("../lib/guides.ts");
const { afterChristmas } = await import("../lib/christmas.ts");
const { llmsLines } = await import("../lib/llms.ts");

const le = (arquivo) => readFileSync(new URL(`../${arquivo}`, import.meta.url), "utf8");
const guia = guideBySlug("presente-pokemon-ate-100");
const catalog = { sealed: [], accessories: [], singles: [], games: [], freeShippingMinBRL: 0, soldOut: { sealed: [], singles: [], accessories: [] }, redirects: new Map() };
const linhaDoGuia = (today) => llmsLines(catalog, today).filter((l) => l.includes("/guia/presente-pokemon-ate-100"));

const ATE_25 = ["2026-12-01", "2026-12-24", "2026-12-24T20:00", "2026-12-25", "2026-12-25T23:59"];
const DEPOIS = ["2026-12-26", "2026-12-26T00:00", "2026-12-27T13:00", "2026-12-31", "2027-01-02", "2027-06-15"];
const NATAL = "O presente chega antes do Natal?";

// G1476: de 29/12 a 31/12 o guia de presente ganha a pergunta do Ano-Novo e o link do alto para
// ela (testes em g1476-ano-novo.test.mjs). Aqui, o resto do guia segue igual.
const ANO_NOVO = "chega-antes-do-ano-novo";
const semAnoNovo = (g) => {
  const { question, ...rest } = g;
  return { ...rest, ...(question && question.href !== `#${ANO_NOVO}` ? { question } : {}), faq: g.faq.filter((f) => f.id !== ANO_NOVO) };
};
const faqSemAnoNovo = (faq) => faq.filter((f) => f.id !== ANO_NOVO);

test("G1354.1 a virada é o fim de 25/12, pela data", () => {
  for (const d of ATE_25) assert.equal(afterChristmas(d.slice(0, 10)), false, d);
  for (const d of DEPOIS) assert.equal(afterChristmas(d.slice(0, 10)), true, d);
});

// Lote 2 (27/12): a main já tem a G1246 (lote 1), que trocou o guia de Natal "presente-pokemon" pelo
// "presente-pokemon-ate-100", do ano todo e sem Natal em data nenhuma. O guideNow da G1354 fica, mas
// não muda nada nos guias de hoje: nenhum tem afterChristmas nem a pergunta do Natal. Os testes
// G1354.2 a .5 passam a conferir isso no guia da G1246.

test("G1354.2 até 25/12: o guia de presente já não fala de Natal (G1246)", () => {
  for (const d of ATE_25) {
    assert.deepEqual(guideNow(guia, d), guia, d);
    assert.deepEqual(guideFaq(guia, d), guia.faq, d);
    assert.equal(guideMeta(guia, d).metaTitle, "Presente Pokémon até R$ 100: o que comprar", d);
    assert.deepEqual(linhaDoGuia(d.slice(0, 10)).map((l) => l.split("](")[0]), ["- [Presente Pokémon até R$ 100: o que comprar"], d);
  }
});

test("G1354.3 de 26/12 em diante: o mesmo guia, sem Natal no título, no metaTitle, na pergunta e no link", () => {
  for (const d of DEPOIS) {
    const g = semAnoNovo(guideNow(guia, d));
    assert.deepEqual(g, guia, d);
    assert.equal(g.title, "Presente Pokémon até R$ 100: o que comprar", d);
    assert.equal(guideMeta(guia, d).metaTitle, "Presente Pokémon até R$ 100: o que comprar", d);
    assert.equal(guideMeta(guia, d).description, guia.description, d);
    assert.equal(g.question, undefined, d);
    assert.equal(g.slug, "presente-pokemon-ate-100", d);
    const faq = faqSemAnoNovo(guideFaq(guia, d));
    assert.deepEqual(faq, guia.faq, d);
    assert.ok(!faq.some((f) => f.q === NATAL), d);
    const texto = [g.title, g.metaTitle, g.description, g.answer, ...faq.flatMap((f) => [f.q, f.a])].join("\n");
    assert.doesNotMatch(texto, /natal/i, d);
    assert.deepEqual(linhaDoGuia(d.slice(0, 10)).map((l) => l.split("](")[0]), ["- [Presente Pokémon até R$ 100: o que comprar"], d);
    assert.ok(!llmsLines(catalog, d.slice(0, 10)).some((l) => /Presente de Natal|chega antes do Natal/.test(l)), d);
  }
});

test("G1354.4 a devolução não fala do Natal, o ano todo (texto da G1246)", () => {
  const devolucao = guia.faq.find((f) => f.q === "E se a pessoa não gostar do presente?");
  assert.equal(devolucao.a, "Você pode desistir da compra em até 7 dias depois de receber o pedido, com o lacre intacto.");
});

test("G1354.5 nenhum guia muda com a data", () => {
  for (const g of GUIDES) {
    assert.equal(g.afterChristmas, undefined, g.slug);
    for (const d of [...ATE_25, ...DEPOIS]) {
      assert.deepEqual(semAnoNovo(guideNow(g, d)), g, `${g.slug} ${d}`);
      assert.deepEqual(faqSemAnoNovo(guideFaq(g, d)), g.faq, `${g.slug} ${d}`);
    }
  }
});

test("G1354.6 página, lista de guias, links e llms usam guideNow", () => {
  const pagina = le("app/guia/[slug]/page.tsx");
  assert.match(pagina, /const guide = guideNow\(found\);/);
  assert.doesNotMatch(pagina, /const guide = guideBySlug\(slug\);\n  if \(!guide\) \{\n    notFound\(\);\n  \}\n  const \{ sealed/);
  const lista = le("app/guia/page.tsx");
  assert.match(lista, /GUIDES\.map\(\(guide\) => guideNow\(guide\)\)\.map\(\(g\) =>/);
  assert.match(lista, /export const revalidate = 60;/);
  assert.match(le("components/guide/GuideLinks.tsx"), /\{guideNow\(g\)\.title\}/);
  assert.match(le("lib/llms.ts"), /link\(guideNow\(g, today\)\.title, guidePath\(g\), g\.answer\)/);
  assert.match(le("app/llms-full.txt/route.ts"), /GUIDES\.flatMap\(\(g\) => guideFaq\(g\)\.map\(/);
});
