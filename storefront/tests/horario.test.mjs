import "./hooks.mjs";
import test from "node:test";
import assert from "node:assert/strict";

process.env.NEXT_PUBLIC_GA_ID = "G-TESTE";
process.env.NODE_ENV = "production";

const { STORE_HOURS, STORE_HOURS_TEXT, STORE_HOURS_BY_DAY } = await import("../lib/store.ts");
const seo = await import("../lib/seo.ts");

// Horário passado pelo Jairo em 09/12/2026.
test("horário da loja: seg a sex 13h–20h, sáb 13h–22h, dom 10h–22h", () => {
  assert.equal(STORE_HOURS_TEXT, "seg a sex, 13h às 20h; sáb, 13h às 22h; dom, 10h às 22h");
  assert.deepEqual(
    STORE_HOURS_BY_DAY.map((d) => `${d.day} ${d.opens}-${d.closes}`),
    [
      "Segunda 13:00-20:00",
      "Terça 13:00-20:00",
      "Quarta 13:00-20:00",
      "Quinta 13:00-20:00",
      "Sexta 13:00-20:00",
      "Sábado 13:00-22:00",
      "Domingo 10:00-22:00",
    ],
  );
  assert.equal(STORE_HOURS.length, 3);
});

test("schema da loja: openingHoursSpecification por dia", () => {
  const spec = seo.storeJsonLd().openingHoursSpecification;
  assert.deepEqual(spec, [
    { "@type": "OpeningHoursSpecification", dayOfWeek: ["Monday", "Tuesday", "Wednesday", "Thursday", "Friday"], opens: "13:00", closes: "20:00" },
    { "@type": "OpeningHoursSpecification", dayOfWeek: ["Saturday"], opens: "13:00", closes: "22:00" },
    { "@type": "OpeningHoursSpecification", dayOfWeek: ["Sunday"], opens: "10:00", closes: "22:00" },
  ]);
});
