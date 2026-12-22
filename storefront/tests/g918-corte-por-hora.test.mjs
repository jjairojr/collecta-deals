import "./hooks.mjs";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { registerHooks } from "node:module";
import { fileURLToPath } from "node:url";
import test from "node:test";
import ts from "typescript";

// G918 (CEO): os avisos de Natal cortavam por data. Em 24/12, das 20h à meia-noite, a tela ainda
// dizia "retirada até 24/12 às 20h" e "A única opção a tempo do Natal". Agora o corte é pela hora
// de Brasília: às 20h de 24/12 some a retirada de Natal; o "não chega antes do Natal" continua.

// React de mentira para os componentes cliente: o efeito roda na hora e o valor que ele grava fica
// em globalThis, para ver o que o navegador faria com uma página montada antes das 20h.
const STUBBED = ["/components/chrome/ChristmasClosedNote.tsx", "/components/promo/GiftPickupLine.tsx"];
registerHooks({
  resolve(spec, ctx, next) {
    if (spec === "react" && STUBBED.some((f) => ctx.parentURL?.endsWith(f))) {
      const stub = `
        export function useState(initial) { return [initial, (v) => { globalThis.__g918 = v; }]; }
        export function useEffect(fn) { fn(); }
      `;
      return { url: `data:text/javascript,${encodeURIComponent(stub)}`, shortCircuit: true };
    }
    if (spec === "next/link") {
      return next("next/link.js", ctx);
    }
    return next(spec, ctx);
  },
  load(url, ctx, next) {
    if (!url.endsWith(".tsx")) {
      return next(url, ctx);
    }
    const { outputText } = ts.transpileModule(readFileSync(fileURLToPath(url), "utf8"), {
      compilerOptions: { jsx: ts.JsxEmit.ReactJSX, module: ts.ModuleKind.ESNext, target: ts.ScriptTarget.ES2022 },
    });
    return { format: "module", source: outputText, shortCircuit: true };
  },
});

const RealDate = globalThis.Date;
/** Roda `fn` com o relógio parado em `iso` (instante UTC). */
async function at(iso, fn) {
  const fixed = new RealDate(iso).getTime();
  globalThis.Date = class extends RealDate {
    constructor(...args) {
      super(...(args.length ? args : [fixed]));
    }
    static now() {
      return fixed;
    }
  };
  try {
    return await fn();
  } finally {
    globalThis.Date = RealDate;
  }
}

const christmas = await import("../lib/christmas.ts");
const {
  CHRISTMAS_CLOSED_NOTE,
  CHRISTMAS_CLOSED_NOTE_LATE,
  CHRISTMAS_NOTE,
  CHRISTMAS_NOTE_LATE,
  CHRISTMAS_PICKUP_FIRST_LINE,
  CHRISTMAS_PICKUP_NOTE,
  CHRISTMAS_PICKUP_NOTE_LATE,
  CHRISTMAS_SHIPPING_LINE,
  CHRISTMAS_SHIPPING_LINE_LATE,
  beforeChristmas,
  christmasClosedNote,
  christmasNote,
  christmasPickupNote,
  christmasPickupOpen,
  christmasShippingLine,
  mayMissChristmas,
  pickupFirstForChristmas,
  showChristmasClosed,
} = christmas;
const { storeMoment, storeToday } = await import("../lib/preorder.ts");
const { GIFT_PICKUP_LINE, showGiftPickup } = await import("../lib/gift-pickup.ts");
const { GIFT_SHELF_LINE } = await import("../lib/gift-shelf.ts");
const { CHRISTMAS_ANSWER, CHRISTMAS_ANSWER_LATE, guideBySlug, guideFaq, guideMeta } = await import("../lib/guides.ts");
const { llmsLines } = await import("../lib/llms.ts");
const { useChristmasClosedNote, useChristmasShippingLine, ChristmasPickupNote } = await import(
  "../components/chrome/ChristmasClosedNote.tsx"
);
const { default: GiftPickupLine } = await import("../components/promo/GiftPickupLine.tsx");
const { default: Footer } = await import("../components/chrome/Footer.tsx");
const { renderToStaticMarkup } = await import("react-dom/server");
const { createElement } = await import("react");

const read = (p) => readFileSync(new URL(`../${p}`, import.meta.url), "utf8");
const catalog = { sealed: [], accessories: [], singles: [], games: [], freeShippingMinBRL: 0, soldOut: { sealed: [], singles: [], accessories: [] }, redirects: new Map() };
const guia = guideBySlug("presente-pokemon");
const natalFaq = (faq) => faq.find((f) => f.id === "chega-antes-do-natal").a;

// Horário de Brasília = UTC-3 (sem horário de verão desde 2019).
const H1959 = "2026-12-24T22:59:00Z";
const H2000 = "2026-12-24T23:00:00Z";
const H2001 = "2026-12-24T23:01:00Z";
const H2359 = "2026-12-25T02:59:00Z";

test("a hora da loja sai em Brasília, também quando o UTC já virou o dia", () => {
  assert.equal(storeMoment(new Date(H1959)), "2026-12-24T19:59");
  assert.equal(storeMoment(new Date(H2001)), "2026-12-24T20:01");
  assert.equal(storeMoment(new Date(H2359)), "2026-12-24T23:59");
  assert.equal(storeMoment(new Date("2026-12-25T03:00:00Z")), "2026-12-25T00:00");
  // Meia-noite em 24 h, nunca "24:00".
  assert.equal(storeMoment(new Date("2026-12-24T03:00:00Z")), "2026-12-24T00:00");
  // A data de antes continua igual.
  assert.equal(storeToday(new Date(H2359)), "2026-12-24");
});

test("o corte é 24/12 às 20h00 em ponto", () => {
  assert.equal(christmasPickupOpen("2026-12-24T19:59"), true);
  assert.equal(christmasPickupOpen("2026-12-24T20:00"), false);
  assert.equal(christmasPickupOpen("2026-12-24T20:01"), false);
  // Só a data conta como o começo do dia: quem já passa data segue igual.
  assert.equal(christmasPickupOpen("2026-12-24"), true);
  assert.equal(christmasPickupOpen("2026-12-25"), false);
  // O "não chega antes do Natal" é pela data: vale até o fim de 24/12.
  assert.equal(beforeChristmas("2026-12-24T23:59"), true);
  assert.equal(beforeChristmas("2026-12-25T00:00"), false);
  assert.equal(showChristmasClosed("2026-12-25T23:59"), true);
  assert.equal(showChristmasClosed("2026-12-26T00:00"), false);
});

test("os textos de depois das 20h não falam mais da retirada até 24/12", () => {
  assert.equal(CHRISTMAS_NOTE_LATE, "Não chega antes do Natal.");
  assert.equal(CHRISTMAS_SHIPPING_LINE_LATE, "Nenhuma entrega chega antes do Natal. Retirada na loja em Goiânia a partir de 26/12.");
  assert.equal(CHRISTMAS_PICKUP_NOTE_LATE, "Retirada a partir de 26/12.");
  assert.equal(CHRISTMAS_CLOSED_NOTE_LATE, "Natal: loja fechada em 25/12. Retirada a partir de 26/12.");
  assert.equal(
    CHRISTMAS_ANSWER_LATE,
    "Envio pelos Correios ou transportadora não chega antes do Natal, nem em Goiânia. A retirada na loja em Goiânia volta a partir de 26/12.",
  );
  for (const t of [CHRISTMAS_NOTE_LATE, CHRISTMAS_SHIPPING_LINE_LATE, CHRISTMAS_PICKUP_NOTE_LATE, CHRISTMAS_CLOSED_NOTE_LATE, CHRISTMAS_ANSWER_LATE]) {
    assert.doesNotMatch(t, /24\/12|20h|única opção/i, t);
  }
  // Os textos de antes das 20h não mudam.
  assert.equal(CHRISTMAS_NOTE, "Não chega antes do Natal. Retire na loja em Goiânia até 24/12 às 20h.");
  assert.equal(CHRISTMAS_CLOSED_NOTE, "Natal: loja fechada em 25/12. Retirada até 24/12 às 20h ou a partir de 26/12.");
});

// Cada caso: [instante UTC, o que a tela mostra].
const CASOS = [
  [H1959, { open: true, note: CHRISTMAS_NOTE, line: CHRISTMAS_SHIPPING_LINE, closed: CHRISTMAS_CLOSED_NOTE, pickup: CHRISTMAS_PICKUP_NOTE, answer: CHRISTMAS_ANSWER }],
  [H2000, { open: false, note: CHRISTMAS_NOTE_LATE, line: CHRISTMAS_SHIPPING_LINE_LATE, closed: CHRISTMAS_CLOSED_NOTE_LATE, pickup: CHRISTMAS_PICKUP_NOTE_LATE, answer: CHRISTMAS_ANSWER_LATE }],
  [H2001, { open: false, note: CHRISTMAS_NOTE_LATE, line: CHRISTMAS_SHIPPING_LINE_LATE, closed: CHRISTMAS_CLOSED_NOTE_LATE, pickup: CHRISTMAS_PICKUP_NOTE_LATE, answer: CHRISTMAS_ANSWER_LATE }],
  [H2359, { open: false, note: CHRISTMAS_NOTE_LATE, line: CHRISTMAS_SHIPPING_LINE_LATE, closed: CHRISTMAS_CLOSED_NOTE_LATE, pickup: CHRISTMAS_PICKUP_NOTE_LATE, answer: CHRISTMAS_ANSWER_LATE }],
];

for (const [iso, esperado] of CASOS) {
  test(`relógio em ${iso} (Brasília ${storeMoment(new Date(iso)).slice(11)}): checkout, carrinho, avisos e guia`, async () => {
    await at(iso, async () => {
      assert.equal(christmasPickupOpen(), esperado.open);
      // Checkout: transportadora ainda leva o aviso; a retirada só sobe e só diz "única opção" antes das 20h.
      assert.equal(mayMissChristmas(5, []), true);
      assert.equal(christmasNote(), esperado.note);
      assert.equal(christmasShippingLine(), esperado.line);
      assert.equal(pickupFirstForChristmas("74120020"), esperado.open, "CEP de Goiânia");
      assert.equal(pickupFirstForChristmas("01310100"), false, "CEP de SP");
      assert.equal(christmasClosedNote(), esperado.closed);
      assert.equal(christmasPickupNote(), esperado.pickup);
      // Home, hub, /loja e busca: a linha de presente e o bloco somem às 20h.
      assert.equal(showGiftPickup(), esperado.open);
      // Guia de presente: title, description e a resposta do Natal.
      assert.equal(guideMeta(guia).metaTitle, esperado.open ? guia.christmasMeta.metaTitle : guia.metaTitle);
      assert.equal(natalFaq(guideFaq(guia)), esperado.answer);
      // Rodapé (servidor) e llms.txt.
      const footer = renderToStaticMarkup(createElement(Footer));
      assert.ok(footer.includes(`>${esperado.closed}<`), "rodapé");
      assert.ok(llmsLines(catalog).includes(`- ${esperado.closed}`), "llms.txt");
    });
  });
}

test("página montada às 19h59 e aberta às 20h01: o navegador troca os textos", async () => {
  const montada = await at(H1959, () => ({
    closed: christmasClosedNote(),
    line: christmasShippingLine(),
    pickup: christmasPickupNote(),
    gift: showGiftPickup(),
  }));
  assert.deepEqual(montada, { closed: CHRISTMAS_CLOSED_NOTE, line: CHRISTMAS_SHIPPING_LINE, pickup: CHRISTMAS_PICKUP_NOTE, gift: true });
  await at(H2001, () => {
    delete globalThis.__g918;
    assert.equal(useChristmasClosedNote(montada.closed), CHRISTMAS_CLOSED_NOTE, "1ª pintura igual ao servidor: sem erro de hidratação");
    assert.equal(globalThis.__g918, CHRISTMAS_CLOSED_NOTE_LATE);
    delete globalThis.__g918;
    useChristmasShippingLine(montada.line);
    assert.equal(globalThis.__g918, CHRISTMAS_SHIPPING_LINE_LATE, "carrinho");
    delete globalThis.__g918;
    ChristmasPickupNote({ initial: montada.pickup });
    assert.equal(globalThis.__g918, CHRISTMAS_PICKUP_NOTE_LATE, "caixa Entrega do produto");
    delete globalThis.__g918;
    GiftPickupLine({ initial: montada.gift, href: "/guia/presente-pokemon" });
    assert.equal(globalThis.__g918, false, "linha de presente da home e do hub");
  });
});

test("os lugares com a retirada até 24/12 às 20h seguem a conta por hora", () => {
  // Servidor: a conta na hora de montar, passada como texto para o navegador refazer.
  for (const p of ["app/page.tsx", "app/sobre/page.tsx", "app/loja/page.tsx", "components/chrome/Footer.tsx"]) {
    assert.match(read(p), /<ChristmasClosedNote initial=\{christmasClosedNote\(\)\}/, p);
  }
  for (const p of ["app/selado/[slug]/page.tsx", "app/acessorio/[slug]/page.tsx", "app/carta/[slug]/page.tsx"]) {
    assert.match(read(p), /christmasPickup=\{christmasPickupNote\(\)\}/, p);
  }
  assert.match(read("app/page.tsx"), /\$\{christmasClosedNote\(\) \? ` \$\{christmasClosedNote\(\)\}` : ""\}/, "FAQ da home");
  // Checkout: o texto vem das funções por hora, não das constantes de antes das 20h.
  const view = read("components/checkout/CheckoutView.tsx");
  assert.doesNotMatch(view, /CHRISTMAS_NOTE\b|CHRISTMAS_SHIPPING_LINE\b|CHRISTMAS_CLOSED_NOTE\b/);
  assert.match(view, /lines=\{\[\.\.\.\(pickupFirst && christmasLine \? \[CHRISTMAS_PICKUP_FIRST_LINE\] : \[\]\)/);
  assert.equal(CHRISTMAS_PICKUP_FIRST_LINE, "A única opção a tempo do Natal.");
  // Linha de presente, bloco do hub e cartão da /loja: todos por showGiftPickup, que agora é por hora.
  for (const p of ["components/promo/GiftPickupLine.tsx", "components/promo/GiftShelf.tsx", "components/promo/StorePickupCard.tsx"]) {
    assert.match(read(p), /setShow\(showGiftPickup\(\)\)/, p);
  }
  assert.match(read("lib/gift-pickup.ts"), /return christmasPickupOpen\(moment\);/);
  assert.match(GIFT_PICKUP_LINE, /até 24\/12 às 20h/);
  assert.match(GIFT_SHELF_LINE, /até 24\/12 às 20h/);
});
