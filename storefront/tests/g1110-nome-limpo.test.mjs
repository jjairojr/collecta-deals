import "./hooks.mjs";
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

// G1110 + G1136 + G1140: o h1, o alt das fotos, o card da lista e o Product.name saem da mesma
// limpeza do nome. O g:title do feed também (PR próprio, depois do h1 no ar). Duas cartas com o mesmo nome limpo ficam com o acabamento, e o
// idioma (EN ou JP) fica no h1. Catálogo inventado, em cima do catalogo-168a.

const le = (f) => readFileSync(new URL(`../${f}`, import.meta.url), "utf8");
const base = JSON.parse(readFileSync(new URL("./catalogo-168a.json", import.meta.url), "utf8"));

const carta = (slug, extra) => ({
  sku: `single|teste|${slug}`,
  slug,
  game: "onepiece",
  gameLabel: "One Piece",
  qty: 1,
  askBRL: 20,
  askUSD: 4,
  cardBRL: 22,
  condition: "NM",
  addedAt: "2026-12-20T10:00:00Z",
  ...extra,
});

const NOVAS = [
  // Um par Foil e normal, como o Cavendish OP10-045 no ar: o nome limpo é o mesmo.
  carta("teste-capitao-045-op99-045-foil-nm", { name: "Capitão Teste (045)", number: "OP99-045", set: "OP99", variant: "Foil" }),
  carta("teste-capitao-045-op99-045-nm", { name: "Capitão Teste (045)", number: "OP99-045", set: "OP99" }),
  // O idioma do cadastro fica no h1, EN ou JP.
  carta("teste-we-are-eb02-020-foil-en-nm", { name: "We Are! (020)", number: "EB02-020", set: "EB02", variant: "Foil EN" }),
  carta("teste-zoro-op01-025-jp-nm", { name: "Roronoa Zoro (025)", number: "OP01-025", set: "OP01", variant: "JP" }),
  // Com o acabamento ainda iguais: fica o h1 de antes, que já separa.
  carta("teste-nami-036-op02-036-nm", { name: "Nami (036)", number: "OP02-036", set: "OP02", variant: "Foil" }),
  carta("teste-nami-op02-036-nm", { name: "Nami", number: "OP02-036", set: "OP02", variant: "Foil" }),
  // G1140: o nome limpo no card e o número inteiro embaixo.
  carta("teste-kalifa-alternate-art-op18-100-aa-nm", { name: "Kalifa (Alternate Art)", number: "OP18-100-AA", set: "OP18", variant: "Alternate Art" }),
  carta("teste-snorlax-master-ball-102-nm", {
    game: "pokemon",
    gameLabel: "Pokémon",
    name: "Snorlax (Master Ball Pattern) (#102/189)",
    number: "102",
    set: "ASR",
    variant: "Foil",
  }),
  // Foil e Normal em duas coleções: o acabamento não desempata sozinho, então entra a sigla e o
  // acabamento fica junto. Sem ele, o Foil e o Normal da mesma coleção ficariam iguais.
  ...["TS1", "TS2"].flatMap((set) =>
    ["Foil", "Normal"].map((variant) =>
      carta(`teste-monstro-901-${set.toLowerCase()}-${variant.toLowerCase()}-nm`, {
        game: "pokemon",
        gameLabel: "Pokémon",
        name: "Monstro Teste",
        number: "901",
        set,
        variant,
      }),
    ),
  ),
  // A coleção que já diz o jogo: o jogo não repete no alt nem no Product.name.
  carta("teste-pikachu-950-pgo-nm", { game: "pokemon", gameLabel: "Pokémon", name: "Pikachu Teste", number: "950", set: "PGO" }),
];
// Uma esgotada com o mesmo nome limpo de uma no ar: as duas têm página, então desempata também.
const ESGOTADA = carta("teste-capitao-045-op99-045-normal-mp", { name: "Capitão Teste (045)", number: "OP99-045", set: "OP99", variant: "Normal", condition: "MP", qty: 0 });

const catalogo = { ...base, items: [...base.items, ...NOVAS], soldOut: [...base.soldOut, ESGOTADA] };
process.env.STOREFRONT_API = "https://teste.invalid";
process.env.STOREFRONT_TOKEN = "teste";
globalThis.fetch = async (url) =>
  new URL(String(url)).pathname === "/api/storefront"
    ? new Response(JSON.stringify(catalogo), { headers: { "content-type": "application/json" } })
    : new Response("", { status: 404 });

const { cardName, cardProductName, cardFeedTitle, cardListName } = await import("../lib/card-name.ts");
const titles = await import("../lib/titles.ts");
const { cardHeading } = await import("../lib/grade.ts");
const { singleProductJsonLd } = await import("../lib/seo.ts");
const { loadCatalog, loadSingleDetail } = await import("../lib/catalog.ts");
const cat = await loadCatalog();
const todas = [...cat.singles, ...cat.soldOut.singles];
const por = (slug) => {
  const s = todas.find((p) => p.slug === slug);
  assert.ok(s, `carta ${slug} no catálogo`);
  return s;
};

// Nomes que se repetem entre cartas diferentes (slug diferente).
const repetidos = (nome) => {
  const slugs = new Map();
  for (const s of todas) slugs.set(nome(s), (slugs.get(nome(s)) ?? new Set()).add(s.slug));
  return [...slugs].filter(([, set]) => set.size > 1).map(([n]) => n);
};

test("G1110.1: o par Foil e normal fica com o acabamento no h1, no alt e no Product.name", () => {
  const foil = por("teste-capitao-045-op99-045-foil-nm");
  const normal = por("teste-capitao-045-op99-045-nm");
  const esgotada = por("teste-capitao-045-op99-045-normal-mp");
  assert.equal(cardName(foil), "Capitão Teste OP99-045 Foil");
  assert.equal(cardName(normal), "Capitão Teste OP99-045");
  assert.equal(cardName(esgotada), "Capitão Teste OP99-045 Normal");
  assert.equal(cardProductName(foil), "Capitão Teste OP99-045 Foil – Carta One Piece");
  assert.equal(cardProductName(normal), "Capitão Teste OP99-045 – Carta One Piece");
  // Sem par, o acabamento sai do h1.
  const kalifa = por("teste-kalifa-alternate-art-op18-100-aa-nm");
  assert.equal(cardName(kalifa), "Kalifa OP18-100-AA Alternate Art");
});

test("G1110.4: com a sigla, o acabamento fica; sem ele, o Foil e o Normal da coleção se repetem", () => {
  const nomes = ["TS1", "TS2"].flatMap((set) =>
    ["Foil", "Normal"].map((v) => cardName(por(`teste-monstro-901-${set.toLowerCase()}-${v.toLowerCase()}-nm`))),
  );
  assert.deepEqual(nomes, ["Monstro Teste 901 Foil TS1", "Monstro Teste 901 Normal TS1", "Monstro Teste 901 Foil TS2", "Monstro Teste 901 Normal TS2"]);
  assert.equal(cardProductName(por("teste-monstro-901-ts2-foil-nm")), "Monstro Teste 901 Foil TS2 – TS2 – Carta Pokémon");
});

test("G1136: o alt e o Product.name levam \"Carta {Jogo}\", e o jogo não repete quando a coleção já diz", () => {
  const pgo = por("teste-pikachu-950-pgo-nm");
  assert.equal(cardProductName(pgo), "Pikachu Teste 950 – Carta Pokémon GO");
  assert.equal(singleProductJsonLd(pgo, 0).name, "Pikachu Teste 950 – Carta Pokémon GO");
  assert.equal(cardProductName(por("teste-snorlax-master-ball-102-nm")), "Snorlax 102/189 Master Ball Pattern – Estrelas Radiantes – Carta Pokémon");
  for (const s of todas) {
    const nome = cardProductName(s);
    assert.match(nome, /(^| – )Carta /, s.slug);
    assert.equal(nome.split(s.gameLabel).length - 1, 1, `${s.slug}: o jogo uma vez só em "${nome}"`);
  }
});

test("G1110.2: nenhum h1 nem Product.name se repete no catálogo, no ar e esgotadas", () => {
  assert.deepEqual(repetidos(cardName), []);
  assert.deepEqual(repetidos(cardProductName), []);
  // Com o acabamento ainda iguais, entra a sigla: as Calm Rune R02A esgotadas da SFD e da UNL.
  assert.equal(cardName(por("riftbound-calm-rune-alternate-art-r02a-alternate-art")), "Calm Rune R02A Alternate Art SFD");
  assert.equal(cardName(por("riftbound-calm-rune-alternate-art-r02a-alternate-art-nm")), "Calm Rune R02A Alternate Art UNL");
  assert.equal(
    cardProductName(por("riftbound-calm-rune-alternate-art-r02a-alternate-art")),
    "Calm Rune R02A Alternate Art SFD – Spiritforged – Carta Riftbound",
  );
  // O que nem o acabamento nem a sigla desempatam fica com o h1 de antes.
  const a = por("teste-nami-036-op02-036-nm");
  const b = por("teste-nami-op02-036-nm");
  assert.equal(cardName(a), cardHeading(a));
  assert.equal(cardName(b), cardHeading(b));
  assert.notEqual(cardName(a), cardName(b));
});

test("G1110.3: o idioma do cadastro fica no h1, EN ou JP; o title segue como está", () => {
  const weAre = por("teste-we-are-eb02-020-foil-en-nm");
  const zoro = por("teste-zoro-op01-025-jp-nm");
  assert.equal(cardName(weAre), "We Are! EB02-020 EN");
  assert.equal(cardName(zoro), "Roronoa Zoro OP01-025 JP");
  assert.match(cardProductName(weAre), /^We Are! EB02-020 EN – /);
  // O title da #588 segue sem o EN e com o JP.
  assert.doesNotMatch(titles.cardTitle(weAre), /\bEN\b/);
  assert.match(titles.cardTitle(zoro), /\bJP\b/);
  for (const s of todas) {
    const idiomas = `${s.variant ?? ""} ${s.name}`.toUpperCase().match(/\b(EN|JP)\b/g) ?? [];
    for (const l of new Set(idiomas)) {
      assert.ok(cardName(s).toUpperCase().split(/\s+/).includes(l), `${s.slug}: ${l} no h1 "${cardName(s)}"`);
    }
  }
  assert.equal(titles.cardName, cardName, "titles reexporta a mesma conta");
});

test("G1140: o card mostra o nome limpo e o número inteiro embaixo", () => {
  assert.deepEqual(cardListName(por("teste-kalifa-alternate-art-op18-100-aa-nm")), { name: "Kalifa", number: "OP18-100-AA", japanese: false });
  assert.deepEqual(cardListName(por("teste-snorlax-master-ball-102-nm")), { name: "Snorlax Master Ball Pattern", number: "102/189", japanese: false });
  assert.deepEqual(cardListName(por("teste-zoro-op01-025-jp-nm")), { name: "Roronoa Zoro", number: "OP01-025", japanese: true });
  assert.equal(cardListName(por("teste-capitao-045-op99-045-foil-nm")).name, "Capitão Teste");
  // Sem desempate pelo nome limpo, o card fica com o nome do cadastro.
  assert.equal(cardListName(por("teste-nami-036-op02-036-nm")).name, "Nami (036)");
});

test("G1110: a página da carta e o JSON-LD levam o desempate", async () => {
  const r = await loadSingleDetail("teste-capitao-045-op99-045-foil-nm");
  assert.equal(r.item.nameTie, "finish");
  assert.equal(singleProductJsonLd(r.item, 0).name, "Capitão Teste OP99-045 Foil – Carta One Piece");
});

test("G1136 + G1140: h1, alt, card, Product.name e g:title vêm de lib/card-name", () => {
  const card = le("components/SingleCard.tsx");
  assert.match(card, /alt=\{cardProductName\(item\)\}/);
  assert.match(card, /\{card\.name\}/);
  assert.match(card, /\{card\.number\}/);
  const pagina = le("components/product/SingleDetailView.tsx");
  assert.match(pagina, /alt=\{cardProductName\(item\)\}/);
  assert.match(pagina, /keepGradeTogether\(cardName\(item\)\)/);
  assert.match(le("components/cart/CompleteWith.tsx"), /alt=\{cardProductName\(c\)\}/);
  assert.match(le("lib/seo.ts"), /name: cardProductName\(item\)/);
  assert.match(le("lib/feed.ts"), /title: clamp\(cardFeedTitle\(s\), 150\)/);
  assert.doesNotMatch(le("lib/feed.ts"), /— Carta \$\{s\.gameLabel\}/);
  // O "Complete com" do carrinho guarda o desempate.
  assert.match(le("lib/free-shipping-nudge.ts"), /nameTie \? \{ nameTie \} : \{\}/);
  // Os cards do cliente não levam o guia dos selados de lib/titles.
  for (const f of ["components/SingleCard.tsx", "components/cart/CompleteWith.tsx", "components/product/SingleDetailView.tsx"]) {
    assert.doesNotMatch(le(f), /from "@\/lib\/titles"/, f);
  }
});

/* ── g:title do feed (Google e Meta) ─────────────────────────────────────── */

test("g:title: o Product.name com 'Carta {Jogo}' e a condição no fim", () => {
  const foil = por("teste-capitao-045-op99-045-foil-nm");
  assert.equal(cardFeedTitle(foil), `${cardProductName(foil)} · NM`);
  assert.equal(cardFeedTitle(foil), "Capitão Teste OP99-045 Foil – Carta One Piece · NM");
  assert.equal(cardFeedTitle(por("teste-pikachu-950-pgo-nm")), `${cardProductName(por("teste-pikachu-950-pgo-nm"))} · NM`);
  // O idioma do cadastro fica, como no h1.
  assert.equal(cardFeedTitle(por("teste-zoro-op01-025-jp-nm")), "Roronoa Zoro OP01-025 JP – Romance Dawn – Carta One Piece · NM");
  for (const s of todas) {
    const t = cardFeedTitle(s);
    // Toda palavra do h1 fica, com o idioma; o acabamento pode entrar no meio ("109/103 Foil JP").
    const palavras = t.split(" ");
    for (const w of cardName(s).split(" ")) assert.ok(palavras.includes(w), `${s.slug}: ${w}`);
    assert.match(t, new RegExp(`Carta ${s.gameLabel}|Carta [^–]*${s.gameLabel}`), s.slug);
    assert.ok(t.length <= 150, s.slug);
  }
});

test("g:title (M2): o acabamento entra mesmo sem par; passando do teto, sai ele e depois a coleção", () => {
  // We Are! não tem par: o h1 fica sem o Foil, o g:title leva.
  const weAre = por("teste-we-are-eb02-020-foil-en-nm");
  assert.equal(cardName(weAre), "We Are! EB02-020 EN");
  const cheio = cardFeedTitle(weAre);
  assert.equal(cheio, "We Are! EB02-020 Foil EN – Anime 25th Collection – Carta One Piece · NM");
  assert.equal(cardFeedTitle(weAre, cheio.length), cheio, "no teto exato, cabe");
  // Teto menor que o título cheio: sai o Foil, a coleção fica.
  assert.equal(cardFeedTitle(weAre, cheio.length - 1), "We Are! EB02-020 EN – Anime 25th Collection – Carta One Piece · NM");
  // Ainda maior: sai a coleção; o idioma e "Carta {Jogo}" ficam.
  assert.equal(cardFeedTitle(weAre, 40), "We Are! EB02-020 EN – Carta One Piece · NM");
  // Nem assim cabe: fica o mais curto, e o feed corta no teto dele.
  assert.equal(cardFeedTitle(weAre, 10), "We Are! EB02-020 EN – Carta One Piece · NM");
});

test("g:title: a slab não repete a nota no fim", () => {
  const slab = { game: "pokemon", gameLabel: "Pokémon", name: "Charizard Teste", number: "004", set: "TS1", grade: "PSA 10", condition: "PSA 10" };
  const t = cardFeedTitle(slab);
  assert.equal(t, cardProductName(slab));
  assert.match(t, /PSA 10/);
  assert.doesNotMatch(t, / · /);
  // Sem condição, nada no fim.
  assert.doesNotMatch(cardFeedTitle({ ...slab, grade: undefined, condition: "" }), / · /);
});
