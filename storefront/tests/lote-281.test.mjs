import "./hooks.mjs";
import test from "node:test";
import assert from "node:assert/strict";
import { registerHooks } from "node:module";
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import ts from "typescript";

// Lote 281 (G851, E340): title e description do /loja para o Google, texto principal do
// Designer escolhido pelo Lead. Só o metadata muda; a página na tela fica igual.
const NAVIGATION = `data:text/javascript,${encodeURIComponent(`
  export const useRouter = () => ({ push() {}, replace() {}, refresh() {}, prefetch() {}, back() {} });
  export const usePathname = () => "/loja";
  export const useSearchParams = () => new URLSearchParams();
  export const useParams = () => ({});
`)}`;
const IMAGE = "data:text/javascript,export default function Image() { return null; }";

registerHooks({
  resolve(spec, ctx, next) {
    if (spec === "next/navigation") {
      return { url: NAVIGATION, shortCircuit: true };
    }
    if (spec === "next/image") {
      return { url: IMAGE, shortCircuit: true };
    }
    if (spec === "next/link" || spec === "next/headers") {
      return next(`${spec}.js`, ctx);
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

const { metadata } = await import("../app/loja/page.tsx");
const { STORE_HOURS_TEXT, STORE_PHOTOS } = await import("../lib/store.ts");
const fonte = readFileSync(new URL("../app/loja/page.tsx", import.meta.url), "utf8");

const TITLE = "Loja TCG em Goiânia: Pokémon e One Piece";
const DESCRIPTION =
  "Loja física de TCG em Goiânia, no Setor Oeste (Galeria Badra). Compre no site e retire grátis. Seg a sex, 13h às 20h; sáb, 13h às 22h; dom, 10h às 22h.";

test("title do Designer, com TCG e Goiânia; na aba fica com o template do site", () => {
  assert.equal(metadata.title, TITLE);
  assert.equal(TITLE.length, 40);
  assert.equal(`${metadata.title} | Collecta`.length, 51);
  assert.match(metadata.title, /TCG/);
  assert.match(metadata.title, /Goiânia/);
});

test("description do Designer, com o horário de STORE_HOURS_TEXT e até 155 caracteres", () => {
  assert.equal(metadata.description, DESCRIPTION);
  assert.equal(metadata.description.length, 151);
  assert.ok(metadata.description.length <= 155);
  assert.ok(metadata.description.endsWith(` ${STORE_HOURS_TEXT.charAt(0).toUpperCase()}${STORE_HOURS_TEXT.slice(1)}.`));
  assert.match(metadata.description, /\. Seg a sex, 13h às 20h;/);
  // O horário não fica escrito à mão no metadata.
  const bloco = fonte.slice(fonte.indexOf("const LOJA_TITLE"), fonte.indexOf("function Panel"));
  assert.doesNotMatch(bloco, /13h|20h|22h|10h/);
  assert.match(bloco, /STORE_HOURS_TEXT/);
});

test("og e twitter com o mesmo texto: title com ' | Collecta' (G1223 V18-2) e a mesma description", () => {
  assert.equal(metadata.openGraph.title, `${TITLE} | Collecta`);
  assert.equal(metadata.openGraph.description, DESCRIPTION);
  assert.deepEqual(metadata.twitter, {
    card: "summary_large_image",
    title: `${TITLE} | Collecta`,
    description: DESCRIPTION,
    images: [STORE_PHOTOS[0].src],
  });
});

test("nada de data, preço, frete ou envio para todo o Brasil", () => {
  const textos = [metadata.title, metadata.description, metadata.openGraph.title, metadata.openGraph.description, metadata.twitter.title, metadata.twitter.description];
  for (const texto of textos) {
    assert.doesNotMatch(texto, /\d{1,2}\/\d{1,2}|natal|R\$|preço|frete|envio|entrega|todo o Brasil|desconto|promo/i);
  }
});

test("o resto do metadata fica como estava; og repete type, locale e siteName do layout", () => {
  assert.deepEqual(Object.keys(metadata).sort(), ["alternates", "description", "openGraph", "title", "twitter"]);
  assert.deepEqual(metadata.alternates, { canonical: "/loja" });
  const { title, description, ...og } = metadata.openGraph;
  assert.deepEqual(og, {
    url: "/loja",
    type: "website",
    siteName: "Collecta",
    locale: "pt_BR",
    images: [STORE_PHOTOS[0].src],
  });
});

test("a página na tela continua com o mesmo H1", () => {
  assert.match(fonte, /title="Loja de cartas TCG em Goiânia"\n\s+eyebrow="COLLECTA · GALERIA BADRA · SETOR OESTE"/);
  assert.match(fonte, /heading="h1"/);
});
