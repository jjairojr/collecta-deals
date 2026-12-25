import "./hooks.mjs";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { registerHooks } from "node:module";
import { fileURLToPath } from "node:url";
import test from "node:test";
import ts from "typescript";

// G1105: a caixa "Tá com dúvida se somos confiáveis?" (carrinho, checkout e pagamento) mostra o
// aviso do Natal que já existe (ChristmasClosedNote) logo abaixo do horário, enquanto
// showChristmasClosed valer. Sem texto novo e sem mudar o horário. De 26/12 em diante, a caixa
// fica igual à de antes (nem o aviso do Ano Novo entra). Só dado inventado, sem rede.

// Um React de mentira só para a caixa e para o aviso: "server" é o HTML do servidor e a 1ª pintura
// (sem efeitos); "mounted" roda os efeitos e pinta de novo até parar de mudar, como o navegador.
const STUB = `
  const st = () => globalThis.__g1105;
  export function useState(initial) {
    const s = st();
    if (!s || s.mode === "server") return [initial, () => {}];
    const i = s.i++;
    const v = i in s.slots ? s.slots[i] : initial;
    return [v, (nv) => { if (s.slots[i] !== nv) { s.slots[i] = nv; s.changed = true; } }];
  }
  export function useEffect(fn) { const s = st(); if (s && s.mode === "mounted") fn(); }
  export function useRef(v) { return { current: v ?? null }; }
`;
const STUBBED = ["/components/cart/TrustBlock.tsx", "/components/chrome/ChristmasClosedNote.tsx"];
registerHooks({
  resolve(spec, ctx, next) {
    if (spec === "react" && STUBBED.some((f) => ctx.parentURL?.endsWith(f))) {
      return { url: `data:text/javascript,${encodeURIComponent(STUB)}`, shortCircuit: true };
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
function at(iso, fn) {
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
    return fn();
  } finally {
    globalThis.Date = RealDate;
  }
}

const { CHRISTMAS_CLOSED_NOTE, CHRISTMAS_CLOSED_NOTE_LATE, newYearClosedNote, showChristmasClosed } = await import("../lib/christmas.ts");
const { STORE_HOURS_TEXT } = await import("../lib/store.ts");
const { TRUST_FACTS } = await import("../lib/trust.ts");
const { default: TrustBlock } = await import("../components/cart/TrustBlock.tsx");
const { renderToStaticMarkup } = await import("react-dom/server");
const { createElement } = await import("react");
const read = (p) => readFileSync(new URL(`../${p}`, import.meta.url), "utf8");
const esc = (s) => s.replace(/&/g, "&amp;");

function server(origin) {
  globalThis.__g1105 = { mode: "server" };
  try {
    return renderToStaticMarkup(createElement(TrustBlock, { origin }));
  } finally {
    delete globalThis.__g1105;
  }
}
// Guarda cada pintura: o aviso não pode piscar com o texto errado nem chegar uma pintura atrasado.
let pinturas = [];
function mounted(origin) {
  const s = (globalThis.__g1105 = { mode: "mounted", slots: {}, i: 0, changed: false });
  pinturas = [];
  try {
    for (let n = 0; n < 10; n++) {
      s.i = 0;
      s.changed = false;
      const html = renderToStaticMarkup(createElement(TrustBlock, { origin }));
      pinturas.push(html);
      if (!s.changed) return html;
    }
    throw new Error("os efeitos não param");
  } finally {
    delete globalThis.__g1105;
  }
}
const ORIGENS = ["carrinho", "checkout", "pagamento"];
const nota = (texto) => `<span class="block mt-1 font-bold text-white">${esc(texto)}</span>`;

// Instantes UTC; Brasília é UTC-3.
const DIAS = [
  ["24/12 12h", "2026-12-24T15:00:00Z", CHRISTMAS_CLOSED_NOTE],
  ["24/12 21h", "2026-12-25T00:00:00Z", CHRISTMAS_CLOSED_NOTE_LATE],
  ["25/12 0h", "2026-12-25T03:00:00Z", CHRISTMAS_CLOSED_NOTE_LATE],
  ["25/12 10h", "2026-12-25T13:00:00Z", CHRISTMAS_CLOSED_NOTE_LATE],
  ["25/12 23h59", "2026-12-26T02:59:00Z", CHRISTMAS_CLOSED_NOTE_LATE],
  ["26/12 0h", "2026-12-26T03:00:00Z", null],
  ["26/12 10h", "2026-12-26T13:00:00Z", null],
];

for (const [nome, iso, esperado] of DIAS) {
  test(`G1105 ${nome}: ${esperado ? "o aviso do Natal sob o horário" : "a caixa igual à de antes"}`, () => {
    at(iso, () => {
      assert.equal(showChristmasClosed(), esperado !== null);
      for (const origin of ORIGENS) {
        const html = mounted(origin);
        // O horário não muda.
        assert.ok(html.includes(esc(TRUST_FACTS.store)), origin);
        assert.ok(TRUST_FACTS.store.includes(STORE_HOURS_TEXT));
        if (esperado) {
          assert.equal(html.split(nota(esperado)).length - 1, 1, `${origin}: um aviso só`);
          // 1ª pintura igual à do servidor; da 2ª em diante, já o aviso certo, sem piscar o outro texto.
          assert.equal(pinturas[0], server(origin), origin);
          for (const p of pinturas.slice(1)) assert.ok(p.includes(nota(esperado)) && p.split("Natal:").length === 2, origin);
          // No item da loja: depois do "Ver endereço e mapa" e antes do CNPJ.
          const i = html.indexOf(nota(esperado));
          assert.ok(i > html.indexOf("Ver endereço e mapa</a>"), origin);
          assert.ok(i < html.indexOf(esc(TRUST_FACTS.company)), origin);
          assert.ok(html.slice(html.indexOf("Ver endereço e mapa</a>"), i) === "Ver endereço e mapa</a>", origin);
        } else {
          // Fora do Natal, a caixa é a mesma do servidor: sem aviso nenhum, nem o do Ano Novo.
          assert.ok(newYearClosedNote(), "em 26/12 o rodapé já tem o aviso do Ano Novo");
          assert.equal(html, server(origin), origin);
          assert.ok(!html.includes("Natal:"), origin);
          assert.ok(!html.includes(esc(newYearClosedNote())), origin);
        }
      }
    });
  });
}

test("G1105 hidratação: o HTML do servidor e a 1ª pintura são iguais em 24, 25 e 26/12", () => {
  for (const origin of ORIGENS) {
    const htmls = DIAS.map(([, iso]) => at(iso, () => server(origin)));
    for (const h of htmls) {
      assert.equal(h, htmls[0], origin);
      assert.ok(!h.includes("Natal:"), origin);
    }
    // E é a caixa de 26/12 já montada: o aviso só entra depois de montar.
    assert.equal(htmls[0], at("2026-12-26T13:00:00Z", () => mounted(origin)), origin);
  }
});

test("G1105 o código: o aviso que já existe, pela conta do navegador, sem texto novo", () => {
  const code = read("components/cart/TrustBlock.tsx");
  assert.match(code, /const christmasClosed = useChristmasClosed\(\);/);
  assert.match(code, /\{christmasClosed \? <ChristmasClosedNote initial pickup=\{pickupBeforeChristmas\(\)\} className="mt-1 font-bold text-white" \/> : null\}/);
  const semComentario = code.replace(/^\s*\/\/.*$/gm, "");
  assert.doesNotMatch(semComentario, /Natal|25\/12|26\/12|CHRISTMAS_|newYear|"[^"]*\d+h/);
  assert.equal((code.match(/<ChristmasClosedNote/g) ?? []).length, 1);
});
