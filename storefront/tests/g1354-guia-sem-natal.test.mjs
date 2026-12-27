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
const guia = guideBySlug("presente-pokemon");
const catalog = { sealed: [], accessories: [], singles: [], games: [], freeShippingMinBRL: 0, soldOut: { sealed: [], singles: [], accessories: [] }, redirects: new Map() };
const linhaDoGuia = (today) => llmsLines(catalog, today).filter((l) => l.includes("/guia/presente-pokemon"));

const ATE_25 = ["2026-12-01", "2026-12-24", "2026-12-24T20:00", "2026-12-25", "2026-12-25T23:59"];
const DEPOIS = ["2026-12-26", "2026-12-26T00:00", "2026-12-27T13:00", "2026-12-31", "2027-01-02", "2027-06-15"];
const NATAL = "O presente chega antes do Natal?";

test("G1354.1 a virada é o fim de 25/12, pela data", () => {
  for (const d of ATE_25) assert.equal(afterChristmas(d.slice(0, 10)), false, d);
  for (const d of DEPOIS) assert.equal(afterChristmas(d.slice(0, 10)), true, d);
});

test("G1354.2 até 25/12: título, pergunta e link de antes", () => {
  for (const d of ATE_25) {
    const g = guideNow(guia, d);
    assert.equal(g.title, "Presente de Natal Pokémon: o que comprar", d);
    assert.equal(g.metaTitle, "Presente Pokémon de Natal: por preço e idade", d);
    assert.deepEqual(g.question, { label: "Chega antes do Natal?", href: "#chega-antes-do-natal" }, d);
    assert.ok(guideFaq(guia, d).some((f) => f.q === NATAL), d);
    assert.deepEqual(linhaDoGuia(d.slice(0, 10)).map((l) => l.split("](")[0]), ["- [Presente de Natal Pokémon: o que comprar"], d);
  }
});

test("G1354.3 de 26/12 em diante: sem Natal no título, no metaTitle, na pergunta e no link", () => {
  for (const d of DEPOIS) {
    const g = guideNow(guia, d);
    assert.equal(g.title, "Presente Pokémon: o que comprar", d);
    assert.equal(g.metaTitle, "Presente Pokémon: ideias por preço e idade", d);
    assert.equal(guideMeta(guia, d).metaTitle, "Presente Pokémon: ideias por preço e idade", d);
    assert.equal(guideMeta(guia, d).description, guia.description, d);
    assert.equal(g.question, undefined, d);
    assert.equal(g.slug, "presente-pokemon", d);
    const faq = guideFaq(guia, d);
    assert.ok(!faq.some((f) => f.id === "chega-antes-do-natal"), d);
    // As outras perguntas ficam, na mesma ordem.
    assert.deepEqual(faq, guia.faq.filter((f) => f.q !== NATAL), d);
    assert.equal(faq.length, guia.faq.length - 1, d);
    const texto = [g.title, g.metaTitle, g.description, g.answer, ...faq.flatMap((f) => [f.q, f.a])].join("\n");
    assert.doesNotMatch(texto, /natal/i, d);
    assert.deepEqual(linhaDoGuia(d.slice(0, 10)).map((l) => l.split("](")[0]), ["- [Presente Pokémon: o que comprar"], d);
    assert.ok(!llmsLines(catalog, d.slice(0, 10)).some((l) => /Presente de Natal|chega antes do Natal/.test(l)), d);
  }
});

test("G1354.4 a devolução não fala do Natal, o ano todo", () => {
  const devolucao = guia.faq.find((f) => f.q === "E se a pessoa não gostar do presente?");
  assert.equal(
    devolucao.a,
    "Você pode desistir da compra em até 7 dias depois de receber o pedido, com o lacre intacto. O prazo conta do dia em que o pedido chega.",
  );
});

test("G1354.5 os outros guias não mudam em nenhuma data", () => {
  for (const g of GUIDES.filter((x) => x.slug !== guia.slug)) {
    assert.equal(g.afterChristmas, undefined, g.slug);
    for (const d of [...ATE_25, ...DEPOIS]) {
      assert.deepEqual(guideNow(g, d), g, `${g.slug} ${d}`);
      assert.deepEqual(guideFaq(g, d), g.faq, `${g.slug} ${d}`);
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
