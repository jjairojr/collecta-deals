import "./hooks.mjs";
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

// Lote 276 (E323 + E324): title e description do /guia/presente-pokemon com a retirada em
// Goiânia até 24/12 (textos T1 e D1 do Designer), e o 25/12 fechado no JSON-LD da loja.
const { guideBySlug, guideMeta } = await import("../lib/guides.ts");
const { GIFT_GUIDE_SLUG } = await import("../lib/gift-pickup.ts");
const { storeClosedDays } = await import("../lib/christmas.ts");
const { storeJsonLd } = await import("../lib/seo.ts");

const le = (arquivo) => readFileSync(new URL(`../${arquivo}`, import.meta.url), "utf8");
const guia = guideBySlug(GIFT_GUIDE_SLUG);

// G1246: o guia vale o ano todo. O title e a description da retirada até 24/12 saíram.
const TITLE = "Presente Pokémon até R$ 100: o que comprar";
const DESCRIPTION =
  "Ideias de presente Pokémon até R$ 100, para criança, quem joga e quem coleciona. Produtos originais em estoque, com o preço de hoje no Pix.";

test("G1246: o mesmo title e a mesma description em qualquer dia, sem Natal", () => {
  assert.equal(guia.christmasMeta, undefined);
  for (const hoje of ["2026-12-26", "2027-06-10", "2027-12-20", "2027-12-24"]) {
    assert.deepEqual(guideMeta(guia, hoje), { metaTitle: TITLE, description: DESCRIPTION }, hoje);
  }
  // Com o " | Collecta" do layout (G1223 V18-2): 53 caracteres.
  assert.equal(`${TITLE} | Collecta`.length, 53);
  assert.equal(DESCRIPTION.length, 139);
  assert.doesNotMatch(TITLE + DESCRIPTION, /natal|\d{1,2}\/12/i);
});

test("nenhum guia muda com a data", async () => {
  const { GUIDES } = await import("../lib/guides.ts");
  for (const g of GUIDES) {
    assert.deepEqual(guideMeta(g, "2026-12-20"), { metaTitle: g.metaTitle, description: g.description }, g.slug);
  }
});

test("a página do guia usa guideMeta no title e na description", () => {
  const page = le("app/guia/[slug]/page.tsx");
  assert.match(page, /const meta = guideMeta\(guide\);/);
  // G1335: o title passa por layoutTitle, que só tira o " | Collecta" dobrado.
  assert.match(page, /title: layoutTitle\(meta\.metaTitle\),/);
  assert.match(page, /description: meta\.description,/);
});

test("JSON-LD da loja: 25/12 fechado até o dia, sem 24/12 e sem 01/01", () => {
  for (const hoje of ["2026-12-20", "2026-12-24", "2026-12-25"]) {
    assert.deepEqual(storeClosedDays(hoje), ["2026-12-25"], hoje);
    assert.deepEqual(
      storeJsonLd(hoje).specialOpeningHoursSpecification,
      [
        {
          "@type": "OpeningHoursSpecification",
          validFrom: "2026-12-25",
          validThrough: "2026-12-25",
          opens: "00:00",
          closes: "00:00",
        },
      ],
      hoje,
    );
  }
  const json = JSON.stringify(storeJsonLd("2026-12-20"));
  assert.doesNotMatch(json, /2026-12-24|01-01/);
});

test("JSON-LD da loja: de 26/12 a 01/01, o 31/12 e o 01/01, cada um até o dia dele (G1064)", () => {
  const dia = (d) => ({ "@type": "OpeningHoursSpecification", validFrom: d, validThrough: d, opens: "00:00", closes: "00:00" });
  for (const [hoje, dias] of [
    ["2026-12-26", ["2026-12-31", "2027-01-01"]],
    ["2026-12-30", ["2026-12-31", "2027-01-01"]],
    ["2026-12-31", ["2026-12-31", "2027-01-01"]],
    ["2027-01-01", ["2027-01-01"]],
  ]) {
    assert.deepEqual(storeClosedDays(hoje), dias, hoje);
    assert.deepEqual(storeJsonLd(hoje).specialOpeningHoursSpecification, dias.map(dia), hoje);
  }
});

test("JSON-LD da loja: de 02/01 em diante, sem dia especial", () => {
  for (const hoje of ["2027-01-02", "2027-01-15"]) {
    assert.deepEqual(storeClosedDays(hoje), [], hoje);
    assert.equal("specialOpeningHoursSpecification" in storeJsonLd(hoje), false, hoje);
  }
});

test("o horário normal da loja não muda", () => {
  assert.deepEqual(
    storeJsonLd("2026-12-20").openingHoursSpecification,
    storeJsonLd("2026-12-26").openingHoursSpecification,
  );
});

test("a data fechada vem de lib/christmas.ts, sem data nova no seo.ts", () => {
  const seo = le("lib/seo.ts");
  assert.match(seo, /storeClosedDays\(today\)/);
  assert.doesNotMatch(seo, /2026-12-25|12-25/);
});
