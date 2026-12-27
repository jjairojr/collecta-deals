import "./hooks.mjs";
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { registerHooks } from "node:module";
import { fileURLToPath } from "node:url";
import ts from "typescript";

// G1041 (E443): quem busca escreve "etb 30 anos". A Coleção Treinador Avançado diz "ETB" no
// title e na meta description, só pelo código: o nome do cadastro não muda. O catálogo é o
// recorte público do lote 168a, sem dado de cliente; o resto é dado inventado.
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

const { etbName, sealedProductTitle } = await import("../lib/titles.ts");
const { loadCatalog } = await import("../lib/catalog.ts");
const pagina = await import("../app/selado/[slug]/page.tsx");

const base = JSON.parse(readFileSync(new URL("./catalogo-168a.json", import.meta.url), "utf8"));
const usar = (dados) => {
  globalThis.fetch = async () => Response.json(dados);
};
const meta = (slug) => pagina.generateMetadata({ params: Promise.resolve({ slug }) });
const CTA = /cole[cç][aã]o treinador avan[cç]ado/i;
const ETBS = [
  "pokemon-etb-30-anos-ing",
  "pokemon-etb-30th-pokemon-center",
  "pokemon-etb-prismatic-evolution",
  "pokemon-ing-colecao-treinador-avancado-megaevolucao-2-fogo-fantasmagorico-pokemon-center",
  "pokemon-ing-colecao-treinador-avancado-megaevolucao-2-5-herois-excelsos-pokemon-center",
];

test("G1041.1: etbName põe (ETB) logo depois de Coleção Treinador Avançado", () => {
  assert.equal(etbName("Coleção Treinador Avançado - Celebração de 30 Anos"), "Coleção Treinador Avançado (ETB) - Celebração de 30 Anos");
  assert.equal(etbName("Colecao Treinador Avancado Inventada"), "Colecao Treinador Avancado (ETB) Inventada");
  assert.equal(etbName("coleção treinador avançado"), "coleção treinador avançado (ETB)");
  assert.equal(etbName("COLEÇÃO TREINADOR AVANÇADO X"), "COLEÇÃO TREINADOR AVANÇADO (ETB) X");
  // Só a 1ª vez, e nome que já diz ETB ou que não é Coleção Treinador Avançado fica igual.
  assert.equal(
    etbName("Coleção Treinador Avançado - Coleção Treinador Avançado Inventada"),
    "Coleção Treinador Avançado (ETB) - Coleção Treinador Avançado Inventada",
  );
  assert.equal(etbName("ETB Coleção Treinador Avançado Inventada"), "ETB Coleção Treinador Avançado Inventada");
  assert.equal(etbName("Coleção Treinador Avançado Inventada etb"), "Coleção Treinador Avançado Inventada etb");
  assert.equal(etbName("Elite Trainer Box Inventada"), "Elite Trainer Box Inventada");
  assert.equal(etbName("Booster Box Inventada"), "Booster Box Inventada");
  // "etbx" não é a sigla.
  assert.equal(etbName("Coleção Treinador Avançado etbx"), "Coleção Treinador Avançado (ETB) etbx");
});

test("G1041.2: as 5 Coleções Treinador Avançado dizem ETB no title e na description; o cadastro não muda", async () => {
  usar(base);
  const { sealed } = await loadCatalog();
  for (const slug of ETBS) {
    const item = sealed.find((s) => s.slug === slug);
    assert.ok(item, slug);
    assert.ok(CTA.test(item.name) && !/\betb\b/i.test(item.name), slug);
    const m = await meta(slug);
    assert.match(m.title.absolute, /^ETB /, slug);
    assert.ok(m.description.startsWith(`Comprar ${etbName(item.name)} lacrado na Collecta:`), slug);
    assert.ok(m.description.includes("Coleção Treinador Avançado (ETB)"), slug);
  }
  const m = await meta("pokemon-etb-30-anos-ing");
  // G1221: com a marca e os pacotes, "– Elite Trainer Box" (G1247) sai para caber em 60.
  // G1317: o nome e o title dizem "Inglês".
  assert.equal(m.title.absolute, "ETB Celebração de 30 Anos Inglês (9 pacotes) | Collecta");
  assert.equal(
    m.description,
    "Comprar Coleção Treinador Avançado (ETB) - Celebração de 30 Anos (Inglês) lacrado na Collecta: produto selado de Pokémon em Inglês, com lacre original. Retire na loja em Goiânia ou receba em todo o Brasil.",
  );
});

test("G1041.3: esgotada, a description também diz ETB", async () => {
  const slug = "pokemon-etb-30-anos-ing";
  const item = base.items.find((i) => i.slug === slug);
  usar({ ...base, items: base.items.filter((i) => i.slug !== slug), soldOut: [{ ...item, qty: 0 }] });
  const m = await meta(slug);
  assert.ok(m.description.startsWith("Coleção Treinador Avançado (ETB) - Celebração de 30 Anos (Inglês) está esgotado na Collecta."), m.description);
  assert.match(m.title.absolute, /^ETB Celebração de 30 Anos/);
});

test("G1041.4: os outros selados não mudam de title nem de description", async () => {
  usar(base);
  const { sealed } = await loadCatalog();
  const outros = sealed.filter((s) => !CTA.test(s.name));
  assert.ok(outros.length > 20);
  for (const s of outros) {
    const m = await meta(s.slug);
    assert.ok(!m.title.absolute.includes("(ETB)"), s.slug);
    assert.ok(!m.description.includes("(ETB)"), s.slug);
    assert.ok(m.description.startsWith(`Comprar ${s.name} lacrado`), s.slug);
  }
  // A Elite Trainer Box em inglês não é Coleção Treinador Avançado: fica como está.
  const pitch = await meta("pokemon-etb-pitch-black-ing");
  assert.ok(pitch.description.startsWith("Comprar Elite Trainer Box Pitch Black lacrado"), pitch.description);
});

test("G1041.5: fora do molde \"CTA - série - coleção\", o title também ganha (ETB)", () => {
  const item = (name, over = {}) => ({ game: "pokemon", gameLabel: "Pokémon", name, language: "Inglês", ...over });
  assert.deepEqual(sealedProductTitle(item("Coleção Treinador Avançado Inventada")), {
    absolute: "Coleção Treinador Avançado (ETB) Inventada | Collecta",
  });
  assert.deepEqual(sealedProductTitle(item("Coleção Treinador Avançado")), {
    absolute: "Coleção Treinador Avançado (ETB) · Pokémon | Collecta",
  });
  // O headline manda no title, como antes.
  assert.deepEqual(sealedProductTitle(item("Nome do cadastro", { headline: "Coleção Treinador Avançado X" })), {
    absolute: "Coleção Treinador Avançado (ETB) X · Pokémon | Collecta",
  });
  // Com ETB no nome, nada muda.
  assert.deepEqual(sealedProductTitle(item("ETB Inventada")), { absolute: "ETB Inventada · Pokémon | Collecta" });
});

test("G1041.6: nenhum title repetido entre as páginas de selado", async () => {
  usar(base);
  const { sealed } = await loadCatalog();
  const titles = new Map();
  for (const s of sealed) {
    const t = (await meta(s.slug)).title.absolute;
    assert.ok(!titles.has(t), `${t}: ${titles.get(t)} e ${s.slug}`);
    titles.set(t, s.slug);
  }
});

test("G1041.7: nome que já diz ETB não ganha outro (ETB), nem depois que o headline vira Elite Trainer Box", async () => {
  assert.equal(etbName("Elite Trainer Box Coleção Treinador Avançado - Inventada"), "Elite Trainer Box Coleção Treinador Avançado - Inventada");
  assert.equal(etbName("elite trainer box coleção treinador avançado"), "elite trainer box coleção treinador avançado");
  // "Elite Trainer" sem "Box" não é o nome inteiro: a regra segue a da busca do pedido.
  assert.equal(etbName("Coleção Treinador Avançado Elite Trainer"), "Coleção Treinador Avançado (ETB) Elite Trainer");
  const inventado = (slug, name, qty) => ({
    sku: `sealed|pokemon|${slug}|||`,
    slug,
    game: "pokemon",
    gameLabel: "Pokémon",
    kind: "sealed",
    number: "",
    name,
    set: "SEALED",
    qty,
    askBRL: 999.9,
    askUSD: 190,
    cardBRL: 1099.89,
    addedAt: "2026-12-01T00:00:00Z",
  });
  // Como o Reinado Delta: esgotado, com "(ETB)" no nome. E um à venda com ETB solto.
  const esgotado = inventado("pokemon-etb-inventada-esgotada", "(ING) Coleção Treinador Avançado (ETB) - Megaevolução Inventada - Reinado Inventado", 0);
  const avenda = inventado("pokemon-etb-inventada-avenda", "(ING) Coleção Treinador Avançado ETB - Inventada QA", 1);
  usar({ ...base, items: [...base.items, avenda], soldOut: [...(base.soldOut ?? []), esgotado] });
  const e = await meta(esgotado.slug);
  const v = await meta(avenda.slug);
  // G1247: o "(ETB)" do nome e o "Elite Trainer Box" da frente saem, e o title segue o molde
  // das ETB: "ETB" na frente, uma vez só, até 60.
  assert.equal(e.title.absolute, "ETB Reinado Inventado – Elite Trainer Box | Collecta");
  assert.equal(v.title.absolute, "ETB Inventada QA – Elite Trainer Box | Collecta");
  // A description usa o nome, que já diz ETB: fica igual.
  assert.ok(e.description.startsWith("Coleção Treinador Avançado (ETB) - Megaevolução Inventada - Reinado Inventado está esgotado"), e.description);
  assert.ok(v.description.startsWith("Comprar Coleção Treinador Avançado ETB - Inventada QA lacrado"), v.description);
  for (const t of [e.title.absolute, v.title.absolute]) {
    // G1247: "ETB" uma vez só, e "Elite Trainer Box" uma vez só (regra do Lead, 21881).
    assert.equal(t.match(/\betb\b/gi).length, 1, t);
    assert.equal(t.match(/elite trainer box/gi).length, 1, t);
  }
});
