import "./hooks.mjs";
import test from "node:test";
import assert from "node:assert/strict";
import { registerHooks } from "node:module";
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { createElement } from "react";
import ts from "typescript";

// O componente é .tsx: transpila na hora, como nos outros testes de componente.
registerHooks({
  resolve(spec, ctx, next) {
    return next(spec === "next/link" ? "next/link.js" : spec, ctx);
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

// G1221: texto próprio da Booster Box OP18 (Designer, design.md "G1221"; FAQ 2 na versão
// neutra do Lead). Só a box muda: "O que vem", o bloco "Sobre a caixa" e 3 perguntas.
// O pacote fica como está.
const catalogo = JSON.parse(readFileSync(new URL("./catalogo-168a.json", import.meta.url), "utf8"));
process.env.STOREFRONT_API = "https://teste.invalid";
process.env.STOREFRONT_TOKEN = "teste";
globalThis.fetch = async (url) =>
  new URL(String(url)).pathname === "/api/storefront"
    ? new Response(JSON.stringify(catalogo), { headers: { "content-type": "application/json" } })
    : new Response("", { status: 404 });

const guide = await import("../lib/sealed-guide.ts");
const { collectionOf, collectionItems, contentsOf } = guide;
const { productFaq } = await import("../lib/sealed-faq.ts");
const { sealedPacks } = await import("../lib/titles.ts");
const { SealedCollectionAbout } = await import("../components/sealed/SealedExtras.tsx");
const { renderToStaticMarkup } = await import("react-dom/server");
const { loadCatalog } = await import("../lib/catalog.ts");
const { sealed } = await loadCatalog();

const BOX = "onepiece-booster-box-one-piece-op18-the-dominance-of-god";
const PACK = "onepiece-booster-one-piece-op18-the-dominance-of-god";
const box = sealed.find((s) => s.slug === BOX);
const pack = sealed.find((s) => s.slug === PACK);
const op18 = collectionOf(box);
const othersOf = (item) => collectionItems(op18, sealed).filter((s) => s.slug !== item.slug);

const QUE_VEM =
  "24 pacotes com 12 cartas cada, 288 no total. Em inglês. Os pacotes vêm dentro da caixa display fechada, com o lacre original de fábrica.";
const SOBRE =
  "A Booster Box OP18 é a caixa fechada da coleção The Dominance of God em inglês, com os 24 pacotes de uma vez. É para quem quer abrir a caixa inteira, montar deck com as cartas novas de Water Seven e dos Holy Knights of God, ou guardar a caixa lacrada. Ela sai da loja com o lacre de fábrica conferido.";
const SOBRE_PACOTE = "Quem quer só experimentar a coleção acha o pacote avulso logo abaixo, em Mais produtos de OP18.";
const FAQ_BOX = [
  [
    "Booster Box ou pacote avulso de OP18: qual escolher?",
    "A Booster Box traz 24 pacotes na caixa fechada. É para quem vai abrir muitos pacotes de uma vez ou quer a caixa inteira lacrada. O pacote avulso é 1 pacote de 12 cartas e serve para experimentar a coleção. Os dois são da mesma edição em inglês.",
  ],
  [
    "A caixa vem fechada?",
    "Vem. A caixa sai daqui com o lacre original de fábrica intacto, conferido antes do envio, e vai em embalagem reforçada com código de rastreio. Os 24 pacotes ficam dentro dela até você abrir.",
  ],
  [
    "Dá para abrir a caixa e montar deck com ela?",
    "Dá. São 288 cartas da OP18 de uma vez, todas em inglês, um dos idiomas mais usados para jogar no Brasil. Saint Gunko e Saint Shamrock estreiam no jogo nesta coleção.",
  ],
];

test("G1221: a box e o pacote estão no recorte, os dois no OP18", () => {
  assert.ok(box && pack);
  assert.equal(op18?.slug, "op18");
  assert.equal(collectionOf(pack)?.slug, "op18");
});

test("G1221: o 'O que vem' da box é o novo e ainda dá '(24 pacotes)' ao título", () => {
  assert.equal(contentsOf(box), QUE_VEM);
  assert.equal(sealedPacks(box), "(24 pacotes)");
});

test("G1221: 'Sobre a caixa' só na box; a frase do pacote só quando ele está à venda ao lado", () => {
  assert.equal(typeof guide.aboutOf, "function");
  assert.ok(othersOf(box).some((s) => s.slug === PACK), "o pacote está em Mais produtos de OP18");
  assert.equal(guide.aboutOf(box, othersOf(box)), `${SOBRE} ${SOBRE_PACOTE}`);
  // Pacote esgotado (fora dos outros à venda): a página não aponta para ele.
  assert.equal(guide.aboutOf(box, othersOf(box).filter((s) => s.slug !== PACK)), SOBRE);
  assert.equal(guide.aboutOf(pack, othersOf(pack)), undefined);
});

test("G1221: as 3 perguntas da box vêm depois de 'O que vem no...' e antes de 'Os produtos selados são originais?'", () => {
  const qs = productFaq(box, op18).map((f) => f.q);
  const queVem = qs.indexOf(`O que vem no ${box.headline ?? box.name}?`);
  const originais = qs.indexOf("Os produtos selados são originais?");
  assert.ok(queVem >= 0 && originais > queVem);
  assert.deepEqual(qs.slice(queVem + 1, queVem + 4), FAQ_BOX.map(([q]) => q));
  for (const [q, a] of FAQ_BOX) {
    assert.equal(productFaq(box, op18).find((f) => f.q === q)?.a, a, q);
  }
  // Versão neutra do Lead: sem citar revenda.
  assert.ok(!productFaq(box, op18).some((f) => /revend/i.test(`${f.q} ${f.a}`)));
});

test("G1221: o pacote não muda (O que vem, Sobre e FAQ)", () => {
  assert.equal(contentsOf(pack), "1 pacote com 12 cartas. Em inglês.");
  assert.deepEqual(guide.extraFaqOf(pack), []);
  assert.deepEqual(
    productFaq(pack, op18).map((f) => f.q),
    [
      `Quanto custa o ${pack.headline ?? pack.name}?`,
      `O que vem no ${pack.headline ?? pack.name}?`,
      "Quando foi lançada OP18?",
      "Os produtos selados são originais?",
      "Qual a diferença entre selado em português, inglês, japonês e chinês?",
      "Como é o envio dos selados?",
      "Como pagar?",
    ],
  );
  const html = renderToStaticMarkup(createElement(SealedCollectionAbout, { collection: op18, item: pack, siblings: 2, others: othersOf(pack) }));
  assert.ok(!html.includes("Sobre a caixa"));
});

test("G1221: a página da box mostra 'Sobre a caixa' acima de 'Sobre OP18'", () => {
  const html = renderToStaticMarkup(createElement(SealedCollectionAbout, { collection: op18, item: box, siblings: 2, others: othersOf(box) }));
  const caixa = html.indexOf("Sobre a caixa");
  const colecao = html.indexOf("Sobre <!-- -->OP18") >= 0 ? html.indexOf("Sobre <!-- -->OP18") : html.indexOf("Sobre OP18");
  assert.ok(caixa >= 0 && colecao > caixa, "Sobre a caixa vem antes de Sobre OP18");
  assert.ok(html.includes(SOBRE_PACOTE));
});

test("G1221: texto novo sem travessão", () => {
  for (const t of [QUE_VEM, SOBRE, SOBRE_PACOTE, ...FAQ_BOX.flat()]) {
    assert.ok(!t.includes("—"), t);
  }
});
