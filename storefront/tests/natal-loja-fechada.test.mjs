import "./hooks.mjs";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { registerHooks } from "node:module";
import { fileURLToPath } from "node:url";
import test from "node:test";
import ts from "typescript";

// Lote 264 (G828, Jairo: "24 normal, 25 fechado"): onde o site mostra o horário ou a retirada
// entra "Natal: loja fechada em 25/12. Retirada até 24/12 às 20h ou a partir de 26/12." Uma regra
// só, pela data de Brasília; de 26/12 em diante o aviso some sozinho, também em página estática
// ou ISR, porque o navegador refaz a conta. O horário normal e a opção Retirar não mudam.

// O hook do aviso com um React de mentira: o efeito roda na hora, e o valor que ele grava fica
// em globalThis, para ver o que o navegador faria com uma página montada antes.
registerHooks({
  resolve(spec, ctx, next) {
    if (spec === "react" && ctx.parentURL?.endsWith("/components/chrome/ChristmasClosedNote.tsx")) {
      const stub = `
        export function useState(initial) { return [initial, (v) => { globalThis.__natalShow = v; }]; }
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

const { CHRISTMAS_CLOSED_NOTE, CHRISTMAS_CLOSED_NOTE_LATE, showChristmasClosed } = await import("../lib/christmas.ts");
const { storeToday } = await import("../lib/preorder.ts");
const { STORE_HOURS_TEXT } = await import("../lib/store.ts");
const { useChristmasClosed } = await import("../components/chrome/ChristmasClosedNote.tsx");
const { default: Footer } = await import("../components/chrome/Footer.tsx");
const { ChoiceCard } = await import("../components/checkout/steps.tsx");
const { llmsLines } = await import("../lib/llms.ts");
const { renderToStaticMarkup } = await import("react-dom/server");
const { createElement } = await import("react");

const read = (p) => readFileSync(new URL(`../${p}`, import.meta.url), "utf8");
const catalog = { sealed: [], accessories: [], singles: [], games: [], freeShippingMinBRL: 0, soldOut: { sealed: [], singles: [], accessories: [] }, redirects: new Map() };

// Meio-dia em Brasília (UTC-3) de cada dia.
const DIA = { 24: "2026-12-24T15:00:00Z", 25: "2026-12-25T15:00:00Z", 26: "2026-12-26T15:00:00Z" };

test("o texto do aviso é o combinado", () => {
  assert.equal(CHRISTMAS_CLOSED_NOTE, "Natal: loja fechada em 25/12. Retirada até 24/12 às 20h ou a partir de 26/12.");
});

test("a regra: até 25/12 aparece, de 26/12 em diante não", () => {
  for (const d of ["2026-12-19", "2026-12-24", "2026-12-25"]) {
    assert.equal(showChristmasClosed(d), true, d);
  }
  for (const d of ["2026-12-26", "2026-12-31", "2027-01-02"]) {
    assert.equal(showChristmasClosed(d), false, d);
  }
});

test("a virada conta pela meia-noite de Brasília, não a de UTC", () => {
  // 26/12 às 02h59 UTC ainda é 25/12, 23h59 em Brasília.
  assert.equal(showChristmasClosed(storeToday(new Date("2026-12-26T02:59:00Z"))), true);
  assert.equal(showChristmasClosed(storeToday(new Date("2026-12-26T03:00:00Z"))), false);
});

// G953: de 24/12 às 20h em diante, a parte da retirada diz só "a partir de 26/12" (CHRISTMAS_CLOSED_NOTE_LATE).
for (const [dia, iso, visto, nota] of [
  [24, DIA[24], true, CHRISTMAS_CLOSED_NOTE],
  [24, "2026-12-24T23:30:00Z", true, CHRISTMAS_CLOSED_NOTE_LATE],
  [25, DIA[25], true, CHRISTMAS_CLOSED_NOTE_LATE],
  [26, DIA[26], false, CHRISTMAS_CLOSED_NOTE_LATE],
]) {
  test(`com a data simulada em ${iso}: rodapé, llms.txt e conferência do navegador`, async () => {
    await at(iso, async () => {
      assert.equal(storeToday(), `2026-12-${dia}`);
      const footer = renderToStaticMarkup(createElement(Footer));
      assert.equal(footer.includes(nota), visto, "rodapé");
      assert.equal(footer.includes("loja fechada em 25/12"), visto, "um aviso só");
      assert.ok(footer.includes(STORE_HOURS_TEXT), "o horário normal continua no rodapé");
      assert.equal(llmsLines(catalog).includes(`- ${nota}`), visto, "llms.txt");
      // Página montada antes (initial true), aberta neste dia: o navegador grava a conta de hoje.
      delete globalThis.__natalShow;
      assert.equal(useChristmasClosed(true), true);
      assert.equal(globalThis.__natalShow, visto, "o navegador refaz a conta");
    });
  });
}

test("o horário normal não muda", () => {
  assert.equal(STORE_HOURS_TEXT, "seg a sex, 13h às 20h; sáb, 13h às 22h; dom, 10h às 22h");
});

test("a opção Retirar só ganha o aviso: continua lá e selecionável", () => {
  const html = renderToStaticMarkup(
    createElement(ChoiceCard, {
      title: "Retirar em Goiânia-GO",
      lines: ["Você busca. Dia combinado pelo WhatsApp."],
      price: "GRATIS",
      note: CHRISTMAS_CLOSED_NOTE,
      selected: false,
      onSelect: () => {},
    }),
  );
  assert.ok(html.includes(CHRISTMAS_CLOSED_NOTE));
  assert.ok(html.includes('role="radio"') && !html.includes("disabled"));
  const checkout = read("components/checkout/CheckoutView.tsx");
  // O cartão inteiro, da const ao fim do JSX, sem janela fixa de letras: cabe details= e note= sem sair dele.
  const start = checkout.indexOf("const pickupCard =");
  const card = checkout.slice(start, checkout.indexOf("\n  );", start));
  assert.ok(start >= 0 && card.includes('title="Retirar em Goiânia-GO"'), "o cartão da retirada");
  assert.match(card, /const pickupCard = pickupOption && pickupAsCard && mode !== "vault" && \(/, "a condição de mostrar a opção é a de antes (#397: no cofre, só o cartão do cofre)");
  assert.match(card, /note=\{christmasClosed \? christmasClosedNote\(\) : \(newYearClosed \?\? undefined\)\}/);
  assert.match(card, /onSelect=\{\(\) => \{[^}]*showLocal\("pickup"\)/, "tocar na opção marca a retirada");
});

test("cada lugar que mostra o horário ou a retirada usa o mesmo aviso", () => {
  const lugares = {
    "components/chrome/Footer.tsx": "initial={showChristmasClosed()}",
    "app/loja/page.tsx": "initial={showChristmasClosed()}",
    "app/sobre/page.tsx": "initial={showChristmasClosed()}",
    "app/page.tsx": "initial={showChristmasClosed()}",
    "components/product/SealedDetailView.tsx": "<ChristmasClosedNote",
    "components/product/SingleDetailView.tsx": "<ChristmasClosedNote",
    "components/checkout/CheckoutView.tsx": "<ChristmasClosedNote",
    "components/checkout/OrderStatusView.tsx": "<ChristmasClosedNote",
  };
  for (const [p, trecho] of Object.entries(lugares)) {
    const src = read(p);
    assert.ok(src.includes(trecho), p);
    assert.ok(!src.includes("loja fechada em 25/12"), `${p}: o texto vem só de lib/christmas.ts`);
  }
});
