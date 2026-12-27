import "./hooks.mjs";
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

const { setCode, setsOf, setPath } = await import("../lib/sets.ts");
const { SORTS, SINGLE_SORTS, NUMBER_SORT, sortProducts } = await import("../lib/sort.ts");

const le = (f) => readFileSync(new URL(`../${f}`, import.meta.url), "utf8");
const carta = (set, number, price = 100) => ({
  kind: "single", slug: `${set}-${number}`, game: "pokemon", set, number, name: "Carta", price, variant: "", condition: "NM",
});

test("118.1: na lista, o número vem antes da coleção e nunca é cortado", () => {
  const cartao = le("components/SingleCard.tsx");
  // O número fica num pedaço que não encolhe; só coleção e versão podem sumir no fim.
  // G1140: o número inteiro, da mesma conta do h1; a sigla sai quando o número já começa com ela.
  assert.match(cartao, /<span className="shrink-0 whitespace-nowrap">\s*\{\(isJapanese\(item\.variant\)[^\n]*\n\s*\{card\.number\}\s*<\/span>/);
  assert.match(cartao, /const rest = \[showSet \? item\.set : "", variantWithoutLanguage\(item\.variant\)\]/);
  assert.match(cartao, /const showSet = !hideSet && !numberHasSet\(item\);/);
  assert.match(cartao, /<span className="min-w-0 truncate">/);
  assert.doesNotMatch(cartao, /\[item\.set, item\.number/);
  // Na página de uma coleção (ou com uma coleção no filtro), o nome dela sai da linha.
  assert.match(le("components/singles/SinglesBrowse.tsx"), /<SingleCard\s+key=\{s\.slug\}\s+item=\{s\}\s+showLanguage\s+hideSet=\{colecaoSel\.length === 1\}\s+priority=\{i < LIST_PRIORITY\}\s+\/>/);
});

test("118.2: o filtro de coleção mostra o rótulo da lista do pé (MEW 151)", () => {
  const lista = le("components/singles/SinglesBrowse.tsx");
  assert.match(lista, /options=\{colecaoOpts\}\s*labelOf=\{\(code\) => setLabels\[code\] \?\? code\}/);
  assert.match(lista, /\{value \? labelOf\(value\) : "Todas"\}/);
  assert.match(lista, /\{o \? labelOf\(o\) : "Todas"\}/);
  // O rótulo é o mesmo do pé: setLabels vem de setsOf, que usa setLabel.
  const [mew] = setsOf([carta("MEW", "1/165")], "pokemon");
  assert.equal(mew.label, "MEW 151");
  // Sigla sem nome segue só com a sigla.
  assert.equal(setsOf([carta("M2A", "1/193")], "pokemon")[0].label, "M2A");
});

test("118.3: ordem pelo número, padrão na página da coleção", () => {
  const numeros = ["116/103", "108/103", "10/102", "9/102", "", "TG05/TG30", "109/103"];
  const lista = numeros.map((n, i) => ({ ...carta("X", n), price: i }));
  assert.deepEqual(
    sortProducts(lista, NUMBER_SORT).map((c) => c.number),
    ["9/102", "10/102", "108/103", "109/103", "116/103", "TG05/TG30", ""],
  );
  // "Mais relevantes" continua a ordem do catálogo.
  assert.deepEqual(sortProducts(lista, "relevancia"), lista);
  assert.deepEqual(SINGLE_SORTS.map((s) => s.label), ["Mais relevantes", "Número", "Menor preço", "Maior preço", "Novidades"]);
  // A busca mistura selado e carta: lá não há "Número".
  assert.ok(!SORTS.some((s) => s.id === NUMBER_SORT));

  const browse = le("components/singles/SinglesBrowse.tsx");
  // G1359: a busca "carta barata" passa a ordem de partida (initialSort); sem ela, a de sempre.
  assert.match(browse, /const defaultSort = initialSort \?\? \(initialSet \? NUMBER_SORT : "relevancia"\);/);
  assert.match(browse, /ordem: s\.id === defaultSort \? null : s\.id,/);
  assert.match(browse, /sort === defaultSort &&/);
  assert.match(browse, /\{SINGLE_SORTS\.map\(\(s\) => \(/);
  // Os dados para o Google seguem a ordem da página.
  assert.match(le("app/singles/[jogo]/colecao/[set]/page.tsx"), /filter\(\(s\) => s\.set === found\.code\)\.sort\(byCardNumber\)/);
  assert.match(le("app/singles/[jogo]/colecao/[set]/pagina/[n]/page.tsx"), /filter\(\(s\) => s\.set === found\.code\)\.sort\(byCardNumber\)/);
});

test("118.4: s8b e S8B viram uma coleção só, no mesmo endereço", () => {
  assert.equal(setCode("s8b"), "S8B");
  assert.equal(setCode("S8B"), "S8B");
  assert.equal(setCode("sV2a"), "SV2A");
  assert.equal(setCode(" S8A-P "), "S8A-P");
  // Nome por extenso fica como está.
  assert.equal(setCode("30th Celebration (Japanese)"), "30th Celebration (Japanese)");
  const cartas = [carta("s8b", "192", 3039), carta("s8b", "209", 5789), carta("S8B", "188", 50000)].map((c) => ({
    ...c,
    set: setCode(c.set),
  }));
  const sets = setsOf(cartas, "pokemon");
  assert.equal(sets.length, 1);
  assert.deepEqual([sets[0].code, sets[0].slug, sets[0].count, sets[0].minPrice], ["S8B", "s8b", 3, 3039]);
  assert.equal(setPath("pokemon", "S8B"), "/singles/pokemon/colecao/s8b");

  const catalogo = le("lib/catalog.ts");
  assert.match(catalogo, /set: setCode\(it\.set \?\? ""\),/);
  assert.match(catalogo, /\.\.\.\(it\.set && setCode\(it\.set\) !== it\.set \? \{ recordSet: it\.set \} : \{\}\),/);
  // A foto e o mercado continuam pedidos com a grafia do cadastro.
  assert.match(catalogo, /new URLSearchParams\(\{ game: it\.game, set: it\.set, number: it\.number \}\)/);
  assert.match(le("lib/market.ts"), /set: item\.recordSet \?\? item\.set,/);
  // Link antigo com "?colecao=s8b" ainda acha a coleção.
  assert.match(le("components/singles/SinglesBrowse.tsx"), /colecaoOpts\.find\(\(o\) => o\.toLowerCase\(\) === s\.toLowerCase\(\)\)/);
});

test("118.5: com filtro, a abertura não diz a contagem da página inteira", () => {
  const browse = le("components/singles/SinglesBrowse.tsx");
  assert.match(browse, /const shownIntro = sameCards\s*\? intro\s*: gameMatchesURL && \(initialSet === null \|\| setMatchesURL\)\s*\? filteredIntro\s*: null;/);
  assert.match(browse, /\{shownIntro\}/);
  assert.doesNotMatch(browse, /\{intro\}/);
  const extras = le("components/singles/CategoryExtras.tsx");
  assert.match(extras, /\{withCount && count > 0 \? `\$\{count\} cartas em estoque agora\. ` : ""\}/);
  assert.match(le("app/singles/[jogo]/page.tsx"), /filteredIntro=\{\s*<>\s*<GameIntro game=\{jogo\} cards=\{scope\.singles\} withCount=\{false\} \/>/);
  assert.match(le("app/singles/[jogo]/colecao/[set]/page.tsx"), /filteredIntro=\{<SetIntro game=\{jogo\} name=\{name\} set=\{found\} withCount=\{false\} \/>\}/);
  const graduadas = le("app/graduadas/[jogo]/page.tsx");
  const filtrada = graduadas.slice(graduadas.indexOf("filteredIntro="));
  assert.doesNotMatch(filtrada.slice(0, filtrada.indexOf("/>")), /length/);
});
