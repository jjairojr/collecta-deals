import "./hooks.mjs";
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { registerHooks } from "node:module";
import { fileURLToPath } from "node:url";
import ts from "typescript";

// Lote 174 (G561, G562, G563). Exemplos do Designer em review/design.md, seção "Lote 174".
// O catálogo do sitemap é o recorte público do lote 168a, sem dado de cliente.
process.env.STOREFRONT_API = "https://collecta-deals-production.up.railway.app";
process.env.STOREFRONT_TOKEN = "teste";

// N1 renderiza o SetIntro: o .tsx passa pelo TypeScript, como em frase-unica-do-frete.
registerHooks({
  resolve(spec, ctx, next) {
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

const base = JSON.parse(readFileSync(new URL("./catalogo-168a.json", import.meta.url), "utf8"));
const viva = base.items.find((i) => i.kind !== "sealed" && i.kind !== "accessory");
// Cadastros diferentes (outro SKU) que geram o mesmo endereço, como os 3 repetidos do sitemap no ar.
const esgotada = (slug, addedAt, sku) => ({ ...viva, sku, slug, qty: 0, addedAt });
// A mesma carta em estoque e esgotada, e uma esgotada em dois cadastros de meses diferentes.
const catalogo = {
  ...base,
  soldOut: [
    ...base.soldOut,
    esgotada(viva.slug, "2026-01-01T00:00:00Z", "teste|174|a"),
    esgotada("onepiece-vinsmoke-reiju-op12-063-nm", "2026-03-01T00:00:00Z", "teste|174|b"),
    esgotada("onepiece-vinsmoke-reiju-op12-063-nm", "2026-09-01T00:00:00Z", "teste|174|c"),
  ],
};
globalThis.fetch = async (url) => {
  const u = new URL(String(url));
  if (u.pathname === "/api/storefront") {
    return new Response(JSON.stringify(catalogo), { headers: { "content-type": "application/json" } });
  }
  return new Response("", { status: 404 });
};

const { cardTitle, cardDescription, cleanCard, collectionTitle, collectionDescription, TITLE_MAX } = await import("../lib/titles.ts");
const { searchCatalog } = await import("../lib/search.ts");
const { SEM_JUROS } = await import("../lib/payment.ts");
const { keepsOld } = await import("../lib/sitemap-unique.ts");
const { MODEL_UPDATED } = await import("../lib/sitemap-dates.ts");
const { default: sitemap } = await import("../app/sitemap.ts");

const texto = (t) => (typeof t === "string" ? `${t} — Collecta` : t.absolute);
const carta = (game, name, number, set, variant) => ({
  game,
  gameLabel: { pokemon: "Pokémon", onepiece: "One Piece", riftbound: "Riftbound" }[game],
  name,
  number,
  set,
  variant,
});

test("G561: título da coleção com o nome em pt, em en ou só a sigla, até 60", () => {
  const casos = [
    ["pokemon", "PBL", "Pokémon", "Cartas avulsas Escuridão Absoluta (PBL) de Pokémon"],
    ["pokemon", "PAL", "Pokémon", "Cartas avulsas Evoluções em Paldea (PAL) de Pokémon"],
    ["pokemon", "SSP", "Pokémon", "Cartas avulsas Fagulhas Impetuosas (SSP) de Pokémon"],
    ["pokemon", "PFL", "Pokémon", "Cartas avulsas Fogo Fantasmagórico (PFL) de Pokémon"],
    ["onepiece", "OP09", "One Piece", "Cartas avulsas OP09 Emperors in the New World de One Piece"],
    ["onepiece", "OP17", "One Piece", "Cartas avulsas OP17 The World's Strongest Warriors One Piece"],
    ["riftbound", "VEN", "Riftbound", "Cartas avulsas VEN Vendetta de Riftbound — Collecta"],
    ["onepiece", "EB04", "One Piece", "Cartas avulsas EB04 de One Piece — Collecta"],
    ["onepiece", "EB03", "One Piece", "Cartas avulsas EB03 One Piece Heroines Edition — Collecta"],
  ];
  for (const [game, code, jogo, esperado] of casos) {
    const t = texto(collectionTitle(game, code, jogo));
    assert.equal(t, esperado, code);
    assert.ok(t.length <= TITLE_MAX, `${code}: ${t.length}`);
  }
});

test("G561: nome de deck ST não vira título de coleção nem busca", () => {
  assert.equal(texto(collectionTitle("onepiece", "OP18", "One Piece")), "Cartas avulsas OP18 The Dominance of God de One Piece");
  const singles = [
    { slug: "a", game: "onepiece", gameLabel: "One Piece", name: "Monkey.D.Luffy", number: "ST30-001", set: "ST30" },
    { slug: "b", game: "onepiece", gameLabel: "One Piece", name: "Sanji", number: "ST12-002", set: "ST12" },
    { slug: "c", game: "pokemon", gameLabel: "Pokémon", name: "Dreepy", number: "247", set: "ASC" },
    { slug: "d", game: "pokemon", gameLabel: "Pokémon", name: "Meowth", number: "106", set: "PFL" },
  ].map((s) => ({ kind: "single", language: "", condition: "NM", ...s }));
  const cat = { singles, sealed: [], accessories: [], soldOut: { singles: [], sealed: [], accessories: [] } };
  const achou = (t) => searchCatalog(cat, t).singles.map((s) => s.slug);
  assert.deepEqual(achou("ascended heroes"), ["c"]);
  assert.deepEqual(achou("herois excelsos"), ["c"]);
  assert.deepEqual(achou("fogo fantasmagorico"), ["d"]);
  assert.deepEqual(achou("zoro"), [], "o nome do deck ST12 (Zoro and Sanji) fica fora da busca");
  assert.deepEqual(achou("luffy"), ["a"]);
});

test("G561: descrição da coleção sem preço", () => {
  assert.equal(
    collectionDescription("pokemon", "PBL", "Pokémon", 2),
    `2 cartas avulsas da coleção Escuridão Absoluta (PBL) de Pokémon em estoque na Collecta. Conferidas uma a uma, Pix ou cartão em até 6x${SEM_JUROS} e envio para todo o Brasil.`,
  );
  assert.match(collectionDescription("onepiece", "OP18", "One Piece", 1), /^1 carta avulsa da coleção The Dominance of God \(OP18\) de One Piece/);
  assert.match(collectionDescription("onepiece", "EB04", "One Piece", 17), /^17 cartas avulsas da coleção EB04 de One Piece/);
});

test("G562: título da carta igual aos exemplos do Designer", () => {
  const casos = [
    [carta("pokemon", "Radiant Alakazam (#059/195)", "059", "SIT", "Foil"), "Radiant Alakazam 059/195 – Silver Tempest – Pokémon"],
    // DLR ganhou nome na tabela do Explorer (Reinado Delta): a coleção vem antes da variante e da marca.
    [carta("pokemon", "Mega Rayquaza ex (#138/103)", "138", "DLR", "Foil"), "Mega Rayquaza ex 138/103 – Reinado Delta – Pokémon"],
    [carta("pokemon", "Mega Delphox ex", "008/084", "PBL"), "Mega Delphox ex 008/084 – Escuridão Absoluta – Pokémon"],
    [carta("pokemon", "Gothorita", "213", "PAL", "EN"), "Gothorita 213 – Evoluções em Paldea – Pokémon | Collecta"],
    // G923: M2A ganhou nome (MEGA Dream ex) e o JP virou "japonesa" (formato em g923-colecoes-jp).
    [carta("pokemon", "Hop's Trevenant", "204", "M2A", "Foil JP"), "Hop's Trevenant 204 Foil japonesa – MEGA Dream ex – Pokémon"],
    [carta("onepiece", "Sabo (Alternate Art)", "OP15-046-AA", "OP15", "Alternate Art"), "Sabo OP15-046-AA – Adventure on Kami's Island – One Piece"],
    [carta("onepiece", "Nefeltari Vivi (001) (Alternate Art) (EB03-001-AA)", "EB03-001", "EB03", "Foil"), "Nefeltari Vivi EB03-001 – One Piece Heroines Edition"],
    [carta("onepiece", "Tony Tony.Chopper", "OP08-007", "OP08"), "Tony Tony.Chopper OP08-007 – Two Legends – One Piece"],
    [carta("onepiece", "Monkey.D.Luffy (061)", "EB04-061", "EB04"), "Monkey.D.Luffy EB04-061 – One Piece | Collecta"],
  ];
  for (const [item, esperado] of casos) {
    assert.equal(cardTitle(item), esperado, item.name);
  }
});

test("G562: sem total no cadastro vai só o número; com total, uma vez só", () => {
  assert.equal(cleanCard(carta("pokemon", "Sprigatito (#076)", "076", "SVP", "Foil")).number, "076");
  assert.equal(cleanCard(carta("pokemon", "Squirtle (#148/142)", "148", "SCR", "Foil")).number, "148/142");
  assert.equal(cleanCard(carta("riftbound", "Ivern, Green Father (Overnumbered)", "233/219", "UNL", "Foil")).number, "233/219");
  const t = cardTitle(carta("pokemon", "Sprigatito (#076)", "076", "SVP", "Foil"));
  assert.equal(t.split("076").length, 2, t);
});

test("G562: a coleção sai antes do nome, do número e do jogo", () => {
  // Coleção sem nome (só a sigla), com nome longo: a sigla sai antes do jogo.
  const longa = cardTitle(carta("pokemon", "Parceiros Iniciais 30 Anos Kanto: Bulbasaur, Charmander, Squirtle (3 cartas)", "101-103", "SV9", "JP"));
  assert.equal(longa, "Parceiros Iniciais 30 Anos Kanto: Bulbasaur, Charmander, Squirtle 101-103 JP – Pokémon");
});

test("G562: título e descrição sem preço; esgotada muda só a descrição", () => {
  const item = { ...carta("pokemon", "Mega Delphox ex", "008/084", "PBL"), condition: "NM" };
  assert.doesNotMatch(cardTitle(item), /R\$|Preço/);
  assert.equal(
    cardDescription(item),
    `Mega Delphox ex 008/084 de Pokémon, coleção Escuridão Absoluta (PBL), condição NM. Em estoque, conferida uma a uma. Envio para todo o Brasil, Pix ou cartão em até 6x${SEM_JUROS}.`,
  );
  assert.equal(
    cardDescription({ ...item, soldOut: true }),
    "Mega Delphox ex 008/084 de Pokémon, coleção Escuridão Absoluta (PBL), está esgotada na Collecta. Pergunte pelo WhatsApp se vai voltar ao estoque. Envio para todo o Brasil e retirada em Goiânia.",
  );
  assert.doesNotMatch(cardDescription(item), /R\$|Preço/);
  const pagina = readFileSync(new URL("../app/carta/[slug]/page.tsx", import.meta.url), "utf8");
  assert.match(pagina, /title: \{ absolute: cardTitle\(item\) \}/);
  assert.doesNotMatch(pagina.slice(pagina.indexOf("generateMetadata"), pagina.indexOf("export default")), /brl|R\$|Preço/);
});

test("G563: cada endereço uma vez no sitemap; em estoque ganha do esgotado, senão o mais recente", async () => {
  const urls = (await sitemap()).map((u) => u.url);
  assert.deepEqual(urls.filter((u, i) => urls.indexOf(u) !== i), []);
  const mapa = await sitemap();
  const daViva = mapa.find((u) => u.url.endsWith(`/carta/${viva.slug}`));
  assert.equal(daViva.priority, 0.7);
  const reiju = mapa.filter((u) => u.url.endsWith("/carta/onepiece-vinsmoke-reiju-op12-063-nm"));
  assert.equal(reiju.length, 1);
  // Lote 182 (G594): os dois cadastros são mais velhos que o modelo da página, então a data
  // publicada é a do modelo. A escolha pelo addedAt segue testada em lote-182 (182.5).
  assert.equal(reiju[0].lastModified, MODEL_UPDATED.produto);
  assert.equal(keepsOld({ url: "x", priority: 0.7 }, { url: "x", priority: 0.4 }), true);
  assert.equal(keepsOld({ url: "x", priority: 0.4, lastModified: "2026-03-01" }, { url: "x", priority: 0.4, lastModified: "2026-09-01" }), false);
});

test("N1: a página da coleção mostra o mesmo nome do título", async () => {
  const { createElement } = await import("react");
  const { renderToStaticMarkup } = await import("react-dom/server");
  const { SetIntro } = await import("../components/singles/CategoryExtras.tsx");
  const set = { code: "DLR", slug: "dlr", label: "DLR Delta Reign", count: 3, minPrice: 10 };
  const texto = (el) => renderToStaticMarkup(el).replace(/<!-- -->/g, "");
  const cheia = texto(createElement(SetIntro, { game: "pokemon", name: "Pokémon", set }));
  assert.match(cheia, /3 cartas avulsas da coleção Reinado Delta \(DLR\) de Pokémon em/);
  const filtrada = texto(createElement(SetIntro, { game: "pokemon", name: "Pokémon", set, withCount: false }));
  assert.match(filtrada, /Cartas avulsas da coleção Reinado Delta \(DLR\) de Pokémon\./);
  assert.doesNotMatch(cheia + filtrada, /Delta Reign/);
  assert.match(texto(collectionTitle("pokemon", "DLR", "Pokémon")), /Reinado Delta \(DLR\)/);
  // Trilha e JSON-LD da coleção (e das páginas 2 em diante) usam o mesmo nome.
  for (const arquivo of ["../app/singles/[jogo]/colecao/[set]/page.tsx", "../app/singles/[jogo]/colecao/[set]/pagina/[n]/page.tsx"]) {
    const fonte = readFileSync(new URL(arquivo, import.meta.url), "utf8");
    assert.doesNotMatch(fonte, /found\.label/, arquivo);
    assert.match(fonte, /name: collectionNamed\(jogo, found\.code\)/, arquivo);
  }
});

test("N2: com JP no título, a coleção perde o (Japanese) e fica no título", () => {
  const casos = [
    [carta("pokemon", "Scraggy (30th Celebration JP)", "116/103", "30th Celebration (Japanese)", "JP"), "Scraggy 116/103 JP – 30th Celebration – Pokémon | Collecta"],
    [carta("pokemon", "Alolan Exeggutor (30th Celebration JP)", "104/103", "30th Celebration (Japanese)", "Foil JP"), "Alolan Exeggutor 104/103 JP – 30th Celebration – Pokémon"],
  ];
  for (const [item, esperado] of casos) {
    const t = cardTitle(item);
    assert.equal(t, esperado, item.name);
    assert.ok(t.length <= TITLE_MAX, `${t.length}`);
  }
  // A marca entra quando cabe (como no Gothorita); a coleção fica nas duas.
  // Sem JP no título, o nome da coleção fica inteiro.
  assert.match(cardTitle(carta("pokemon", "Pikachu", "001", "30th Celebration (Japanese)")), /30th Celebration \(Japanese\)/);
});

test("Número repetido: o \" - CÓDIGO\" no fim do nome sai quando repete o número", () => {
  const casos = [
    [carta("onepiece", "Donquixote Doflamingo - OP14-069", "OP14-069", "OP14"), "Donquixote Doflamingo"],
    [carta("onepiece", "Jewelry Bonney -PRB02-004", "PRB02-004", "PRB2"), "Jewelry Bonney"],
    [carta("onepiece", "Kikunojo - EB04-012", "EB04-012", "EB04", "Foil"), "Kikunojo"],
    [carta("onepiece", "Monkey.D.Luffy - ST21-001", "ST21-001", "ST21"), "Monkey.D.Luffy"],
    [carta("onepiece", "Jewelry Bonney - PRB02-004 (Alternate Art)", "PRB02-004", "PRB2"), "Jewelry Bonney"],
  ];
  for (const [item, nome] of casos) {
    assert.equal(cleanCard(item).name, nome, item.name);
    const t = cardTitle(item);
    assert.equal(t.split(item.number).length - 1, 1, t);
    assert.ok(t.startsWith(`${nome} ${item.number}`), t);
  }
  assert.equal(cardTitle(casos[0][0]).split(" – ")[0], "Donquixote Doflamingo OP14-069");
  // A variante continua em cleanCard; no título ela sai primeiro quando passa de 60 (regra de corte).
  assert.equal(cleanCard(casos[4][0]).variant, "Alternate Art");
});

test("Número repetido: hífen legítimo no nome não muda", () => {
  const casos = [
    [carta("pokemon", "Ho-Oh", "001", "SVP"), "Ho-Oh"],
    [carta("pokemon", "Porygon-Z", "142/191", "SSP"), "Porygon-Z"],
    [carta("onepiece", "Roronoa Zoro - Leader", "OP01-001", "OP01"), "Roronoa Zoro - Leader"],
    // Código diferente do número da carta: fica, porque não é repetição.
    [carta("onepiece", "Monkey.D.Luffy - OP01-024", "OP05-119", "OP05"), "Monkey.D.Luffy - OP01-024"],
    // Sem número cadastrado, nada sai.
    [carta("onepiece", "Nami - OP01-016", "", "OP01"), "Nami - OP01-016"],
  ];
  for (const [item, nome] of casos) {
    assert.equal(cleanCard(item).name, nome, item.name);
  }
});
