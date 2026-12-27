import "./hooks.mjs";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";

// G1352 (gaps.md; Explorer 27/12): o llms não falava de carta avulsa. As 3 primeiras perguntas da
// página de cada carta (original, condição NM, envio) vão para o llms-full com o mesmo texto, e o
// llms.txt ganha 1 linha em "A loja" com a frase das páginas de avulsas. Sem texto novo: os textos
// saíram da página para lib/single-faq.ts, e a página e os dois llms leem dali.

const MIN = 600;
const carta = { sku: "c1", slug: "c1", game: "pokemon", gameLabel: "Pokémon", kind: "", number: "4/102", name: "Charizard", set: "Base Set", qty: 1, imageURL: "https://exemplo.test/c1.jpg", askBRL: 50, askUSD: 0, cardBRL: 55 };
process.env.STOREFRONT_API = "https://api.exemplo.test";
globalThis.fetch = async () =>
  new Response(JSON.stringify({ fxRate: 5, count: 1, soldOut: [], kits: [], freeShippingMinBRL: MIN, items: [carta] }), {
    headers: { "content-type": "application/json" },
  });

const { SINGLES_PROMISE, singleFaq } = await import("../lib/single-faq.ts");
const { STORE_GAMES } = await import("../lib/store.ts");
const { freeShippingRule } = await import("../lib/free-shipping.ts");
const { llmsLines } = await import("../lib/llms.ts");
const completo = await import("../app/llms-full.txt/route.ts");
const curto = await import("../app/llms.txt/route.ts");

const le = (arquivo) => readFileSync(new URL(`../${arquivo}`, import.meta.url), "utf8");

// O texto da página da carta e da CategoryExtras antes da G1352 (c1ffb88f77e5), letra por letra.
const ORIGINAL = (jogo) =>
  `Sim. Só vendemos cartas oficiais de ${jogo}. Cada uma é conferida à mão antes de entrar no estoque e de novo antes do envio.`;
const NM = "Near Mint: carta sem marcas de uso visíveis, bordas e superfície íntegras, como saiu do booster.";
const OUTRA = "A condição descreve o estado de conservação da carta (NM, LP, MP, HP).";
const ENVIO = "Carta em sleeve e toploader, embalagem rígida e envio para todo o Brasil com código de rastreio. Em Goiânia você pode retirar na loja sem frete.";
const FRASE = "Cada carta é original, conferida uma a uma e enviada em sleeve e toploader para todo o Brasil.";

test("G1352.1 singleFaq dá o texto que a página da carta já mostrava", () => {
  assert.deepEqual(singleFaq("Pokémon", "NM", 0), [
    { q: "A carta é original?", a: ORIGINAL("Pokémon") },
    { q: "O que significa condição NM?", a: NM },
    { q: "Como é o envio?", a: ENVIO },
  ]);
  const lp = singleFaq("One Piece Card Game", "LP", MIN);
  // G1242: LP ganhou a frase dela (antes caía no texto geral, OUTRA). Ver g1360-condicao-e-slab.
  assert.deepEqual(lp[1], { q: "O que significa condição LP?", a: "Lightly Played: carta pouco jogada, com marcas leves de uso nas bordas ou na superfície." });
  assert.notEqual(lp[1].a, OUTRA);
  assert.equal(lp[0].a, ORIGINAL("One Piece Card Game"));
  // Com frete grátis, a regra vem depois de 1 espaço, como o "<> {freeShippingRule(…)}</>" de antes.
  assert.equal(lp[2].a, `${ENVIO} ${freeShippingRule(MIN)}`);
  assert.equal(SINGLES_PROMISE, FRASE);
});

test("G1352.2 a página da carta e as de avulsas leem de lib/single-faq.ts", () => {
  const pagina = le("app/carta/[slug]/page.tsx");
  assert.match(pagina, /\{singleFaq\(item\.gameLabel, item\.condition, freeShippingMinBRL\)\.map\(\(f\) => \(/);
  assert.match(pagina, /<dt className="font-bold text-white">\{f\.q\}<\/dt>\s*<dd className="mt-1">\{f\.a\}<\/dd>/);
  // As 3 ficam antes do "Como pagar?", na mesma ordem de antes.
  assert.ok(pagina.indexOf("singleFaq(") < pagina.indexOf("Como pagar?"));
  for (const velho of ["conferida à mão antes de entrar no", "Near Mint: carta sem marcas", "Carta em sleeve e toploader, embalagem"]) {
    assert.ok(!pagina.includes(velho), velho);
  }
  const extras = le("components/singles/CategoryExtras.tsx");
  assert.match(extras, /\{SINGLES_PROMISE\}/);
  assert.ok(!extras.includes("enviada em sleeve e toploader"));
});

test("G1352.3 llms.txt: 1 linha de carta avulsa em A loja, com a frase do site", async () => {
  const lines = llmsLines({ sealed: [], accessories: [], singles: [], games: [], freeShippingMinBRL: 0, soldOut: { sealed: [], singles: [], accessories: [] }, redirects: new Map() }, "2026-12-27");
  const loja = lines.slice(lines.indexOf("## A loja") + 1, lines.indexOf("", lines.indexOf("## A loja")));
  assert.deepEqual(loja.filter((l) => l.startsWith("- Cartas avulsas")), [`- Cartas avulsas: ${FRASE}`]);
  assert.ok(loja.indexOf(`- Cartas avulsas: ${FRASE}`) < loja.findIndex((l) => l.startsWith("- Torneios:")));
  const txt = await (await curto.GET()).text();
  assert.equal(txt.split("\n").filter((l) => l === `- Cartas avulsas: ${FRASE}`).length, 1);
});

test("G1352.4 llms-full: as 3 perguntas, uma vez cada, em Perguntas frequentes", async () => {
  const txt = await (await completo.GET()).text();
  const faq = txt.slice(txt.indexOf("## Perguntas frequentes"), txt.indexOf("## Cartas avulsas por coleção"));
  const bloco = [
    "### A carta é original?",
    ORIGINAL(STORE_GAMES),
    "",
    "### O que significa condição NM?",
    NM,
    "",
    "### Como é o envio?",
    `${ENVIO} ${freeShippingRule(MIN)}`,
    "",
  ].join("\n");
  assert.ok(faq.includes(bloco), faq);
  for (const q of ["### A carta é original?", "### O que significa condição NM?", "### Como é o envio?"]) {
    assert.equal(txt.split("\n").filter((l) => l === q).length, 1, q);
  }
  assert.equal(STORE_GAMES, "Pokémon, One Piece Card Game e Riftbound");
  // Logo depois das perguntas gerais e antes das dos guias.
  assert.ok(faq.indexOf("### A carta é original?") < faq.indexOf("### O que dar para um adulto que gosta de Pokémon?"));
});
