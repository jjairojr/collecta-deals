import "./hooks.mjs";
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

// G1018-L: SEO das páginas do E431. Regras em review/lotes/g1018-seo.md.
// Cartas do catálogo de teste da busca; nenhum número de preço fixo.
const busca = JSON.parse(readFileSync(new URL("./busca-catalogo.json", import.meta.url), "utf8"));
// Os selados vêm do recorte público do lote 168a, pelo mesmo caminho da loja (loadCatalog).
const catalogo = JSON.parse(readFileSync(new URL("./catalogo-168a.json", import.meta.url), "utf8"));
process.env.STOREFRONT_API = "https://teste.invalid";
process.env.STOREFRONT_TOKEN = "teste";
globalThis.fetch = async (url) =>
  new URL(String(url)).pathname === "/api/storefront"
    ? new Response(JSON.stringify(catalogo), { headers: { "content-type": "application/json" } })
    : new Response("", { status: 404 });

const { cardTitle, sealedPacks, sealedProductTitle, TITLE_MAX } = await import("../lib/titles.ts");
const { singleProductJsonLd } = await import("../lib/seo.ts");
const { contentsOf, packOrBox } = await import("../lib/sealed-guide.ts");
const { loadCatalog } = await import("../lib/catalog.ts");
const lido = await loadCatalog();
const selados = [...lido.sealed, ...lido.soldOut.sealed];
const selado = (slug) => selados.find((s) => s.slug === slug);
const titulo = (s) => sealedProductTitle(s).absolute;
const plano = (t) => t.normalize("NFD").replace(/\p{Diacritic}/gu, "").toLowerCase();
const vezes = (t, w) => plano(t).split(plano(w)).length - 1;

const LABEL = { pokemon: "Pokémon", onepiece: "One Piece", riftbound: "Riftbound" };
const carta = (s) => ({ ...s, gameLabel: LABEL[s.game], price: 100, soldOut: false });
const singles = busca.singles.map(carta);
const graduadas = singles.filter((s) => s.grade);
const semNota = ({ grade, ...s }) => ({ ...s, condition: "NM" });

/* ── R1 · a carta graduada leva a nota no título e no nome do JSON-LD ───────── */

test("R1: a mesma carta com e sem nota tem títulos diferentes, e o da slab diz PSA 10", () => {
  assert.ok(graduadas.length >= 10, "o catálogo de teste tem slabs");
  for (const slab of graduadas) {
    const com = cardTitle(slab);
    const sem = cardTitle(semNota(slab));
    assert.notEqual(com, sem, slab.slug);
    assert.ok(com.includes(slab.grade), `${com} sem ${slab.grade}`);
    assert.ok(!sem.includes("PSA"), sem);
    // G1042: com a versão, o title passa de 60 até 72; acima disso fica o de antes, sem ela.
    assert.ok(com.length <= TITLE_MAX || com.length <= 72 || !com.includes(slab.variant), `${com} (${com.length})`);
  }
  const blastoise = graduadas.find((s) => s.slug === "pokemon-blastoise-ex-200-special-illustration-rare-psa-10");
  assert.equal(cardTitle(blastoise), "Blastoise ex 200 PSA 10 Special Illustration Rare – 151 – Pokémon");
  assert.equal(cardTitle(semNota(blastoise)), "Blastoise ex 200 Special Illustration Rare – 151 – Pokémon");
});

test("R1: a nota nunca sai nos cortes; acima de 72 a versão sai (G1042) e a nota fica", () => {
  const longa = { ...graduadas[0], name: "Charizard ex Nome Bem Comprido de Teste", variant: "Special Illustration Rare" };
  assert.equal(cardTitle(longa), `Charizard ex Nome Bem Comprido de Teste ${graduadas[0].number} PSA 10 – Pokémon`);
  const curta = { ...graduadas[0], name: "Charizard ex Nome", variant: "Special Illustration Rare" };
  assert.equal(cardTitle(curta), `Charizard ex Nome ${graduadas[0].number} PSA 10 Special Illustration Rare – 151 – Pokémon`);
});

test("R1: a nota que já está no nome ou na variante não repete", () => {
  const noNome = { ...graduadas[0], name: "Charizard ex (PSA 10)" };
  assert.equal(cardTitle(noNome).split("PSA 10").length - 1, 1, cardTitle(noNome));
  assert.equal(singleProductJsonLd(noNome).name.split("PSA 10").length - 1, 1);
  const naVariante = { ...graduadas[0], variant: "PSA 10" };
  assert.equal(cardTitle(naVariante).split("PSA 10").length - 1, 1, cardTitle(naVariante));
});

// G1080: o Idioma só vem do cadastro (a marca JP da versão ou o campo de idioma), nunca do nome.
const idiomaDoCadastro = (s) => (/\(JP\)|\bJP\b/.test(s.variant ?? "") || s.language === "JP" ? "Japonês" : s.language?.trim());
const propriedadesDaSlab = (s) => [
  { "@type": "PropertyValue", name: "Graduação", value: s.grade },
  ...(idiomaDoCadastro(s) ? [{ "@type": "PropertyValue", name: "Idioma", value: idiomaDoCadastro(s) }] : []),
];

test("R1: o Product.name da slab leva a nota; Graduação, Idioma do cadastro e UsedCondition ficam", () => {
  assert.ok(graduadas.some((s) => idiomaDoCadastro(s)) && graduadas.some((s) => !idiomaDoCadastro(s)), "slabs com e sem idioma");
  for (const slab of graduadas) {
    const ld = singleProductJsonLd(slab);
    // G1028: na ordem do h1, "{nome} {número} {nota} {variante}". G1110: depois, a coleção e o jogo.
    assert.ok(ld.name.startsWith(`${slab.name} ${slab.number} ${slab.grade}${slab.variant ? ` ${slab.variant}` : ""} – `), ld.name);
    assert.ok(ld.name.endsWith(` – Carta ${slab.gameLabel}`), ld.name);
    assert.deepEqual(ld.additionalProperty, propriedadesDaSlab(slab));
    assert.equal(ld.offers.itemCondition, "https://schema.org/UsedCondition");
    assert.ok(!singleProductJsonLd(semNota(slab)).name.includes(slab.grade));
  }
});

test("R1: Idioma da slab só com idioma no cadastro; nome com JP ou Japonês não conta", () => {
  const base = { ...graduadas.find((s) => !idiomaDoCadastro(s)), language: undefined };
  const grad = { "@type": "PropertyValue", name: "Graduação", value: base.grade };
  const idioma = (value) => ({ "@type": "PropertyValue", name: "Idioma", value });
  // Sem idioma no cadastro: só a Graduação, mesmo com "JP" ou "Japonês" no nome.
  assert.deepEqual(singleProductJsonLd(base).additionalProperty, [grad]);
  assert.deepEqual(singleProductJsonLd({ ...base, name: `${base.name} JP Japonês` }).additionalProperty, [grad]);
  // Com idioma no cadastro: Graduação e depois Idioma.
  assert.deepEqual(singleProductJsonLd({ ...base, variant: "Art Rare JP" }).additionalProperty, [grad, idioma("Japonês")]);
  assert.deepEqual(singleProductJsonLd({ ...base, language: "JP" }).additionalProperty, [grad, idioma("Japonês")]);
  assert.deepEqual(singleProductJsonLd({ ...base, language: "Inglês" }).additionalProperty, [grad, idioma("Inglês")]);
});

test("R1: carta sem nota tem título igual ao da main 56ecd5f4, e o Product.name limpo da G1110", () => {
  // Saída da main 56ecd5f4 para estas cartas do catálogo de teste. G1042: o title do Usopp
  // ganha a versão. G1110: o Product.name é o h1 limpo, com a coleção e o jogo.
  const MAIN = [
    ["riftbound-sacred-protector-129-nm", "Sacred Protector 129 – Vendetta – Riftbound | Collecta", "Sacred Protector 129 – Vendetta – Carta Riftbound"],
    ["onepiece-usopp-alternate-art-op17-080-aa-alternate-art-nm", "Usopp OP17-080-AA Alternate Art – One Piece", "Usopp OP17-080-AA Alternate Art – The World's Strongest Warriors – Carta One Piece"],
    ["pokemon-zapdos-30th-celebration-jp-108-103-foil-jp-nm", "Zapdos 108/103 JP – 30th Celebration – Pokémon | Collecta", "Zapdos 108/103 JP – 30th Celebration – Carta Pokémon"],
  ];
  for (const [slug, title, name] of MAIN) {
    const s = singles.find((x) => x.slug === slug);
    assert.equal(cardTitle(s), title);
    assert.equal(singleProductJsonLd(s).name, name);
  }
  for (const s of singles.filter((x) => !x.grade)) {
    assert.ok(!/\b(PSA|BGS|CGC|SGC|TAG) \d/.test(cardTitle(s)), cardTitle(s));
  }
});

/* ── R1-h1 · o h1 da slab leva a nota, na mesma ordem do título ──────────── */

const { cardHeading } = await import("../lib/grade.ts");
// O h1 da main 56ecd5f4: "{item.name} {item.number}" e a variante, se houver.
const h1Main = (s) => `${s.name} ${s.number}${s.variant ? ` ${s.variant}` : ""}`;

test("R1-h1: a slab tem a nota logo depois do número, antes da variante", () => {
  for (const slab of graduadas) {
    const h1 = cardHeading(slab);
    assert.equal(h1, `${slab.name} ${slab.number} ${slab.grade}${slab.variant ? ` ${slab.variant}` : ""}`);
    assert.ok(!h1.includes("GEM MT"), h1);
  }
  const charizard = graduadas.find((s) => s.slug === "pokemon-charizard-ex-199-special-illustration-rare-psa-10");
  assert.equal(cardHeading(charizard), "Charizard ex 199 PSA 10 Special Illustration Rare");
});

test("R1-h1: carta sem nota tem o h1 igual ao da main, letra por letra", () => {
  for (const s of singles.filter((x) => !x.grade)) {
    assert.equal(cardHeading(s), h1Main(s), s.slug);
  }
  for (const slab of graduadas) {
    assert.equal(cardHeading(semNota(slab)), h1Main(slab), slab.slug);
  }
});

test("R1-h1: \"GEM MT\" e espaço duplo do cadastro não vão ao título, ao h1 nem ao Product.name", () => {
  const slab = { ...graduadas[0], grade: "PSA  10 GEM MT" };
  for (const t of [cardTitle(slab), cardHeading(slab), singleProductJsonLd(slab).name]) {
    assert.ok(t.includes("PSA 10"), t);
    assert.ok(!/GEM|PSA {2}/.test(t), t);
  }
  // A nota que já está no nome não repete no h1 e vai para depois do número (G1028).
  const noNome = { ...graduadas[0], name: "Charizard ex (PSA 10)" };
  assert.equal(cardHeading(noNome), `Charizard ex ${noNome.number} PSA 10${noNome.variant ? ` ${noNome.variant}` : ""}`);
});

test("R1-h1: a nota já escrita no nome, sem parênteses, não repete no título, no h1 nem no Product.name", () => {
  const charizard = graduadas.find((s) => s.slug === "pokemon-charizard-ex-199-special-illustration-rare-psa-10");
  const noNome = { ...charizard, name: "Charizard ex PSA 10", variant: "" };
  // G1028: a nota vai para depois do número, como na slab com a nota só no cadastro.
  assert.equal(cardTitle(noNome), "Charizard ex 199 PSA 10 – 151 – Pokémon | Collecta");
  assert.equal(cardHeading(noNome), "Charizard ex 199 PSA 10");
  assert.equal(singleProductJsonLd(noNome).name, "Charizard ex 199 PSA 10 – 151 – Carta Pokémon");
  // Com a variante, ela fica e a nota segue uma vez só.
  const comVariante = { ...noNome, variant: charizard.variant };
  for (const t of [cardTitle(comVariante), cardHeading(comVariante), singleProductJsonLd(comVariante).name]) {
    assert.equal(t.split("PSA 10").length - 1, 1, t);
  }
});

test("R1-h1: a página usa o h1 novo e o selo segue com GEM MT", () => {
  const view = readFileSync(new URL("../components/product/SingleDetailView.tsx", import.meta.url), "utf8");
  assert.match(view, /<h1 className="font-display mt-4 text-4xl font-bold leading-none text-white sm:text-\[54px\]">\s*\{keepGradeTogether\(cardName\(item\)\)\}\s*<\/h1>/);
  assert.ok(view.includes('{/^PSA\\s*10$/i.test(item.grade) ? " GEM MT" : ""}'));
});

/* ── R2 · o título do selado diz quantos pacotes vêm ─────────────────────── */

const CAIXA = "onepiece-booster-box-one-piece-op18-the-dominance-of-god";
const PACOTE = "onepiece-booster-one-piece-op18-the-dominance-of-god";

test("R2: caixa e pacote OP18 diferem por mais que \"Box\", com o número do O que vem na caixa", () => {
  const caixa = selado(CAIXA);
  const pacote = selado(PACOTE);
  assert.ok(caixa && pacote, "os dois estão no catálogo de teste");
  const tc = titulo(caixa);
  const tp = titulo(pacote);
  assert.notEqual(tc.replace(/\bBox\b/, "").replace(/\s+/g, " "), tp);
  assert.equal(tc.match(/\((\d+) pacotes\)/)?.[1], contentsOf(caixa).match(/^(\d+) pacotes/)[1]);
  // G1028 A1 tirou o "(1 pacote)" do "Booster …"; G1198 o devolve só no pacote do OP18.
  assert.equal(contentsOf(pacote).match(/^(\d+) pacote/)[1], "1");
  // G1221: inteiro, "Booster One Piece OP18 The Dominance of God (1 pacote) | Collecta" tem 65;
  // o jogo já está no nome, então o primeiro corte é o subtítulo. Igual à caixa.
  assert.equal(tp, "Booster One Piece OP18 (1 pacote) | Collecta");
});

test("R2: todo selado com pacotes no O que vem leva o mesmo número no título; sem o texto, nada", () => {
  let com = 0;
  // G1028 A1: o nome que já diz o número ("Duplo" com 2, "Triplo" com 3, "Booster …" com 1) fica sem ele.
  const nomeDiz = (nome, n) =>
    ({ 1: /\bunit[aá]rio\b/i, 2: /\bduplo\b/i, 3: /\btriplo\b/i, 4: /\bqu[aá]druplo\b/i })[n]?.test(nome) ||
    (n === "1" && /^booster\s+(?!(box|bundle)\b)/i.test(nome));
  // Inventado: a Gift Collection com "2 pacotes" no O que vem e "Duplo" no nome.
  const heroines = selado("onepiece-gift-collection-one-piece-heroines");
  const duplo = { ...heroines, name: "Gift Collection Duplo - One Piece HEROINES", headline: undefined };
  assert.ok(contentsOf(duplo).startsWith("2 pacotes"), "o O que vem da Heroines começa com 2 pacotes");
  assert.ok(nomeDiz(duplo.name, "2"), "o helper conhece o 2 do Duplo");
  for (const s of [...selados, duplo]) {
    const n = /^(\d+) pacotes?\b/i.exec(contentsOf(s) ?? "")?.[1];
    // G1198: o pacote do OP18 diz "(1 pacote)" (testes em g1198-pacote-ou-caixa).
    if (packOrBox(s) === "pack") {
      assert.ok(titulo(s).includes("(1 pacote)"), titulo(s));
      continue;
    }
    if (n && !/\d+\s*pacotes?\b/i.test(s.name) && !nomeDiz(s.headline ?? s.name, n)) {
      com++;
      // G1018 R4: na ETB os pacotes saem quando não cabem em 60 (testes da R4 abaixo).
      assert.ok(titulo(s).includes(`(${n} pacote`) || titulo(s).startsWith("ETB "), titulo(s));
    } else {
      assert.equal(sealedPacks(s), "", s.slug);
      assert.ok(!/\(\d+ pacotes?\)/.test(titulo(s)), titulo(s));
    }
  }
  assert.ok(com >= 10, `${com} selados com pacotes`);
  // "1 Double Pack: 2 pacotes..." não começa com pacotes: o DP-13 fica sem número.
  const dp13 = selados.find((s) => /DP-?13/.test(s.name));
  assert.ok(contentsOf(dp13).startsWith("1 Double Pack"));
  assert.equal(sealedPacks(dp13), "");
});

test("R2: o nome que já diz os pacotes não ganha outro número", () => {
  const base = selado(CAIXA);
  assert.equal(sealedPacks({ ...base, name: `${base.name} 24 pacotes` }), "");
});

test("R2: a description fica fora (KEPT_UNTIL_168B e preço não mudam)", () => {
  const page = readFileSync(new URL("../app/selado/[slug]/page.tsx", import.meta.url), "utf8");
  assert.ok(page.includes("title: sealedProductTitle(item),"));
  assert.ok(page.includes('KEPT_UNTIL_168B.has(item.slug) ? `, por ${brl(item.price)}` : ""'));
  assert.ok(page.includes('KEPT_UNTIL_168B.has(item.slug) ? ` Último preço ${brl(item.price)}.` : ""'));
});

/* ── R3 · sem jogo repetido e com teto de 60 ─────────────────────────────── */

test("R3: nenhum título de selado repete o jogo", () => {
  for (const s of selados) {
    const t = titulo(s);
    assert.ok(vezes(t, s.gameLabel) <= Math.max(1, vezes(s.headline ?? s.name, s.gameLabel)), t);
  }
  assert.equal(titulo(selado(CAIXA)).split("One Piece").length - 1, 1);
});

test("R3 (G1221): todo título tem a marca; passa de 60 só sem o jogo e com nome e pacotes inteiros", () => {
  for (const s of selados) {
    const t = titulo(s);
    assert.ok(t.endsWith(" | Collecta"), t);
    // A ETB (R4) começa por "ETB {coleção}" e tem os testes dela abaixo.
    if (t.length > TITLE_MAX && !t.startsWith("ETB ")) {
      // G1221: o jogo é o 1º a sair, antes de cortar o nome.
      assert.ok(!t.includes(` · ${s.gameLabel}`), t);
      assert.ok(t.includes(sealedPacks(s)), t);
    }
  }
  assert.ok(titulo(selado(CAIXA)).length <= TITLE_MAX);
  assert.ok(titulo(selado(PACOTE)).length <= TITLE_MAX);
});

test("R3 (G1221): corta o jogo, depois o subtítulo da coleção; a marca, o nome e o código ficam", () => {
  const base = { game: "onepiece", gameLabel: "One Piece", language: "Inglês" };
  assert.equal(sealedProductTitle({ ...base, name: "Case OP18" }).absolute, "Case OP18 · One Piece | Collecta");
  const longo = { ...base, name: "Sleeve Oficial Edição de Teste OP18 The Dominance of God Azul" };
  assert.equal(sealedProductTitle(longo).absolute, "Sleeve Oficial Edição de Teste OP18 Azul | Collecta");
  const maior = { ...base, name: "Sleeve Oficial Edição de Teste Comprida OP18 The Dominance of God Azul Claro" };
  assert.equal(sealedProductTitle(maior).absolute, "Sleeve Oficial Edição de Teste Comprida OP18 Azul Claro | Collecta");
  const caixa = selado(CAIXA);
  assert.equal(titulo(caixa), "Booster Box One Piece OP18 (24 pacotes) | Collecta");
});

test("R3: o h1 e o link do selado continuam com o nome gravado", () => {
  const view = readFileSync(new URL("../components/product/SealedDetailView.tsx", import.meta.url), "utf8");
  assert.ok(!view.includes("sealedProductTitle"));
  const links = readFileSync(new URL("../lib/sealed-links.ts", import.meta.url), "utf8");
  assert.ok(links.includes("return s.headline ?? s.name;"));
});

/* ── R4 · título das Coleções Treinador Avançado ─────────────────────────── */

const ETB_PRISMATICAS = "pokemon-etb-prismatic-evolution";
const ETB_30_ANOS = "pokemon-etb-30-anos-ing";
const etbs = () => selados.filter((s) => /cole[cç][aã]o treinador avan[cç]ado/i.test(s.name));

test("R4 (G1221 + G1247): as duas ETB do E431 ficam com os pacotes e a marca; \"– Elite Trainer Box\" sai para caber em 60", () => {
  const prismaticas = titulo(selado(ETB_PRISMATICAS));
  const trinta = titulo(selado(ETB_30_ANOS));
  // G1317: as duas dizem "Inglês" no title, dentro dos 60; com ele, "– Elite Trainer Box" (G1247) não cabe.
  assert.equal(prismaticas, "ETB Evoluções Prismáticas Inglês (9 pacotes) | Collecta");
  assert.equal(trinta, "ETB Celebração de 30 Anos Inglês (9 pacotes) | Collecta");
  assert.equal(prismaticas.length, 55);
  assert.equal(trinta.length, 55);
  // Os pacotes vêm do "O que vem" das duas, que diz 9.
  assert.equal(sealedPacks(selado(ETB_PRISMATICAS)), "(9 pacotes)");
  assert.equal(sealedPacks(selado(ETB_30_ANOS)), "(9 pacotes)");
});

test("R4 (G1221 + G1247): \"– Elite Trainer Box\" quando cabe em 60, senão sai; os pacotes e a marca ficam", () => {
  const reinado = { game: "pokemon", gameLabel: "Pokémon", name: "Coleção Treinador Avançado - Megaevolução 6 - Reinado Delta" };
  assert.equal(sealedPacks(reinado), "(9 pacotes)");
  // G1247 (regra do Lead, 21881): "Elite Trainer Box" quando cabe, com a marca: 60.
  assert.equal(titulo(reinado), "ETB Reinado Delta (9 pacotes) – Elite Trainer Box | Collecta");
  assert.equal(titulo(reinado).length, 60);
  // Com "(ING)" no nome, igual: o idioma não entra no título.
  assert.equal(titulo({ ...reinado, name: `(ING) ${reinado.name}` }), "ETB Reinado Delta (9 pacotes) – Elite Trainer Box | Collecta");
  // Coleção de nome curto: também "Elite Trainer Box", nunca "Coleção Treinador Avançado".
  const curta = { game: "pokemon", gameLabel: "Pokémon", name: "Coleção Treinador Avançado - Megaevolução 9 - Tal" };
  assert.equal(titulo(curta), "ETB Tal – Elite Trainer Box | Collecta");
});

test("R4: Pokémon Center mantém o nome logo depois da coleção; sem espaço para \"– Elite Trainer Box\", ela sai", () => {
  // G1317: e o "Inglês" vem depois de Pokémon Center.
  assert.equal(titulo(selado("pokemon-etb-30th-pokemon-center")), "ETB Celebração de 30 Anos Pokémon Center Inglês | Collecta");
  assert.equal(
    titulo(selado("pokemon-ing-colecao-treinador-avancado-megaevolucao-2-5-herois-excelsos-pokemon-center")),
    "ETB Heróis Excelsos Pokémon Center Inglês | Collecta",
  );
});

test("R4: toda Coleção Treinador Avançado leva ETB na frente, a coleção e nunca a série", () => {
  const lista = etbs();
  assert.equal(lista.length, 5);
  for (const s of lista) {
    const t = titulo(s);
    assert.ok(t.startsWith("ETB "), t);
    // G1221 + G1247: a marca sempre; "– Elite Trainer Box" quando cabe; até 60.
    assert.ok(t.endsWith(" | Collecta"), t);
    assert.ok(!t.includes("Treinador Avançado"), t);
    assert.ok(t.length <= 60, t);
    assert.ok(!/escarlate e violeta|megaevolu[cç][aã]o \d/i.test(t), t);
    assert.equal(vezes(t, "ETB"), 1, t);
    // O formato fica como na main: o nome não casa com SEALED_FORMATS.
    assert.equal(s.format, undefined, s.slug);
  }
  // G1247: a Elite Trainer Box sem "Coleção Treinador Avançado" também leva ETB na frente.
  // Fora da regra: o nome que já diz ETB solto.
  assert.equal(titulo(selado("pokemon-etb-pitch-black-ing")), "ETB Pitch Black – Elite Trainer Box · Pokémon | Collecta");
  assert.equal(selado("pokemon-etb-pitch-black-ing").format, "Elite Trainer Box");
  const comEtb = { game: "pokemon", gameLabel: "Pokémon", name: "Coleção Treinador Avançado - Megaevolução 6 - Reinado Delta ETB" };
  assert.ok(!titulo(comEtb).startsWith("ETB "), titulo(comEtb));
  assert.equal(vezes(titulo(comEtb), "ETB"), 1, titulo(comEtb));
});

/* ── R6 · a coleção de cartas OP18 e as cartas dela citam a caixa e o case ─── */

const CASE = "onepiece-case-op18";

test("R6: sealedForSet do OP18 devolve a caixa e o case, com o código das cartas", async () => {
  const { sealedForSet, sealedForShelf, sealedLinkName } = await import("../lib/sealed-links.ts");
  const cartasOP18 = lido.singles.filter((s) => s.game === "onepiece" && s.set === "OP18");
  assert.ok(cartasOP18.length > 0, "o catálogo de teste tem cartas OP18");
  const achados = sealedForSet("onepiece", "OP18", lido.sealed).map((s) => s.slug).sort();
  assert.deepEqual(achados, [CAIXA, CASE].sort());
  for (const s of sealedForSet("onepiece", "OP18", lido.sealed)) {
    assert.equal(sealedLinkName(s), s.headline ?? s.name);
  }
  // Nenhuma prateleira nova, e o 30th continua igual.
  for (const shelf of ["booster-box", "case", "combo-de-pacotes", "blister"]) {
    assert.deepEqual(sealedForShelf("onepiece", shelf, lido.sealed, []), []);
  }
  assert.deepEqual(sealedForSet("onepiece", "OP17", lido.sealed), []);
  assert.deepEqual(
    sealedForSet("pokemon", "30C", lido.sealed).map((s) => s.slug),
    lido.sealed.filter((s) => s.slug === "pokemon-30th-booster-jp").map((s) => s.slug),
  );
});

test("R6: com o produto fora da loja, o link não aparece", async () => {
  const { sealedForSet } = await import("../lib/sealed-links.ts");
  const semCaixa = lido.sealed.filter((s) => s.slug !== CAIXA);
  assert.deepEqual(sealedForSet("onepiece", "OP18", semCaixa).map((s) => s.slug), [CASE]);
  const semNenhum = semCaixa.filter((s) => s.slug !== CASE);
  assert.deepEqual(sealedForSet("onepiece", "OP18", semNenhum), []);
  // As duas páginas passam só o selado à venda (catalog.sealed); o esgotado fica em soldOut.
  assert.ok(lido.soldOut.sealed.length > 0);
  assert.ok(lido.soldOut.sealed.every((s) => !lido.sealed.some((v) => v.slug === s.slug)));
  const colecao = readFileSync(new URL("../app/singles/[jogo]/colecao/[set]/page.tsx", import.meta.url), "utf8");
  assert.ok(colecao.includes("sealedForSet(jogo, found.code, catalog.sealed)"));
  const carta = readFileSync(new URL("../app/carta/[slug]/page.tsx", import.meta.url), "utf8");
  assert.ok(carta.includes("sealedForSet(item.game, item.set, sealed)"));
});

// R5: o OP18 ganha o "Sobre" (aboutOnly), sem página de coleção. Caixa, pacote e DP-13 se citam.
const DP13 = "onepiece-case-double-pack-op18";
const OP18_SUMMARY =
  "Décima oitava coleção de boosters do One Piece Card Game, lançada em inglês em 20 de novembro de 2026. Os temas são Water Seven e os Holy Knights of God: Saint Gunko e Saint Shamrock estreiam no jogo, e a carta Super Alt Art é da Nico Robin.";
// O "O que vem" da main, copiado à mão: a entrada nova só muda o lugar das linhas.
// G1221: a caixa ganhou a frase da caixa display fechada (texto do Designer).
const OP18_MAIN = {
  [CAIXA]: "24 pacotes com 12 cartas cada, 288 no total. Em inglês. Os pacotes vêm dentro da caixa display fechada, com o lacre original de fábrica.",
  [PACOTE]: "1 pacote com 12 cartas. Em inglês.",
  [DP13]: "1 Double Pack: 2 pacotes OP-18 com 12 cartas cada e 1 carta DON!!, de 2 modelos. Cartas em inglês.",
};

test("R5: caixa, pacote e DP-13 caem no OP18; o case fica fora", async () => {
  const { collectionOf } = await import("../lib/sealed-guide.ts");
  for (const slug of Object.keys(OP18_MAIN)) {
    assert.ok(selado(slug), slug);
    assert.equal(collectionOf(selado(slug))?.slug, "op18", slug);
  }
  assert.equal(collectionOf(selado(CASE)), undefined);
  // Nenhum outro selado do catálogo entra.
  const dentro = selados.filter((s) => collectionOf(s)?.slug === "op18").map((s) => s.slug).sort();
  assert.deepEqual(dentro, Object.keys(OP18_MAIN).sort());
});

test("R5: os campos da entrada são os do Designer", async () => {
  const { SEALED_COLLECTIONS } = await import("../lib/sealed-guide.ts");
  const op18 = SEALED_COLLECTIONS.filter((c) => c.game === "onepiece" && c.slug === "op18");
  assert.equal(op18.length, 1);
  const [c] = op18;
  assert.equal(c.name, "OP-18 — The Dominance of God");
  assert.equal(c.short, "OP18");
  assert.equal(c.released, "2026-11-20");
  assert.equal(c.aboutOnly, true);
  assert.equal(c.summary, OP18_SUMMARY);
  assert.equal(c.summary.length, 241);
  assert.equal(c.nameEN, undefined);
});

test("R5: o O que vem dos três fica igual à main, e o case segue sem", () => {
  for (const [slug, texto] of Object.entries(OP18_MAIN)) assert.equal(contentsOf(selado(slug)), texto, slug);
  assert.equal(contentsOf(selado(CASE)), undefined);
});

test("R5: sem página de coleção, sem link VER e com os três em Mais produtos de OP18", async () => {
  const g = await import("../lib/sealed-guide.ts");
  const c = g.collectionOf(selado(CAIXA));
  const irmaos = g.collectionItems(c, lido.sealed).map((s) => s.slug).sort();
  assert.deepEqual(irmaos, Object.keys(OP18_MAIN).sort());
  assert.equal(g.hasCollectionPage(c, irmaos.length), false);
  assert.equal(g.collectionBySlug("onepiece", "op18"), undefined);
  assert.ok(!g.liveCollections(lido.sealed).some(({ collection }) => collection.slug === "op18"));
  for (const slug of irmaos) {
    const outros = irmaos.filter((s) => s !== slug);
    assert.equal(outros.length, 2, slug);
  }
  // A página do selado usa o "Sobre" quando há coleção, e o título do bloco vem do short.
  const pagina = readFileSync(new URL("../app/selado/[slug]/page.tsx", import.meta.url), "utf8");
  assert.ok(pagina.includes("<SealedCollectionAbout collection={collection}"));
  assert.ok(pagina.includes("title={`Mais produtos de ${collection.short}`}"));
});

test("R5: o JSON-LD dos três ganha o resumo, a data e a coleção; o case não muda", async () => {
  const { sealedProductJsonLd } = await import("../lib/seo.ts");
  for (const slug of Object.keys(OP18_MAIN)) {
    const ld = sealedProductJsonLd(carta(selado(slug)));
    assert.ok(ld.description.endsWith(OP18_SUMMARY), slug);
    assert.equal(ld.releaseDate, "2026-11-20");
    assert.ok(ld.additionalProperty.some((p) => p.name === "Coleção" && p.value === "OP-18 — The Dominance of God"));
  }
  const ld = sealedProductJsonLd(carta(selado(CASE)));
  assert.equal(ld.releaseDate, undefined);
  assert.ok(!ld.description.includes("Décima oitava"));
  assert.ok(!ld.additionalProperty.some((p) => p.name === "Coleção"));
});
