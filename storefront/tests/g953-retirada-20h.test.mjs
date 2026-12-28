import "./hooks.mjs";
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

// G953 (E384, exceção do CEO 22/12): em 24/12 a loja fecha às 20h. Das 20h às 23h59 nada promete
// "retire até 24/12 às 20h" e a retirada sai do 1º lugar no checkout com CEP de Goiânia. Nas 3 frases do aviso
// a parte da retirada vira "a partir de 26/12" (Designer 12735, Lead 12748). O aviso do
// correio segue até 23h59 (beforeChristmas, pela data). Preço e frete: nada muda.
const { storeNow, storeToday } = await import("../lib/preorder.ts");
const {
  CHRISTMAS_NOTE,
  CHRISTMAS_SHIPPING_LINE,
  CHRISTMAS_PICKUP_FIRST_LINE,
  CHRISTMAS_PICKUP_NOTE,
  CHRISTMAS_CLOSED_NOTE,
  CHRISTMAS_NOTE_LATE,
  CHRISTMAS_SHIPPING_LINE_LATE,
  CHRISTMAS_PICKUP_NOTE_LATE,
  CHRISTMAS_CLOSED_NOTE_LATE,
  christmasNote,
  christmasShippingLine,
  christmasPickupNote,
  christmasClosedNote,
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
  // G1476: ou com o Ano-Novo (newYearFirst, pickupFirstForNewYear, também com a hora de agora).
  assert.match(view, /const pickupFirst = pickupFirstForChristmas\(cepDigits\) \|\| newYearFirst;/);
  assert.match(view, /pickupFirst && christmasLine/);
  assert.match(le("lib/christmas.ts"), /export function pickupFirstForChristmas\(cep: string, now: string = storeNow\(\)\)/);
});

// G1246: o guia de presente vale o ano todo. Sem pergunta nem title do Natal, nada muda às 20h.
test("guia: as perguntas não mudam às 20h de 24/12 (G1246: sem a pergunta do Natal)", async () => {
  const { GIFT_GUIDE_SLUG } = await import("../lib/gift-pickup.ts");
  const guide = guideBySlug(GIFT_GUIDE_SLUG);
  for (const k of [...ANTES, "24/12 20h00", "24/12 23h59", "25/12 00h00"]) {
    assert.deepEqual(guideFaq(guide, agora(k)), guide.faq, k);
  }
  // As respostas do Natal ficam guardadas para outra G, perto do Natal de 2027.
  assert.ok(CHRISTMAS_ANSWER.startsWith(CHRISTMAS_MAIL_ANSWER));
});

test("guia: o title não muda às 20h de 24/12 (G1246: sem o title da retirada)", async () => {
  const { GIFT_GUIDE_SLUG } = await import("../lib/gift-pickup.ts");
  const guide = guideBySlug(GIFT_GUIDE_SLUG);
  for (const k of [...ANTES, ...DEPOIS]) {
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

test("as 3 frases do aviso: a parte da retirada vira \"a partir de 26/12\" às 20h (Lead 12748)", () => {
  assert.equal(CHRISTMAS_NOTE_LATE, "Não chega antes do Natal. Retirada na loja em Goiânia a partir de 26/12.");
  assert.equal(CHRISTMAS_SHIPPING_LINE_LATE, "Nenhuma entrega chega antes do Natal. Retirada na loja em Goiânia a partir de 26/12.");
  assert.equal(CHRISTMAS_PICKUP_NOTE_LATE, "Retirada a partir de 26/12.");
  assert.equal(CHRISTMAS_CLOSED_NOTE_LATE, "Natal: loja fechada em 25/12. Retirada a partir de 26/12.");
  for (const k of ANTES) {
    assert.equal(christmasNote(agora(k)), CHRISTMAS_NOTE, k);
    assert.equal(christmasShippingLine(agora(k)), CHRISTMAS_SHIPPING_LINE, k);
    assert.equal(christmasPickupNote(agora(k)), CHRISTMAS_PICKUP_NOTE, k);
    assert.equal(christmasClosedNote(agora(k)), CHRISTMAS_CLOSED_NOTE, k);
  }
  for (const k of DEPOIS) {
    assert.equal(christmasNote(agora(k)), CHRISTMAS_NOTE_LATE, k);
    assert.equal(christmasShippingLine(agora(k)), CHRISTMAS_SHIPPING_LINE_LATE, k);
    assert.equal(christmasPickupNote(agora(k)), CHRISTMAS_PICKUP_NOTE_LATE, k);
    assert.equal(christmasClosedNote(agora(k)), CHRISTMAS_CLOSED_NOTE_LATE, k);
    for (const t of [christmasNote(agora(k)), christmasShippingLine(agora(k)), christmasPickupNote(agora(k)), christmasClosedNote(agora(k))]) {
      assert.doesNotMatch(t, /24\/12|20h/, `${k}: ${t}`);
    }
  }
  // O aviso do correio fica igual: só a parte da retirada muda.
  assert.ok(CHRISTMAS_NOTE_LATE.startsWith("Não chega antes do Natal. "));
  assert.ok(CHRISTMAS_SHIPPING_LINE_LATE.startsWith("Nenhuma entrega chega antes do Natal. "));
});

test("onde as 3 frases aparecem, a conta é pela hora (checkout, carrinho, home, llms.txt)", () => {
  const view = le("components/checkout/CheckoutView.tsx");
  assert.match(view, /lines\) \? christmasNote\(\) : undefined\}/);
  assert.match(view, /<strong className="block text-white">\{christmasNote\(\)\}<\/strong>/);
  assert.match(view, /\{christmasShippingLine\(\)\}/);
  assert.match(view, /note=\{christmasClosed \? christmasClosedNote\(\) : \(newYearClosed \?\? undefined\)\}/);
  assert.doesNotMatch(view, /\bCHRISTMAS_NOTE\b|\bCHRISTMAS_SHIPPING_LINE\b|\bCHRISTMAS_CLOSED_NOTE\b/);
  assert.match(le("components/cart/CartView.tsx"), /\{christmasShippingLine\(\)\}/);
  assert.match(le("app/page.tsx"), /\$\{christmasClosedNote\(\)\}/);
  assert.match(le("lib/llms.ts"), /`- \$\{christmasClosedNote\(\)\}`/);
});

test("aviso da loja fechada e caixa Entrega: o servidor passa a conta e o navegador refaz", () => {
  const src = le("components/chrome/ChristmasClosedNote.tsx");
  assert.match(src, /export function usePickupBeforeChristmas\(initial = true\)[\s\S]*?useEffect\(\(\) => \{\s*setOpen\(pickupBeforeChristmas\(\)\);/);
  assert.match(src, /const open = usePickupBeforeChristmas\(pickup\);[\s\S]*?\{open \? CHRISTMAS_CLOSED_NOTE : CHRISTMAS_CLOSED_NOTE_LATE\}/);
  const pickupNote = src.slice(src.indexOf("export function ChristmasPickupNote"));
  assert.match(pickupNote, /const open = usePickupBeforeChristmas\(\);[\s\S]*?\{open \? CHRISTMAS_PICKUP_NOTE : CHRISTMAS_PICKUP_NOTE_LATE\}/);
  for (const f of ["components/chrome/Footer.tsx", "app/page.tsx", "app/sobre/page.tsx", "app/loja/page.tsx"]) {
    assert.match(le(f), /<ChristmasClosedNote initial=\{showChristmasClosed\(\)\} pickup=\{pickupBeforeChristmas\(\)\}/, f);
  }
});

test("textos de antes das 20h sem mudança (exceção só para a regra da hora)", () => {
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
