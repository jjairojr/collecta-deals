import "./hooks.mjs";
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

// G953 (E384, exceção do CEO 22/12): em 24/12 a loja fecha às 20h. Das 20h às 23h59 nada promete
// "retire até 24/12 às 20h" e a retirada sai do 1º lugar no checkout com CEP de Goiânia. O aviso do
// correio segue até 23h59 (beforeChristmas, pela data). Preço e frete: nada muda.
const { storeNow, storeToday } = await import("../lib/preorder.ts");
const {
  CHRISTMAS_NOTE,
  CHRISTMAS_SHIPPING_LINE,
  CHRISTMAS_PICKUP_FIRST_LINE,
  CHRISTMAS_PICKUP_NOTE,
  beforeChristmas,
  pickupBeforeChristmas,
  pickupFirstForChristmas,
} = await import("../lib/christmas.ts");
const { showGiftPickup, GIFT_PICKUP_LINE } = await import("../lib/gift-pickup.ts");
const { CHRISTMAS_ANSWER, CHRISTMAS_MAIL_ANSWER, guideBySlug, guideFaq, guideMeta } = await import("../lib/guides.ts");
const { inStockNow } = await import("../lib/gift-search.ts");

const le = (arquivo) => readFileSync(new URL(`../${arquivo}`, import.meta.url), "utf8");

// Relógio fixo: instante UTC -> hora de Brasília (UTC-3, sem horário de verão).
const RELOGIO = {
  "23/12 12h00": new Date("2026-12-23T15:00:00Z"),
  "24/12 19h59": new Date("2026-12-24T22:59:00Z"),
  "24/12 20h00": new Date("2026-12-24T23:00:00Z"),
  "24/12 23h59": new Date("2026-12-25T02:59:00Z"),
  "25/12 00h00": new Date("2026-12-25T03:00:00Z"),
};
const agora = (k) => storeNow(RELOGIO[k]);

const ANTES = ["23/12 12h00", "24/12 19h59"];
const DEPOIS = ["24/12 20h00", "24/12 23h59", "25/12 00h00"];
const GOIANIA = "74000-000";
const SP = "01310-100";

test("storeNow lê a hora de Brasília em 24h, com meia-noite 00", () => {
  assert.equal(agora("23/12 12h00"), "2026-12-23T12:00");
  assert.equal(agora("24/12 19h59"), "2026-12-24T19:59");
  assert.equal(agora("24/12 20h00"), "2026-12-24T20:00");
  assert.equal(agora("24/12 23h59"), "2026-12-24T23:59");
  assert.equal(agora("25/12 00h00"), "2026-12-25T00:00");
  // Mesma data do storeToday.
  for (const k of Object.keys(RELOGIO)) {
    assert.equal(storeNow(RELOGIO[k]).slice(0, 10), storeToday(RELOGIO[k]), k);
  }
  // Manhã: não vira 12h (relógio de 12 horas).
  assert.equal(storeNow(new Date("2026-12-24T12:05:00Z")), "2026-12-24T09:05");
});

test("gift-pickup.ts: a linha da retirada some às 20h de 24/12", () => {
  for (const k of ANTES) assert.equal(showGiftPickup(agora(k)), true, k);
  for (const k of DEPOIS) assert.equal(showGiftPickup(agora(k)), false, k);
  assert.equal(pickupBeforeChristmas(agora("24/12 19h59")), true);
  assert.equal(pickupBeforeChristmas(agora("24/12 20h00")), false);
  // Uma data sozinha ainda vale como o começo do dia (testes antigos e o inStockNow).
  assert.equal(showGiftPickup("2026-12-24"), true);
  assert.equal(showGiftPickup("2026-12-25"), false);
});

test("christmas.ts:17: o aviso do correio (beforeChristmas) segue até 23h59, pela data", () => {
  for (const k of ["23/12 12h00", "24/12 19h59", "24/12 20h00", "24/12 23h59"]) {
    assert.equal(beforeChristmas(agora(k).slice(0, 10)), true, k);
  }
  assert.equal(beforeChristmas(agora("25/12 00h00").slice(0, 10)), false);
  // beforeChristmas continua a ler só a data de Brasília.
  assert.match(le("lib/christmas.ts"), /export function beforeChristmas\(today: string = storeToday\(\)\)/);
});

test("christmas.ts: a retirada só vem em 1º com CEP de Goiânia e antes das 20h de 24/12", () => {
  for (const k of ANTES) {
    assert.equal(pickupFirstForChristmas(GOIANIA, agora(k)), true, k);
    assert.equal(pickupFirstForChristmas(SP, agora(k)), false, k);
  }
  for (const k of DEPOIS) {
    assert.equal(pickupFirstForChristmas(GOIANIA, agora(k)), false, k);
    assert.equal(pickupFirstForChristmas(SP, agora(k)), false, k);
  }
});

test("checkout: a retirada em 1º e \"A única opção\" seguem pickupFirstForChristmas com a hora", () => {
  const view = le("components/checkout/CheckoutView.tsx");
  // Sem data fixa: o padrão é a hora de agora (storeNow), recalculada a cada render.
  assert.match(view, /const pickupFirst = pickupFirstForChristmas\(cepDigits\);/);
  assert.match(view, /pickupFirst && christmasLine/);
  assert.match(le("lib/christmas.ts"), /export function pickupFirstForChristmas\(cep: string, now: string = storeNow\(\)\)/);
});

test("guia: FAQ completa antes das 20h, só o correio das 20h às 23h59, normal no dia 25", () => {
  const guide = guideBySlug("presente-pokemon");
  const natal = (k) => guideFaq(guide, agora(k)).find((f) => f.id === "chega-antes-do-natal");
  for (const k of ANTES) assert.equal(natal(k).a, CHRISTMAS_ANSWER, k);
  for (const k of ["24/12 20h00", "24/12 23h59"]) {
    assert.equal(natal(k).a, CHRISTMAS_MAIL_ANSWER, k);
    assert.doesNotMatch(natal(k).a, /retire|20h/i, k);
  }
  const normal = guide.faq.find((f) => f.id === "chega-antes-do-natal");
  assert.equal(natal("25/12 00h00")?.a, normal?.a);
});

test("guia: o título de retirada some às 20h de 24/12", () => {
  const guide = guideBySlug("presente-pokemon");
  for (const k of ANTES) assert.deepEqual(guideMeta(guide, agora(k)), guide.christmasMeta, k);
  for (const k of DEPOIS) {
    assert.deepEqual(guideMeta(guide, agora(k)), { metaTitle: guide.metaTitle, description: guide.description }, k);
  }
});

test("guia: revalidate de no máximo 60 s, para a hora valer na página", () => {
  const m = le("app/guia/[slug]/page.tsx").match(/export const revalidate = (\d+);/);
  assert.ok(m && Number(m[1]) <= 60, m?.[1]);
});

test("páginas: os componentes da retirada conferem a hora de novo no navegador", () => {
  for (const f of ["components/promo/GiftPickupLine.tsx", "components/promo/GiftShelf.tsx", "components/promo/StorePickupCard.tsx"]) {
    assert.match(le(f), /useEffect\(\(\) => \{[\s\S]*?setShow\(showGiftPickup\(\)\)/, f);
  }
  assert.match(le("app/page.tsx"), /initial=\{showGiftPickup\(\)\}/);
  assert.match(le("app/loja/page.tsx"), /initial=\{showGiftPickup\(\)\}/);
});

test("\"Em estoque agora\" segue pela data até 23h59 (não é texto da retirada)", () => {
  assert.match(le("lib/gift-search.ts"), /today: string = storeToday\(\)/);
  const SEALED = [
    { slug: "kit", name: "Kit Sylveon", qty: 2, featured: true },
    { slug: "jp", name: "Booster Coleção de 30 Anos Japonês", qty: 3 },
  ];
  assert.equal(inStockNow(SEALED, 2, "2026-12-24")[0].slug, "jp");
  assert.equal(inStockNow(SEALED, 2, "2026-12-25")[0].slug, "kit");
});

test("textos sem mudança (exceção só para a regra da hora)", () => {
  assert.equal(CHRISTMAS_NOTE, "Não chega antes do Natal. Retire na loja em Goiânia até 24/12 às 20h.");
  assert.equal(
    CHRISTMAS_SHIPPING_LINE,
    "Nenhuma entrega chega antes do Natal. Retirada na loja em Goiânia até 24/12 às 20h ou a partir de 26/12.",
  );
  assert.equal(CHRISTMAS_PICKUP_FIRST_LINE, "A única opção a tempo do Natal.");
  assert.equal(CHRISTMAS_PICKUP_NOTE, "Retirada até 24/12 às 20h ou a partir de 26/12.");
  assert.equal(GIFT_PICKUP_LINE, "Presente de Natal: retire na loja em Goiânia até 24/12 às 20h");
  assert.equal(
    CHRISTMAS_ANSWER,
    "Envio pelos Correios ou transportadora não chega antes do Natal, nem em Goiânia. Para o Natal, retire na loja em Goiânia até 24/12 às 20h, de graça: escolha a retirada no checkout.",
  );
});
