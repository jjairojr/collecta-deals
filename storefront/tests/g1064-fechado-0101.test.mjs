import "./hooks.mjs";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { registerHooks } from "node:module";
import { fileURLToPath } from "node:url";
import test from "node:test";
import ts from "typescript";

// G1064 (E449): 01/01 fechado do mesmo jeito do 25/12. Onde o aviso de 25/12 aparece (rodapé, home,
// /loja, /sobre, produto, checkout, cartão da retirada, página do pedido) entra "Ano Novo: loja
// fechada em 01/01." de 26/12 até 01/01, pela data de Brasília, e some em 02/01. O JSON-LD da loja
// leva o 01/01 no mesmo tempo. O horário, a postagem (HOLIDAYS), a caixa Entrega, o FAQ da home e o
// llms.txt não mudam.

// O hook do aviso com um React de mentira: o efeito roda na hora, e o valor que ele grava fica
// em globalThis, para ver o que o navegador faria com uma página montada antes.
registerHooks({
  resolve(spec, ctx, next) {
    if (spec === "react" && ctx.parentURL?.endsWith("/components/chrome/ChristmasClosedNote.tsx")) {
      const stub = `
        export function useState(initial) { return [initial, (v) => { globalThis.__anoNovoShow = v; }]; }
        export function useEffect(fn) { fn(); }
      `;
      return { url: `data:text/javascript,${encodeURIComponent(stub)}`, shortCircuit: true };
    }
    if (spec === "next/link") {
      return next("next/link.js", ctx);
    }
    if (spec === "next/image") {
      return { url: "data:text/javascript,export default () => null", shortCircuit: true };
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


const C = await import("../lib/christmas.ts");
const { CHRISTMAS_CLOSED_NOTE, CHRISTMAS_CLOSED_NOTE_LATE, NEW_YEAR_CLOSED_NOTE, showChristmasClosed, showNewYearClosed, storeClosedDays, addBusinessDays, deliveryBy } = C;
const { storeToday } = await import("../lib/preorder.ts");
const { STORE_HOURS_TEXT, SHIPPING } = await import("../lib/store.ts");
const { default: ChristmasClosedNote, useNewYearClosed, ChristmasPickupNote } = await import("../components/chrome/ChristmasClosedNote.tsx");
const { default: Footer } = await import("../components/chrome/Footer.tsx");
const { ChoiceCard } = await import("../components/checkout/steps.tsx");
const { llmsLines } = await import("../lib/llms.ts");
const { storeJsonLd } = await import("../lib/seo.ts");
const { renderToStaticMarkup } = await import("react-dom/server");
const { createElement } = await import("react");

const read = (p) => readFileSync(new URL(`../${p}`, import.meta.url), "utf8");
const catalog = { sealed: [], accessories: [], singles: [], games: [], freeShippingMinBRL: 0, soldOut: { sealed: [], singles: [], accessories: [] }, redirects: new Map() };

// Hora de Brasília (UTC-3) → instante UTC.
const MOMENTOS = [
  ["24/12 12h", "2026-12-24T15:00:00Z", "2026-12-24", "natal"],
  ["24/12 20h01", "2026-12-24T23:01:00Z", "2026-12-24", "natal-tarde"],
  ["25/12 12h", "2026-12-25T15:00:00Z", "2026-12-25", "natal-tarde"],
  ["26/12 12h", "2026-12-26T15:00:00Z", "2026-12-26", "ano-novo"],
  ["31/12 19h59", "2026-12-31T22:59:00Z", "2026-12-31", "ano-novo"],
  ["31/12 20h01", "2026-12-31T23:01:00Z", "2026-12-31", "ano-novo"],
  ["01/01 10h", "2027-01-01T13:00:00Z", "2027-01-01", "ano-novo"],
  ["02/01 10h", "2027-01-02T13:00:00Z", "2027-01-02", "nada"],
];
const NOTA = { natal: CHRISTMAS_CLOSED_NOTE, "natal-tarde": CHRISTMAS_CLOSED_NOTE_LATE, "ano-novo": NEW_YEAR_CLOSED_NOTE, nada: null };

test("G1064.1 o texto segue o do 25/12: \"loja fechada em 01/01\"", () => {
  assert.equal(NEW_YEAR_CLOSED_NOTE, "Ano Novo: loja fechada em 01/01.");
  assert.match(CHRISTMAS_CLOSED_NOTE, /^Natal: loja fechada em 25\/12\. /);
});

test("G1064.2 a regra: de 26/12 até 01/01; antes e depois, não", () => {
  for (const d of ["2026-12-19", "2026-12-24", "2026-12-25", "2027-01-02", "2027-01-15"]) {
    assert.equal(showNewYearClosed(d), false, d);
  }
  for (const d of ["2026-12-26", "2026-12-30", "2026-12-31", "2027-01-01"]) {
    assert.equal(showNewYearClosed(d), true, d);
  }
  // Nunca os dois avisos no mesmo dia.
  for (const d of ["2026-12-24", "2026-12-25", "2026-12-26", "2027-01-01", "2027-01-02"]) {
    assert.ok(!(showChristmasClosed(d) && showNewYearClosed(d)), d);
  }
});

test("G1064.3 a virada conta pela meia-noite de Brasília, não a de UTC", () => {
  assert.equal(showNewYearClosed(storeToday(new Date("2026-12-26T02:59:00Z"))), false, "25/12 23h59");
  assert.equal(showNewYearClosed(storeToday(new Date("2026-12-26T03:00:00Z"))), true, "26/12 0h");
  assert.equal(showNewYearClosed(storeToday(new Date("2027-01-02T02:59:00Z"))), true, "01/01 23h59");
  assert.equal(showNewYearClosed(storeToday(new Date("2027-01-02T03:00:00Z"))), false, "02/01 0h");
});

for (const [nome, iso, dia, qual] of MOMENTOS) {
  test(`G1064.4 relógio em ${nome}: rodapé, JSON-LD, llms.txt e conferência do navegador`, async () => {
    await at(iso, async () => {
      assert.equal(storeToday(), dia);
      const nota = NOTA[qual];
      const footer = renderToStaticMarkup(createElement(Footer));
      for (const outra of Object.values(NOTA).filter(Boolean)) {
        assert.equal(footer.includes(outra), outra === nota, `rodapé: ${outra}`);
      }
      assert.ok(footer.includes(STORE_HOURS_TEXT), "o horário normal continua no rodapé");
      // JSON-LD: o mesmo dia do aviso, um de cada vez.
      const fechado = qual.startsWith("natal") ? ["2026-12-25"] : qual === "ano-novo" ? ["2027-01-01"] : [];
      assert.deepEqual(storeClosedDays(), fechado);
      assert.deepEqual((storeJsonLd().specialOpeningHoursSpecification ?? []).map((s) => s.validFrom), fechado);
      // llms.txt é linha do servidor: só o aviso do Natal, como hoje; o de 01/01 não entra.
      const llms = llmsLines(catalog);
      assert.ok(!llms.some((l) => l.includes("01/01")), "llms.txt sem 01/01");
      assert.equal(llms.includes(`- ${CHRISTMAS_CLOSED_NOTE_LATE}`) || llms.includes(`- ${CHRISTMAS_CLOSED_NOTE}`), qual.startsWith("natal"));
      // Página montada antes (initial ao contrário), aberta neste momento: o navegador grava a conta de hoje.
      delete globalThis.__anoNovoShow;
      useNewYearClosed(qual !== "ano-novo");
      assert.equal(globalThis.__anoNovoShow, qual === "ano-novo", "o navegador refaz a conta");
    });
  });
}

test("G1064.5 31/12 às 19h59 e às 20h01: o mesmo aviso (a hora não conta, só a data)", async () => {
  const html = [];
  for (const iso of ["2026-12-31T22:59:00Z", "2026-12-31T23:01:00Z"]) {
    await at(iso, async () => html.push(renderToStaticMarkup(createElement(Footer))));
  }
  assert.equal(html[0], html[1]);
  assert.ok(html[0].includes(NEW_YEAR_CLOSED_NOTE));
});

test("G1064.6 o componente: o aviso do Natal vem antes; o de 01/01 só sem ele", () => {
  const html = (props) => renderToStaticMarkup(createElement(ChristmasClosedNote, { className: "x", ...props }));
  assert.equal(html({ newYear: true }), `<span class="block x">${NEW_YEAR_CLOSED_NOTE}</span>`);
  assert.equal(html({ initial: true, newYear: true }), `<span class="block x">${CHRISTMAS_CLOSED_NOTE}</span>`);
  assert.equal(html({ initial: true, pickup: false }), `<span class="block x">${CHRISTMAS_CLOSED_NOTE_LATE}</span>`);
  assert.equal(html({}), "");
});

test("G1064.7 a caixa Entrega não ganha nada: a retirada do Natal segue só até 25/12", () => {
  const html = renderToStaticMarkup(createElement(ChristmasPickupNote, { initial: false }));
  assert.equal(html, "");
  const src = read("components/chrome/ChristmasClosedNote.tsx");
  const pickup = src.slice(src.indexOf("export function ChristmasPickupNote"));
  assert.doesNotMatch(pickup, /NewYear/);
});

test("G1064.8 a opção Retirar só ganha o aviso: continua lá e selecionável", () => {
  const html = renderToStaticMarkup(
    createElement(ChoiceCard, {
      title: "Retirar em Goiânia-GO",
      lines: ["Você busca. Dia combinado pelo WhatsApp."],
      price: "GRATIS",
      note: NEW_YEAR_CLOSED_NOTE,
      selected: false,
      onSelect: () => {},
    }),
  );
  assert.ok(html.includes(NEW_YEAR_CLOSED_NOTE));
  assert.ok(html.includes('role="radio"') && !html.includes("disabled"));
  const checkout = read("components/checkout/CheckoutView.tsx");
  assert.match(checkout, /const newYearClosed = useNewYearClosed\(\);/);
  assert.match(checkout, /note=\{christmasClosed \? christmasClosedNote\(\) : newYearClosed \? NEW_YEAR_CLOSED_NOTE : undefined\}/);
});

test("G1064.9 os lugares do servidor passam a conta de 01/01; o texto vem só de lib/christmas.ts", () => {
  for (const p of ["components/chrome/Footer.tsx", "app/loja/page.tsx", "app/sobre/page.tsx", "app/page.tsx"]) {
    const src = read(p);
    assert.ok(src.includes("initial={showChristmasClosed()} pickup={pickupBeforeChristmas()} newYear={showNewYearClosed()}"), p);
  }
  for (const p of ["components/product/SealedDetailView.tsx", "components/product/SingleDetailView.tsx", "components/checkout/CheckoutView.tsx", "components/checkout/OrderStatusView.tsx"]) {
    assert.ok(read(p).includes("<ChristmasClosedNote"), p);
  }
  for (const p of ["components/chrome/Footer.tsx", "app/loja/page.tsx", "app/sobre/page.tsx", "app/page.tsx", "components/checkout/CheckoutView.tsx", "components/chrome/ChristmasClosedNote.tsx", "lib/seo.ts", "lib/llms.ts"]) {
    assert.ok(!read(p).includes("fechada em 01/01"), p);
  }
});

test("G1064.10 linhas do servidor iguais: FAQ da home e llms.txt sem o aviso de 01/01", () => {
  const home = read("app/page.tsx");
  assert.match(home, /\$\{showChristmasClosed\(\) \? ` \$\{christmasClosedNote\(\)\}` : ""\}`,/);
  assert.doesNotMatch(read("lib/llms.ts"), /NewYear|NEW_YEAR/);
});

test("G1064.11 a postagem não muda: pago em 31/12 posta até 05/01", () => {
  assert.equal(SHIPPING.handlingDays[1], 2);
  assert.equal(addBusinessDays("2026-12-31", SHIPPING.handlingDays[1]), "2027-01-05");
  assert.equal(addBusinessDays("2027-01-01", SHIPPING.handlingDays[1]), "2027-01-05");
  assert.equal(addBusinessDays("2026-12-24", SHIPPING.handlingDays[1]), "2026-12-29");
  assert.equal(deliveryBy(1, [], "2026-12-31"), "2027-01-06");
  const src = read("lib/christmas.ts");
  assert.match(src, /const HOLIDAYS = new Set\(\["12-25", "01-01"\]\);/);
  const conta = src.slice(src.indexOf("export function addBusinessDays"), src.indexOf("export function mayMissChristmas"));
  assert.doesNotMatch(conta, /NEW_YEAR|NewYear|STORE_CLOSED/);
});
