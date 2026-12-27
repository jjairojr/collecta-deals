import "./hooks.mjs";
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { registerHooks } from "node:module";
import { fileURLToPath } from "node:url";
import ts from "typescript";

// G1053 (design.md, "G1053"): "caixa op14" e "booster op14" não acham nada. Se a coleção de One
// Piece é da lista do site e não tem selado à venda, o status do NoResults diz isso, e a caixa do
// WhatsApp que já existe troca o texto, a mensagem e a origem. Catálogo inventado.
const faz = (fonte) => ({ url: `data:text/javascript,${encodeURIComponent(fonte)}`, shortCircuit: true });
const REACT = JSON.stringify(import.meta.resolve("react"));
registerHooks({
  resolve(spec, ctx, next) {
    if (spec === "next/link") {
      return faz(`import { createElement } from ${REACT};
        export default ({ href, children, prefetch, ...p }) => createElement("a", { href, ...p }, children);`);
    }
    if (spec === "next/image") {
      return faz("export default () => null");
    }
    if (spec === "next/navigation") {
      return faz(`export const useSearchParams = () => new URLSearchParams("");
        export const useRouter = () => ({ replace() {}, push() {} }); export const usePathname = () => "/buscar";`);
    }
    if (spec === "@/lib/cart") {
      return faz(`const n = () => {}; export const useCart = () => ({ lines: [], soldOut: [], count: 0, total: 0,
        lastAdded: null, add: n, ensure: n, setQty: n, remove: n, clear: n, settle: n, reprice: n, cap: n });`);
    }
    // A origem vai só no clique; aqui ela aparece no HTML para o teste ler.
    if (spec === "@/components/chrome/WhatsAppLink") {
      return faz(`import { createElement } from ${REACT};
        export default ({ href, origin, className, children }) =>
          createElement("a", { href, "data-origin": origin, className, target: "_blank" }, children);`);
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

const { createElement: h } = await import("react");
const { renderToStaticMarkup } = await import("react-dom/server");
const { searchCatalog, missingSealedNoResults } = await import("../lib/search.ts");
const { whatsappURL } = await import("../lib/whatsapp.ts");
const { default: NoResults } = await import("../components/search/NoResults.tsx");

const le = (f) => readFileSync(new URL(`../${f}`, import.meta.url), "utf8");
const texto = (html) =>
  html.replace(/<!-- -->/g, "").replace(/<[^>]+>/g, "").replace(/&quot;/g, '"').replace(/&#x27;/g, "'").replace(/\s+/g, " ").trim();
const status = (html) => texto(html.match(/<p role="status"[^>]*>[^]*?<\/p>/)?.[0] ?? "");

let n = 0;
const carta = (name, set, number, extra = {}) => ({
  kind: "single", slug: `carta-${++n}`, sku: `c${n}`, game: "onepiece", gameLabel: "One Piece", name, set, number,
  condition: "NM", language: "EN", price: 1990, qty: 1, ...extra,
});
const selado = (name, extra = {}) => ({
  kind: "sealed", slug: `selado-${++n}`, sku: `s${n}`, game: "onepiece", gameLabel: "One Piece", name, set: "",
  meta: "", price: 80000, qty: 2, ...extra,
});
const catalogo = ({ singles = [], sealed = [], accessories = [], soldOut = {} } = {}) => ({
  singles, sealed, accessories,
  soldOut: { singles: [], sealed: [], accessories: [], ...soldOut },
  redirects: new Map(), games: [], navGames: [], live: false, freeShippingMinBRL: 0, freeShippingBooster: null,
  pixInSite: true, cardInSite: true,
});

const CARTAS_OP14 = [carta("Luffy Inventado", "OP14", "OP14-001"), carta("Zoro Inventado", "OP14", "OP14-034")];
// Outra coleção à venda: a regra é por coleção, não "nenhum selado no site".
const CAIXA_OP18 = selado("Booster Box One Piece OP18 Inventada");
const COM_CARTAS = catalogo({ singles: CARTAS_OP14, sealed: [CAIXA_OP18] });
const SEM_CARTAS = catalogo({ sealed: [CAIXA_OP18] });

/** O que a página faz no caminho do NoResults comum. */
const busca = (cat, term) => {
  const result = searchCatalog(cat, term);
  return { result, collection: missingSealedNoResults(cat, term, result) };
};
const tela = (cat, term) => {
  const { result, collection } = busca(cat, term);
  assert.equal(result.total, 0, `${term} cai na tela sem resultado`);
  assert.equal(result.soldOut.length, 0, `${term} sem esgotado`);
  return renderToStaticMarkup(h(NoResults, { term, parts: result.parts, catalog: cat, byNumber: result.byNumber, collection }));
};
const COM = "Não temos selado da OP14 agora. As cartas avulsas da OP14 estão em op14.";
const SEM = "Não temos selado nem carta avulsa da OP14 agora.";
const MENSAGEM = whatsappURL("Procurei selado da OP14 no site e não achei. Vocês conseguem trazer?").replace(/&/g, "&amp;");
const whats = (html) => [...html.matchAll(/<a [^>]*data-origin="([^"]+)"[^>]*>/g)];

test("G1053.1: \"caixa op14\" com cartas OP14 em estoque troca o status e leva às cartas em op14", () => {
  assert.deepEqual(busca(COM_CARTAS, "caixa op14").collection, { code: "OP14", hasCards: true });
  const html = tela(COM_CARTAS, "caixa op14");
  assert.match(texto(html), /^RESULTADO DA BUSCA ?Não achamos “caixa op14”/);
  assert.equal(status(html), COM);
  assert.doesNotMatch(html, /Confira a escrita|busque só uma parte|busque uma palavra só/);
  const link = html.match(/<p role="status"[^]*?<\/p>/)[0].match(/<a [^>]*>op14<\/a>/)?.[0] ?? "";
  assert.match(link, /href="\/buscar\?q=op14"/);
  assert.match(link, /text-brand-soft underline underline-offset-2/);
  // O status não leva link de WhatsApp: ele fica só na caixa de baixo.
  assert.doesNotMatch(html.match(/<p role="status"[^]*?<\/p>/)[0], /data-origin|Pergunte no WhatsApp/);
});

test("G1053.2: \"booster op14\", \"OP-14 display\" e \"pacote op 14\" dão o mesmo", () => {
  for (const term of ["booster op14", "OP-14 display", "pacote op 14", "op14 caixa"]) {
    assert.deepEqual(busca(COM_CARTAS, term).collection, { code: "OP14", hasCards: true }, term);
    assert.equal(status(tela(COM_CARTAS, term)), COM, term);
  }
});

test("G1053.3: sem nenhuma carta da OP14, o status diz que não tem selado nem carta", () => {
  for (const term of ["op14", "caixa op14", "booster op14"]) {
    assert.deepEqual(busca(SEM_CARTAS, term).collection, { code: "OP14", hasCards: false }, term);
    const html = tela(SEM_CARTAS, term);
    assert.equal(status(html), SEM, term);
    assert.doesNotMatch(html, /href="\/buscar\?q=op14"/, term);
  }
  // Carta de outra coleção não conta como carta da OP14.
  const outra = catalogo({ singles: [carta("Nami Inventada", "OP13", "OP13-010")] });
  assert.equal(busca(outra, "caixa op14").collection?.hasCards, false);
});

test("G1053.4: a caixa do WhatsApp troca só o texto, a mensagem e a origem, e é o único WhatsApp", () => {
  for (const [cat, term] of [[COM_CARTAS, "caixa op14"], [COM_CARTAS, "booster op14"], [SEM_CARTAS, "op14"]]) {
    const html = tela(cat, term);
    const links = whats(html);
    assert.equal(links.length, 1, `${term}: 1 só link de WhatsApp`);
    assert.equal(links[0][1], "busca_colecao", term);
    assert.ok(links[0][0].includes(`href="${MENSAGEM}"`), links[0][0]);
    const t = texto(html);
    assert.match(t, /Está procurando algo específico\? ?Mande a mensagem pronta\. A loja responde se consegue trazer\. ?PERGUNTAR NO WHATSAPP/);
    assert.doesNotMatch(t, /Mande o nome do produto|Vocês têm\?/);
    assert.doesNotMatch(t, /avis|quando chegar|prazo/i);
    // "Ver por tipo" fica.
    assert.match(html, /aria-label="Ver por tipo"/);
  }
});

test("G1053.5: sigla fora da lista do site (\"op19\", \"st 99\") deixa a tela de hoje", () => {
  for (const term of ["op19", "st 99", "caixa st-99", "ST99"]) {
    assert.equal(busca(COM_CARTAS, term).collection, undefined, term);
    assert.match(status(tela(COM_CARTAS, term)), /^Confira a escrita/, term);
  }
});

test("G1053.6: um selado OP14 à venda ou em pré-venda tira a linha", () => {
  const vazio = searchCatalog(SEM_CARTAS, "caixa op14");
  for (const caixa of [
    selado("Booster Box One Piece OP-14 Inventada"),
    selado("ONE PIECE OP 14 Inventado DOUBLE PACK"),
    selado("Booster Box One Piece OP14 Inventada", { shipsFrom: "2027-01-20" }),
  ]) {
    const cat = catalogo({ singles: CARTAS_OP14, sealed: [CAIXA_OP18, caixa] });
    // O catálogo inteiro conta, mesmo com o resultado vazio.
    assert.equal(missingSealedNoResults(cat, "caixa op14", vazio), undefined, caixa.name);
    // Na loja, a busca da caixa acha a caixa e vai para a lista.
    if (/Booster Box/.test(caixa.name)) {
      assert.ok(searchCatalog(cat, "caixa op14").total > 0, caixa.name);
    }
  }
  // Busca que achou produto não é tela sem resultado.
  assert.equal(missingSealedNoResults(COM_CARTAS, "op14", searchCatalog(COM_CARTAS, "op14")), undefined);
});

test("G1053.7: selado OP14 esgotado vai para a tela de esgotados, sem linha", () => {
  const esgotada = { ...selado("Booster Box One Piece OP14 Inventada"), qty: 0, soldOut: true };
  const cat = catalogo({ singles: CARTAS_OP14, sealed: [CAIXA_OP18], soldOut: { sealed: [esgotada] } });
  const { result, collection } = busca(cat, "caixa op14");
  assert.equal(result.total, 0);
  assert.ok(result.soldOut.length > 0);
  assert.equal(collection, undefined);
  // A página mostra os esgotados antes de chegar ao NoResults.
  const pagina = le("app/buscar/page.tsx");
  assert.ok(pagina.indexOf("<SoldOutResults") < pagina.indexOf("<NoResults"));
});

// G1375: "booster box op14" saiu daqui. Palavras de selado não contam, e ele virou a busca da OP14
// (tests/g1372-g1375-busca.test.mjs).
test("G1053.8: outro jogo, 3 palavras, presente ou preço deixam a tela de hoje", () => {
  const pk = catalogo({ singles: [carta("Mew Inventado", "MEW", "151", { game: "pokemon", gameLabel: "Pokémon" })] });
  for (const [cat, term] of [
    [pk, "caixa 151"],
    [pk, "caixa sv9"],
    [COM_CARTAS, "booster riftbound"],
    [COM_CARTAS, "caixa op14 japonesa"],
    [COM_CARTAS, "natal op14"],
    [COM_CARTAS, "op14 até 50 reais"],
  ]) {
    assert.equal(busca(cat, term).collection, undefined, term);
  }
});

test("G1053.9: \"xyz\" fica com a tela de sempre: \"Confira a escrita\" e a mensagem antiga", () => {
  const html = tela(COM_CARTAS, "xyz");
  assert.match(status(html), /^Confira a escrita/);
  const links = whats(html);
  assert.equal(links.length, 1);
  assert.equal(links[0][1], "busca_sem_resultado");
  const antiga = whatsappURL('Olá! Procurei "xyz" no site e não achei. Vocês têm?').replace(/&/g, "&amp;").replace(/"/g, "&quot;");
  assert.ok(links[0][0].includes(`href="${antiga}"`), links[0][0]);
  assert.match(texto(html), /Mande o nome do produto\. A loja responde se tem\./);
  assert.doesNotMatch(html, /Não temos selado|mensagem pronta/);
  // Busca vazia também.
  const vazia = renderToStaticMarkup(h(NoResults, { term: "", parts: [], catalog: COM_CARTAS }));
  assert.equal(whats(vazia)[0][1], "busca_sem_resultado");
});

test("G1053.10: a página calcula a regra só no caminho do NoResults e a mensagem é a da #531", () => {
  const pagina = le("app/buscar/page.tsx");
  assert.match(pagina, /<NoResults[^>]*?collection=\{missingSealedNoResults\(catalog, term, result\)\}[^>]*?\/>/);
  assert.equal(pagina.split("missingSealedNoResults(").length, 2);
  const lista = pagina.slice(pagina.indexOf("if (result.total > 0) {"), pagina.indexOf("const cap = priceCap(term);"));
  assert.doesNotMatch(lista, /missingSealedNoResults/);
  // A mensagem e a origem vêm do mesmo lugar nas 2 telas.
  const noResults = le("components/search/NoResults.tsx");
  assert.match(noResults, /import \{ ASK_TO_BRING_ORIGIN, askToBringURL \} from "@\/components\/search\/MissingSealed"/);
  assert.doesNotMatch(noResults, /busca_colecao|conseguem trazer\?/);
});
