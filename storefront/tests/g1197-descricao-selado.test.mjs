import "./hooks.mjs";
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { registerHooks } from "node:module";
import { fileURLToPath } from "node:url";
import ts from "typescript";

// G1197 (design.md, 15ª volta): a descrição do selado passava de 155 e o Google cortava antes do
// preço. Agora vem por opções, como a carta (cardDescription), até 155. O nome e o preço ficam
// sempre; o preço só onde já tinha (KEPT_UNTIL_168B), sempre "no Pix". Esgotado igual.
// O catálogo é o recorte público do lote 168a; o resto é dado inventado. Nenhum preço muda.
process.env.STOREFRONT_API = "https://teste.invalid";
process.env.STOREFRONT_TOKEN = "teste";

// A página do selado é .tsx: sem o roteador e a imagem do Next, como no teste do lote 168a.
const NAVIGATION = `data:text/javascript,${encodeURIComponent(`
  export const useRouter = () => ({ push() {}, replace() {}, refresh() {}, prefetch() {}, back() {} });
  export const usePathname = () => "/";
  export const useSearchParams = () => new URLSearchParams();
  export const useParams = () => ({});
  export const notFound = () => { throw new Error("NEXT_NOT_FOUND"); };
  export const redirect = (to) => { throw new Error("NEXT_REDIRECT " + to); };
  export const permanentRedirect = redirect;
`)}`;
const IMAGE = `data:text/javascript,${encodeURIComponent(
  "export default function Image() { return null; } export function getImageProps(p) { return { props: { src: p.src, alt: p.alt } }; }",
)}`;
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


const { DESCRIPTION_MAX, etbName, sealedProductDescription } = await import("../lib/titles.ts");
const { KEPT_UNTIL_168B } = await import("../lib/kept-until-168b.ts");
const { brl } = await import("../lib/format.ts");
const { loadCatalog } = await import("../lib/catalog.ts");
const pagina = await import("../app/selado/[slug]/page.tsx");

const base = JSON.parse(readFileSync(new URL("./catalogo-168a.json", import.meta.url), "utf8"));
const usar = (dados) => {
  globalThis.fetch = async () => Response.json(dados);
};
const meta = async (slug) => (await pagina.generateMetadata({ params: Promise.resolve({ slug }) })).description;
const JP = "pokemon-30th-booster-jp";
const BOX = "pokemon-30th-jap-booster-box";
const RETIRE = "Retire na loja em Goiânia ou receba em todo o Brasil.";
const ENVIO = "Envio para todo o Brasil.";
const inventado = (name, over = {}) => ({
  game: "pokemon",
  gameLabel: "Pokémon",
  name,
  language: "Português",
  price: 9990,
  ...over,
});

test("o 30 JP: o texto do Designer, letra por letra, com R$ 54,90", async () => {
  usar({ ...base, items: base.items.map((i) => (i.slug === JP ? { ...i, askBRL: 54.9 } : i)) });
  const d = await meta(JP);
  assert.equal(
    d,
    "Booster coleção de 30 Anos Japonês (30th Celebration, M6a) lacrado, R$ 54,90 no Pix. Em estoque. Retire na loja em Goiânia ou receba em todo o Brasil.",
  );
  assert.equal(d.length, 150);
});

test("todo selado do catálogo de teste, à venda, com até 155 e o nome no começo", async () => {
  usar(base);
  const { sealed } = await loadCatalog();
  assert.ok(sealed.length > 40, `${sealed.length} selados`);
  let longos = 0;
  for (const s of sealed) {
    const d = await meta(s.slug);
    assert.ok(d.length <= DESCRIPTION_MAX, `${d.length}: ${d}`);
    assert.ok(d.startsWith(`${etbName(s.name)} `), d);
    assert.ok(/ lacrado[,.]/.test(d), d);
    if (!d.includes(RETIRE)) {
      longos++;
    }
  }
  // Há selado que só coube encurtando: a regra corta de verdade.
  assert.ok(longos > 0);
});

test("o preço só no KEPT_UNTIL_168B, sempre com \"no Pix\"; nos outros, nenhum R$", async () => {
  usar(base);
  const { sealed } = await loadCatalog();
  for (const s of sealed) {
    const d = await meta(s.slug);
    if (KEPT_UNTIL_168B.has(s.slug)) {
      assert.ok(d.includes(`, ${brl(s.price)} no Pix.`), d);
    } else {
      assert.doesNotMatch(d, /R\$/, d);
    }
    assert.doesNotMatch(d, /\bpor R\$/, d);
  }
  assert.ok(KEPT_UNTIL_168B.has(BOX));
  assert.equal(
    await meta(BOX),
    "Booster Box Coleção 30 Anos Japonesa (30th Celebration, M6a) lacrado, R$ 1.199,00 no Pix. Em estoque. Retire na loja em Goiânia ou receba em todo o Brasil.",
  );
});

test("a ordem do corte: a retirada vira o envio, sai o formato, sai o envio; nome e preço ficam", () => {
  const curto = inventado("Booster Inventado", { format: "Booster" });
  assert.equal(
    sealedProductDescription(curto, true),
    `Booster Inventado lacrado, Booster de Pokémon em Português, R$ 99,90 no Pix. Em estoque. ${RETIRE}`,
  );
  assert.equal(sealedProductDescription(curto, false), `Booster Inventado lacrado, Booster de Pokémon em Português. Em estoque. ${RETIRE}`);
  // 1º corte: a retirada vira "Envio para todo o Brasil.".
  const medio = inventado("Box Coleção Inventada Com Um Nome Comprido de Teste", { format: "Box Coleção" });
  const dm = sealedProductDescription(medio, true);
  assert.equal(dm, `Box Coleção Inventada Com Um Nome Comprido de Teste lacrado, Box Coleção de Pokémon em Português, R$ 99,90 no Pix. Em estoque. ${ENVIO}`);
  assert.ok(dm.length <= DESCRIPTION_MAX && `${dm.slice(0, -ENVIO.length)}${RETIRE}`.length > DESCRIPTION_MAX);
  // 2º corte: sai o formato.
  const longo = inventado("Box Coleção Inventada Com Um Nome Bem Mais Comprido Para o Teste de Corte", { format: "Box Coleção" });
  assert.equal(sealedProductDescription(longo, true), `${longo.name} lacrado, R$ 99,90 no Pix. Em estoque. ${ENVIO}`);
  // 3º: sai o envio; 4º: sai o "Em estoque".
  const enorme = inventado(`Box ${"Nome Muito Comprido ".repeat(5).trim()}`, { format: "Box" });
  assert.equal(sealedProductDescription(enorme, true), `${enorme.name} lacrado, R$ 99,90 no Pix. Em estoque.`);
  const gigante = inventado(`Box ${"Nome Muito Comprido ".repeat(6).trim()}`, { format: "Box" });
  assert.equal(sealedProductDescription(gigante, true), `${gigante.name} lacrado, R$ 99,90 no Pix.`);
  // Nem o nome sozinho cabe: nome e preço ficam inteiros.
  const sempre = inventado(`Box ${"Nome Muito Comprido ".repeat(9).trim()}`);
  const ds = sealedProductDescription(sempre, true);
  assert.equal(ds, `${sempre.name} lacrado, R$ 99,90 no Pix.`);
  assert.ok(ds.length > DESCRIPTION_MAX);
});

test("sem formato diz produto selado; a pré-venda não diz Em estoque; ETB segue", () => {
  assert.equal(
    sealedProductDescription(inventado("Inventado"), false),
    `Inventado lacrado, produto selado de Pokémon em Português. Em estoque. ${RETIRE}`,
  );
  assert.equal(
    sealedProductDescription(inventado("Inventado", { language: undefined, badge: "PRE-VENDA" }), false),
    `Inventado lacrado, produto selado de Pokémon. Em pré-venda. ${RETIRE}`,
  );
  assert.ok(sealedProductDescription(inventado("Coleção Treinador Avançado - Inventada"), false).startsWith("Coleção Treinador Avançado (ETB) - Inventada lacrado"));
});

test("esgotado igual a hoje", async () => {
  const slug = "pokemon-etb-30-anos-ing";
  const item = base.items.find((i) => i.slug === slug);
  usar({ ...base, items: base.items.filter((i) => i.slug !== slug), soldOut: [{ ...item, qty: 0 }] });
  assert.equal(
    await meta(slug),
    "Coleção Treinador Avançado (ETB) - Celebração de 30 Anos está esgotado na Collecta. Pergunte pelo WhatsApp se vai voltar ao estoque.",
  );
  const jp = base.items.find((i) => i.slug === JP);
  usar({ ...base, items: base.items.filter((i) => i.slug !== JP), soldOut: [{ ...jp, qty: 0 }] });
  assert.equal(
    await meta(JP),
    "Booster coleção de 30 Anos Japonês está esgotado na Collecta. Último preço R$ 55,90. Pergunte pelo WhatsApp se vai voltar ao estoque.",
  );
});
