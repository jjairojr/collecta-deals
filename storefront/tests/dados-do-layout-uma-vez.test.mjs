import "./hooks.mjs";
import test from "node:test";
import assert from "node:assert/strict";
import { registerHooks } from "node:module";
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import ts from "typescript";

// G1069: os blocos de dados estruturados do layout (Organization, WebSite, Store) vão uma vez só
// na página, mesmo quando o navegador a refaz inteira. Horário e prazos não mudam: o texto de cada
// bloco é o mesmo de antes.

// React de mentira, só para o componente: "cliente" é uma montagem só do navegador; "hidratacao"
// e "servidor" usam a conta do servidor, como o React faz.
const FAKE_REACT =
  "data:text/javascript," +
  encodeURIComponent(
    "export function useSyncExternalStore(s, get, server) { return globalThis.__g1069 === 'cliente' ? get() : server(); }" +
      "export function useState(init) { return [typeof init === 'function' ? init() : init, () => {}]; }",
  );

registerHooks({
  resolve(spec, ctx, next) {
    if (spec === "react" && ctx.parentURL?.includes("LayoutJsonLd.tsx?falso")) {
      return { url: FAKE_REACT, shortCircuit: true };
    }
    return next(spec, ctx);
  },
  load(url, ctx, next) {
    if (!url.split("?")[0].endsWith(".tsx")) {
      return next(url, ctx);
    }
    const { outputText } = ts.transpileModule(readFileSync(fileURLToPath(url.split("?")[0]), "utf8"), {
      compilerOptions: { jsx: ts.JsxEmit.ReactJSX, module: ts.ModuleKind.ESNext, target: ts.ScriptTarget.ES2022 },
    });
    return { format: "module", source: outputText, shortCircuit: true };
  },
});

const read = (file) => readFileSync(new URL(`../${file}`, import.meta.url), "utf8");
const { keepsServerCopy, jsonLdText, LAYOUT_JSONLD_IDS } = await import("../lib/layout-jsonld.ts");
const { storeJsonLd, organizationJsonLd, webSiteJsonLd } = await import("../lib/seo.ts");
const { default: LayoutJsonLd } = await import("../components/seo/LayoutJsonLd.tsx");
const { default: FakeLayoutJsonLd } = await import("../components/seo/LayoutJsonLd.tsx?falso");
const { createElement } = await import("react");
const { renderToStaticMarkup } = await import("react-dom/server");

// Página inventada: os blocos que o servidor já pôs, pelo id.
function withPage(blocks, fn) {
  const before = globalThis.document;
  globalThis.document = { getElementById: (id) => (id in blocks ? { textContent: blocks[id] } : null) };
  try {
    return fn();
  } finally {
    if (before === undefined) delete globalThis.document;
    else globalThis.document = before;
  }
}

function fakeRender(mode, props) {
  globalThis.__g1069 = mode;
  try {
    return FakeLayoutJsonLd(props);
  } finally {
    delete globalThis.__g1069;
  }
}

const TEXT = jsonLdText({ "@type": "Store", name: "Loja Inventada", specialOpeningHoursSpecification: [{ validFrom: "2026-12-25" }] });

test("a regra: só pula numa montagem do navegador, com o mesmo bloco já na página", () => {
  const same = { textContent: TEXT };
  assert.equal(keepsServerCopy(true, same, TEXT), true);
  assert.equal(keepsServerCopy(false, same, TEXT), false, "servidor e hidratação sempre montam");
  assert.equal(keepsServerCopy(true, null, TEXT), false, "sem bloco na página, monta");
  assert.equal(keepsServerCopy(true, { textContent: TEXT.replace("2026-12-25", "2026-12-26") }, TEXT), false, "texto diferente, monta");
  assert.equal(keepsServerCopy(true, { textContent: null }, TEXT), false);
  assert.equal(jsonLdText({ a: 1, b: "x" }), '{"a":1,"b":"x"}');
});

test("no servidor sai um <script> com id fixo e o texto inteiro do bloco", () => {
  const html = renderToStaticMarkup(createElement(LayoutJsonLd, { id: LAYOUT_JSONLD_IDS.store, text: TEXT }));
  assert.equal(html, `<script id="ld-store" type="application/ld+json">${TEXT}</script>`);
  // Mesmo com um bloco igual na página (o servidor não olha a página).
  const again = withPage({ "ld-store": TEXT }, () =>
    renderToStaticMarkup(createElement(LayoutJsonLd, { id: LAYOUT_JSONLD_IDS.store, text: TEXT })),
  );
  assert.equal(again, html);
});

test("quando o navegador refaz a página, o bloco que já está nela fica sozinho", () => {
  const props = { id: "ld-store", text: TEXT };
  // Montagem só do navegador, com o bloco do servidor na página: não entra outro.
  assert.equal(withPage({ "ld-store": TEXT }, () => fakeRender("cliente", props)), null);
  // Hidratação: monta igual ao servidor, mesmo com o bloco na página.
  const hydrated = withPage({ "ld-store": TEXT }, () => fakeRender("hidratacao", props));
  assert.equal(hydrated?.type, "script");
  assert.equal(hydrated.props.id, "ld-store");
  assert.equal(hydrated.props.type, "application/ld+json");
  assert.equal(hydrated.props.dangerouslySetInnerHTML.__html, TEXT);
  // Navegador sem o bloco na página, ou com outro texto: monta.
  assert.equal(withPage({}, () => fakeRender("cliente", props))?.type, "script");
  assert.equal(withPage({ "ld-other": TEXT }, () => fakeRender("cliente", props))?.type, "script");
  assert.equal(withPage({ "ld-store": "{}" }, () => fakeRender("cliente", props))?.type, "script");
  // Sem página (servidor): monta.
  assert.equal(fakeRender("servidor", props)?.type, "script");
});

test("o layout usa os três blocos com id fixo, com o mesmo texto de antes", () => {
  const layout = read("app/layout.tsx");
  assert.doesNotMatch(layout, /<JsonLd /);
  assert.match(layout, /<LayoutJsonLd id=\{LAYOUT_JSONLD_IDS\.organization\} text=\{jsonLdText\(organizationJsonLd\(catalog\.freeShippingMinBRL\)\)\} \/>/);
  assert.match(layout, /<LayoutJsonLd id=\{LAYOUT_JSONLD_IDS\.website\} text=\{jsonLdText\(webSiteJsonLd\(\)\)\} \/>/);
  assert.match(layout, /<LayoutJsonLd id=\{LAYOUT_JSONLD_IDS\.store\} text=\{jsonLdText\(storeJsonLd\(\)\)\} \/>/);
  assert.equal(new Set(Object.values(LAYOUT_JSONLD_IDS)).size, 3, "um id para cada bloco");
  // O texto é o JSON de sempre: nada muda no horário nem no Natal.
  for (const ld of [storeJsonLd("2026-12-24"), organizationJsonLd(0), webSiteJsonLd()]) {
    assert.equal(jsonLdText(ld), JSON.stringify(ld));
  }
  // O componente roda no navegador e decide uma vez, na montagem.
  const source = read("components/seo/LayoutJsonLd.tsx");
  assert.match(source, /^"use client";/);
  assert.match(source, /useState\(\(\) =>/);
});
