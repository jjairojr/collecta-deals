import "./hooks.mjs";
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { registerHooks } from "node:module";
import { fileURLToPath } from "node:url";
import ts from "typescript";

// G1241: o servidor passa a gravar formerSlugs quando uma carta troca de jogo e
// quando lotes são juntados (o lote que fica guarda os slugs dos que somem). O
// site leva cada endereço antigo com 308 para o endereço atual, de carta e de
// selado, como já fazia com acessório (G1035). Um endereço que tem página não
// muda de dono. Só dado inventado.
process.env.STOREFRONT_API = "https://teste.invalid";

// As páginas são .tsx: sem o roteador e a imagem do Next. O 308 do Next vem do
// permanentRedirect; o redirect comum daria 307. Os dois ficam diferentes aqui.
const NAVIGATION = `data:text/javascript,${encodeURIComponent(`
  export const useRouter = () => ({ push() {}, replace() {}, refresh() {}, prefetch() {}, back() {} });
  export const usePathname = () => "/";
  export const useSearchParams = () => new URLSearchParams();
  export const useParams = () => ({});
  export const notFound = () => { throw new Error("NEXT_NOT_FOUND"); };
  export const redirect = (to) => { throw new Error("NEXT_REDIRECT 307 " + to); };
  export const permanentRedirect = (to) => { throw new Error("NEXT_REDIRECT 308 " + to); };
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

const { loadCatalog, loadSingleDetail, loadSealedDetail } = await import("../lib/catalog.ts");
const carta = await import("../app/carta/[slug]/page.tsx");
const selado = await import("../app/selado/[slug]/page.tsx");

const cru = (slug, name, mais = {}) => ({
  sku: `carta|${slug}`, game: "pokemon", gameLabel: "Pokémon", slug, name, number: "010",
  set: "", qty: 1, askBRL: 30, imageURL: `/uploads/${slug}.webp`, addedAt: "2026-12-01", ...mais,
});
const caixa = (slug, name, mais = {}) =>
  cru(slug, name, { kind: "sealed", sku: `sealed|${slug}`, number: "", askBRL: 700, ...mais });

// Carta que trocou de jogo: o slug leva o jogo, então o endereço mudou.
const TROCOU_ANTES = "pokemon-carta-trocada-010-nm";
const TROCOU = "onepiece-carta-trocada-010-nm";
// Lotes juntados: o que fica guarda os slugs dos que somem.
const SUMIU = "pokemon-booster-box-inventada-lote-b";
const FICA = "pokemon-booster-box-inventada";
// Carta esgotada que trocou de jogo: leva para a página de esgotada.
const ESGOTOU_ANTES = "pokemon-carta-esgotada-020-nm";
const ESGOTOU = "onepiece-carta-esgotada-020-nm";

const base = () => ({
  items: [
    cru(TROCOU, "Carta Trocada", { game: "onepiece", gameLabel: "One Piece", formerSlugs: [TROCOU_ANTES] }),
    caixa(FICA, "Booster Box Inventada", { formerSlugs: [SUMIU] }),
    cru("pokemon-carta-viva-030-nm", "Carta Viva", { number: "030" }),
  ],
  soldOut: [
    cru(ESGOTOU, "Carta Esgotada", { game: "onepiece", gameLabel: "One Piece", number: "020", qty: 0, formerSlugs: [ESGOTOU_ANTES] }),
    caixa("pokemon-caixa-esgotada", "Caixa Esgotada", { qty: 0 }),
  ],
});
const usar = (dados) => {
  globalThis.fetch = async () => Response.json(dados);
};
const caminhos = async (dados) => {
  usar(dados);
  return Object.fromEntries((await loadCatalog()).redirects);
};
const params = (slug) => ({ params: Promise.resolve({ slug }), searchParams: Promise.resolve({}) });
const erro = async (pagina, slug) => {
  try {
    await pagina.default(params(slug));
  } catch (e) {
    return e.message;
  }
  return "sem erro";
};

test("G1241.1: carta que trocou de jogo dá 308 do endereço antigo para o atual", async () => {
  const dados = base();
  assert.equal((await caminhos(dados))[TROCOU_ANTES], `/carta/${TROCOU}`);
  usar(dados);
  assert.deepEqual(await loadSingleDetail(TROCOU_ANTES), { redirect: `/carta/${TROCOU}` });
  usar(dados);
  assert.equal(await erro(carta, TROCOU_ANTES), `NEXT_REDIRECT 308 /carta/${TROCOU}`);
  usar(dados);
  assert.equal((await loadSingleDetail(TROCOU)).item.slug, TROCOU);
});

test("G1241.2: selado de lotes juntados dá 308 do slug que sumiu para o que fica", async () => {
  const dados = base();
  assert.equal((await caminhos(dados))[SUMIU], `/selado/${FICA}`);
  usar(dados);
  assert.deepEqual(await loadSealedDetail(SUMIU), { redirect: `/selado/${FICA}` });
  usar(dados);
  assert.equal(await erro(selado, SUMIU), `NEXT_REDIRECT 308 /selado/${FICA}`);
  usar(dados);
  assert.equal((await loadSealedDetail(FICA)).item.slug, FICA);
});

test("G1241.3: o endereço antigo de uma esgotada leva à página da esgotada", async () => {
  const dados = base();
  assert.equal((await caminhos(dados))[ESGOTOU_ANTES], `/carta/${ESGOTOU}`);
  usar(dados);
  assert.equal(await erro(carta, ESGOTOU_ANTES), `NEXT_REDIRECT 308 /carta/${ESGOTOU}`);
});

test("G1241.4: endereço que tem página não redireciona", async () => {
  const dados = base();
  // Os dois lotes dizem que já tiveram o endereço de outro produto, à venda e esgotado.
  dados.items[0].formerSlugs = [TROCOU_ANTES, "pokemon-carta-viva-030-nm", "pokemon-caixa-esgotada"];
  dados.items[1].formerSlugs = [SUMIU, "pokemon-carta-viva-030-nm", TROCOU];
  const r = await caminhos(dados);
  assert.deepEqual(r, { [TROCOU_ANTES]: `/carta/${TROCOU}`, [SUMIU]: `/selado/${FICA}`, [ESGOTOU_ANTES]: `/carta/${ESGOTOU}` });
  usar(dados);
  assert.equal((await loadSingleDetail("pokemon-carta-viva-030-nm")).item.slug, "pokemon-carta-viva-030-nm");
  usar(dados);
  assert.equal((await loadSingleDetail(TROCOU)).item.slug, TROCOU);
  usar(dados);
  const esgotada = await loadSealedDetail("pokemon-caixa-esgotada");
  assert.equal(esgotada.item.slug, "pokemon-caixa-esgotada");
  assert.equal(esgotada.item.soldOut, true);
});

test("G1241.5: sem o campo, nada muda; endereço desconhecido segue 404", async () => {
  const dados = base();
  const sem = {
    items: dados.items.map(({ formerSlugs, ...it }) => it),
    soldOut: dados.soldOut.map(({ formerSlugs, ...it }) => it),
  };
  assert.deepEqual(await caminhos(sem), {});
  usar(sem);
  const a = await loadCatalog();
  usar(dados);
  const b = await loadCatalog();
  assert.deepEqual(
    [a.singles, a.sealed, a.accessories, a.soldOut].map((l) => JSON.stringify(l)),
    [b.singles, b.sealed, b.accessories, b.soldOut].map((l) => JSON.stringify(l)),
  );
  usar(sem);
  assert.equal(await erro(carta, TROCOU_ANTES), "NEXT_NOT_FOUND");
  usar(dados);
  assert.equal(await erro(carta, "pokemon-carta-que-nunca-existiu-999-nm"), "NEXT_NOT_FOUND");
});
