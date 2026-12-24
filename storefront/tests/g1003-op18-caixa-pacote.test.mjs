import "./hooks.mjs";
import test from "node:test";
import assert from "node:assert/strict";
import { registerHooks } from "node:module";
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import ts from "typescript";

// G1003 ampliada (review/design.md, "G1052 + G1003 OP18", parte 2). A caixa OP18 leva ao pacote
// avulso ("Prefere 1 pacote?") e o pacote leva à caixa ("Prefere a caixa?"), com o preço no Pix
// do sistema. A linha fica logo abaixo do COMPRAR AGORA, para o botão não descer; a 30 Anos JP
// muda junto e ganha a volta. Catálogo inventado: os preços daqui não são os da loja.

const JSX = import.meta.resolve("react/jsx-runtime");
const LINK = `data:text/javascript,import{jsx}from"${JSX}";export default function Link({href,children,className}){return jsx("a",{href,className,children})}`;
const IMAGE = "data:text/javascript,export default()=>null;export function getImageProps(){return{props:{}}}";
const NAV = "data:text/javascript,export function useRouter(){return{push(){},replace(){},prefetch(){}}}export function usePathname(){return\"/\"}export function useSearchParams(){return new URLSearchParams()}";
const CART = "data:text/javascript,export function useCart(){return{add(){return 0},ensure(){return 0},lines:[]}}";

registerHooks({
  resolve(spec, ctx, next) {
    if (spec === "next/link") return { url: LINK, shortCircuit: true };
    if (spec === "next/image") return { url: IMAGE, shortCircuit: true };
    if (spec === "next/navigation") return { url: NAV, shortCircuit: true };
    if (spec === "@/lib/cart") return { url: CART, shortCircuit: true };
    return next(spec, ctx);
  },
  load(url, ctx, next) {
    if (!url.endsWith(".tsx")) return next(url, ctx);
    const { outputText } = ts.transpileModule(readFileSync(fileURLToPath(url), "utf8"), {
      compilerOptions: { jsx: ts.JsxEmit.ReactJSX, module: ts.ModuleKind.ESNext, target: ts.ScriptTarget.ES2022 },
    });
    return { format: "module", source: outputText, shortCircuit: true };
  },
});

const { singlePackOf, boxOfPack, pairLinkOf } = await import("../lib/sealed-guide.ts");
const { default: SealedDetailView } = await import("../components/product/SealedDetailView.tsx");
const { renderToStaticMarkup } = await import("react-dom/server");
const { createElement } = await import("react");

const ler = (arquivo) => readFileSync(new URL(`../${arquivo}`, import.meta.url), "utf8");
const pagina = ler("components/product/SealedDetailView.tsx");
const rota = ler("app/selado/[slug]/page.tsx");
const guia = ler("lib/sealed-guide.ts");

const CAIXA = "onepiece-booster-box-one-piece-op18-the-dominance-of-god";
const PACOTE = "onepiece-booster-one-piece-op18-the-dominance-of-god";
const CASE = "onepiece-case-one-piece-op18-the-dominance-of-god";
const DOUBLE = "onepiece-double-pack-one-piece-op18-the-dominance-of-god";
const CAIXA_30 = "pokemon-30th-jap-booster-box";
const PACOTE_30 = "pokemon-30th-booster-jp";

const selado = (slug, name, price, extra = {}) => ({
  kind: "sealed",
  slug,
  sku: `sku-${slug}`,
  game: slug.startsWith("pokemon") ? "pokemon" : "onepiece",
  gameLabel: slug.startsWith("pokemon") ? "Pokémon" : "One Piece",
  name,
  set: "OP18",
  meta: "Selado",
  price,
  qty: 3,
  ...extra,
});
const caixa = (extra) => selado(CAIXA, "Booster Box One Piece OP18 Inventada", 80000, extra);
const pacote = (extra) => selado(PACOTE, "Booster One Piece OP18 Inventado", 3500, extra);
const caseOp18 = (extra) => selado(CASE, "Case One Piece OP18 Inventado", 1500000, extra);
const double = (extra) => selado(DOUBLE, "ONE PIECE OP 18 Inventado DOUBLE PACK", 9000, extra);
const catalogo = (...itens) => (itens.length ? itens : [caixa(), pacote(), caseOp18(), double()]);

/** A página do selado, renderizada como o servidor manda, com o par que a rota passa. */
function render(item, sealed) {
  const detalhe = { ...item, stockLeft: 3, stockTotal: 3, specs: [] };
  return renderToStaticMarkup(
    createElement(SealedDetailView, { item: detalhe, pairLink: pairLinkOf(item, sealed) }),
  ).replace(/\u00a0/g, " ");
}
const linhas = (html) => [...html.matchAll(/<a href="([^"]*)"[^>]*>(Prefere[^<]*)<\/a>/g)].map((m) => [m[1], m[2]]);

test("G1003.1: a página da caixa OP18 mostra \"Prefere 1 pacote? R$ 35,00 no Pix ›\", com link para o pacote", () => {
  const html = render(caixa(), catalogo());
  assert.deepEqual(linhas(html), [[`/selado/${PACOTE}`, "Prefere 1 pacote? R$ 35,00 no Pix ›"]]);
  assert.deepEqual(pairLinkOf(caixa(), catalogo()), { slug: PACOTE, price: 3500, label: "Prefere 1 pacote?" });
  // A rota passa o par da página para a vista.
  assert.match(rota, /pairLink=\{pairLinkOf\(item, sealed\)\}/);
});

test("G1003.2: a página do pacote OP18 mostra \"Prefere a caixa? R$ 800,00 no Pix ›\", com link para a caixa", () => {
  const html = render(pacote(), catalogo());
  assert.deepEqual(linhas(html), [[`/selado/${CAIXA}`, "Prefere a caixa? R$ 800,00 no Pix ›"]]);
  assert.deepEqual(boxOfPack(pacote(), catalogo()), { slug: CAIXA, price: 80000 });
  // O pacote não tem pacote avulso: o rótulo de lá não aparece aqui.
  assert.equal(singlePackOf(pacote(), catalogo()), undefined);
  assert.doesNotMatch(html, /Prefere 1 pacote/);
});

test("G1003.3: o preço vem do sistema: 3790 no pacote dá \"R$ 37,90\" na caixa, sem número no código", () => {
  assert.deepEqual(linhas(render(caixa(), catalogo(caixa(), pacote({ price: 3790 })))), [
    [`/selado/${PACOTE}`, "Prefere 1 pacote? R$ 37,90 no Pix ›"],
  ]);
  assert.deepEqual(linhas(render(pacote(), catalogo(caixa({ price: 81990 }), pacote()))), [
    [`/selado/${CAIXA}`, "Prefere a caixa? R$ 819,90 no Pix ›"],
  ]);
  // O Pix, não o cartão.
  assert.equal(pairLinkOf(caixa(), [caixa(), pacote({ cardPrice: 3900 })]).price, 3500);
  // Sem preço, sem "24 pacotes" e sem preço por pacote escritos à mão.
  // Na guia, só o trecho do par: as linhas de "o que vem" de outras caixas falam em pacotes.
  const par = guia.slice(guia.indexOf("// G1003:"), guia.indexOf("export const NO_BOOSTER"));
  assert.match(par, /SINGLE_PACK_OF/);
  const codigo = pagina + rota + par;
  assert.doesNotMatch(codigo, /35,00|800,00|37,90|33,33|\b3500\b|\b80000\b|24 pacotes/);
  assert.match(pagina, /\{pairLink\.label\} \{brl\(pairLink\.price\)\} no Pix ›/);
});

test("G1003.4: caixa esgotada, em pré-venda ou fora do catálogo: o pacote fica sem linha", () => {
  for (const sealed of [
    catalogo(caixa({ soldOut: true }), pacote()),
    catalogo(caixa({ shipsFrom: "2027-01-10" }), pacote()),
    catalogo(pacote()),
  ]) {
    assert.equal(boxOfPack(pacote(), sealed), undefined);
    assert.equal(pairLinkOf(pacote(), sealed), undefined);
    assert.doesNotMatch(render(pacote(), sealed), /Prefere/);
  }
});

test("G1003.5: pacote esgotado, em pré-venda ou fora do catálogo: a caixa fica sem linha", () => {
  for (const sealed of [
    catalogo(caixa(), pacote({ soldOut: true })),
    catalogo(caixa(), pacote({ shipsFrom: "2027-01-10" })),
    catalogo(caixa()),
  ]) {
    assert.equal(singlePackOf(caixa(), sealed), undefined);
    assert.equal(pairLinkOf(caixa(), sealed), undefined);
    assert.doesNotMatch(render(caixa(), sealed), /Prefere/);
  }
});

test("G1003.6: o case OP18 e o Double Pack OP18 ficam sem linha: o par é pelo slug, não pelo nome", () => {
  for (const item of [caseOp18(), double()]) {
    assert.equal(pairLinkOf(item, catalogo()), undefined, item.slug);
    assert.doesNotMatch(render(item, catalogo()), /Prefere/, item.slug);
  }
  // Com o case e o Double Pack no catálogo antes, a caixa e o pacote seguem achando um ao outro.
  const antes = catalogo(caseOp18(), double(), caixa(), pacote());
  assert.equal(pairLinkOf(caixa(), antes).slug, PACOTE);
  assert.equal(pairLinkOf(pacote(), antes).slug, CAIXA);
  // Um outro selado com "OP18" no nome, mas outro slug, não entra no lugar do pacote.
  const outro = selado(`${PACOTE}-inventado`, "Booster One Piece OP18 Inventado", 3500);
  assert.equal(pairLinkOf(caixa(), [caixa(), outro]), undefined);
});

test("G1003.7: a 30 Anos JP mantém o par de antes e ganha a volta, no pacote", () => {
  const caixa30 = selado(CAIXA_30, "Booster Box 30 Anos JP Inventada", 120000, { set: "30th" });
  const pacote30 = selado(PACOTE_30, "Booster 30 Anos JP Inventado", 5590, { set: "30th" });
  const sealed = [caixa30, pacote30, ...catalogo()];
  assert.deepEqual(singlePackOf(caixa30, sealed), { slug: PACOTE_30, price: 5590 });
  assert.deepEqual(boxOfPack(pacote30, sealed), { slug: CAIXA_30, price: 120000 });
  assert.deepEqual(linhas(render(caixa30, sealed)), [[`/selado/${PACOTE_30}`, "Prefere 1 pacote? R$ 55,90 no Pix ›"]]);
  assert.deepEqual(linhas(render(pacote30, sealed)), [[`/selado/${CAIXA_30}`, "Prefere a caixa? R$ 1.200,00 no Pix ›"]]);
  // Os pares não se cruzam.
  assert.equal(pairLinkOf(caixa30, [caixa30, pacote()]), undefined);
  assert.equal(pairLinkOf(pacote(), [caixa30, pacote()]), undefined);
});

test("G1003.8: a linha fica logo depois do COMPRAR AGORA, e nada entra entre o 6x e o botão", () => {
  for (const [item, sealed] of [
    [caixa(), catalogo()],
    [pacote(), catalogo()],
  ]) {
    const html = render(item, sealed);
    const botao = html.indexOf(">COMPRAR AGORA</button>");
    assert.ok(botao > 0);
    // O link é o próximo elemento depois do botão, no mesmo bloco de compra.
    assert.match(html.slice(botao), /^>COMPRAR AGORA<\/button><a href="\/selado\/[^"]+" class="[^"]*">Prefere/);
    assert.ok(html.indexOf("Prefere") > botao);
  }
  // No código: um lugar só, depois do botão. O antigo, abaixo do "ou R$ … em 6x", saiu.
  assert.equal(pagina.match(/no Pix ›/g).length, 1);
  assert.doesNotMatch(pagina, /singlePack/);
  const at = pagina.indexOf("{pairLink && (");
  assert.ok(pagina.indexOf("COMPRAR AGORA\n              </button>") < at);
  assert.ok(at < pagina.indexOf("{/* Specs */}"));
  assert.ok(pagina.indexOf("<SoldOutBox") < at);
  // A medida no navegador (o botão no mesmo y da #490) está nos prints do preview.
});

test("G1003.9: a linha não força largura: sem nowrap e sem largura fixa (rolagem a 320 nos prints)", () => {
  const classe = pagina.match(/className="([^"]*)"\s*>\s*\{pairLink\.label\}/)[1].split(/\s+/);
  assert.deepEqual(classe.sort(), ["inline-block", "font-semibold", "mt-2", "py-[2px]", "text-brand-soft", "text-sm", "underline", "underline-offset-2"].sort());
  assert.ok(!classe.some((c) => /nowrap|^w-|^min-w-|truncate/.test(c)));
});
