import "./hooks.mjs";
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync, readdirSync, statSync } from "node:fs";

// G1223 (18ª volta do Designer, review/design.md "18ª volta"): title e description das páginas
// que não são produto. V18-1 coleção de avulsas sempre com a marca; V18-2 separador " | Collecta";
// V18-3 títulos até 60; V18-4 descriptions até 155 com o "6x"; /one-piece vai para o hub.
// G320: a resposta do guia de Riftbound não fala mais em deck pronto.
// Com o " sem juros" ligado, o caso mais longo (cada processo de teste tem o seu env).
process.env.NEXT_PUBLIC_PARCELAS_SEM_JUROS = "1";
const { collectionTitle, collectionDescription, sealedCollectionTitle, TITLE_MAX, DESCRIPTION_MAX } = await import("../lib/titles.ts");
const { sealedStockFit, sealedTitle, gradedDescription } = await import("../lib/stock-words.ts");
const { GAME_HUBS, hubDescription } = await import("../lib/game-hubs.ts");
const { GUIDES, guideBySlug } = await import("../lib/guides.ts");
const { GIFT_GUIDE_SLUG } = await import("../lib/gift-pickup.ts");
const { SEALED_SHELVES, collectionBySlug } = await import("../lib/sealed-guide.ts");
const { SEM_JUROS } = await import("../lib/payment.ts");

const le = (arquivo) => readFileSync(new URL(`../${arquivo}`, import.meta.url), "utf8");
const marca = (t) => `${t} | Collecta`;
const JOGO = { pokemon: "Pokémon", onepiece: "One Piece", riftbound: "Riftbound" };

test("V18-1: título da coleção de avulsas igual à tabela do Designer, sempre com a marca e até 60", () => {
  const casos = [
    ["onepiece", "EB01", "Cartas avulsas EB01 Memorial Collection | Collecta"],
    ["onepiece", "EB05", "Cartas EB05 One Piece Heroines Edition Vol.2 | Collecta"],
    ["onepiece", "OP09", "Cartas avulsas OP09 Emperors in the New World | Collecta"],
    ["onepiece", "OP15", "Cartas avulsas OP15 Adventure on Kami's Island | Collecta"],
    ["onepiece", "OP16", "Cartas avulsas OP16 The Time of Battle | Collecta"],
    ["onepiece", "OP17", "Cartas OP17 The World's Strongest Warriors | Collecta"],
    ["onepiece", "OP18", "Cartas avulsas OP18 The Dominance of God | Collecta"],
    ["pokemon", "ARTG", "Cartas avulsas Estrelas Radiantes (ARTG) | Collecta"],
    ["pokemon", "BSTG", "Cartas avulsas Astros Cintilantes (BSTG) | Collecta"],
    ["pokemon", "SITTG", "Cartas avulsas Tempestade Prateada (SITTG) | Collecta"],
    ["pokemon", "SFS", "Cartas avulsas Destinos Brilhantes (SFS) | Collecta"],
    ["pokemon", "MEP", "Cartas avulsas Megaevolução: Promo (MEP) | Collecta"],
    ["pokemon", "SVP", "Cartas avulsas Escarlate e Violeta: Promo (SVP) | Collecta"],
    ["pokemon", "PBL", "Cartas avulsas Escuridão Absoluta (PBL) | Collecta"],
  ];
  for (const [game, code, esperado] of casos) {
    const titulo = collectionTitle(game, code, JOGO[game]);
    assert.equal(typeof titulo, "string", `${code}: sem absolute, o layout põe a marca`);
    assert.equal(marca(titulo), esperado, code);
    assert.ok(marca(titulo).length <= TITLE_MAX, `${code}: ${marca(titulo).length}`);
  }
});

test("V18-1: o código da coleção nunca sai do título", () => {
  for (const [game, code] of [["pokemon", "SITTG"], ["pokemon", "BSTG"], ["onepiece", "OP17"], ["onepiece", "EB05"]]) {
    assert.match(collectionTitle(game, code, JOGO[game]), new RegExp(`\\b${code}\\b`));
  }
});

test("V18-2: o layout põe ' | Collecta' e nenhum texto do site usa ' — Collecta'", () => {
  const layout = le("app/layout.tsx");
  assert.match(layout, /template: "%s \| Collecta"/);
  assert.doesNotMatch(layout, /%s — Collecta/);
  const fontes = [];
  const anda = (dir) => {
    for (const nome of readdirSync(new URL(`../${dir}`, import.meta.url))) {
      const caminho = `${dir}/${nome}`;
      if (statSync(new URL(`../${caminho}`, import.meta.url)).isDirectory()) anda(caminho);
      else if (/\.tsx?$/.test(nome)) fontes.push(caminho);
    }
  };
  ["app", "lib", "components"].forEach(anda);
  const comTravessao = fontes.filter((f) => /["`'][^"`'\n]*— Collecta/.test(le(f)));
  assert.deepEqual(comTravessao, []);
});

test("V18-3: coleção de selado no molde do Designer, até 60 com a marca", () => {
  const casos = [
    ["Megaevolução — Reinado Delta", "Reinado Delta: selados, preços e o que vem | Collecta"],
    ["Megaevolução — Escuridão Absoluta", "Escuridão Absoluta: selados, preços e o que vem | Collecta"],
    ["Celebração de 30 Anos", "Celebração de 30 Anos: selados e o que vem | Collecta"],
    ["Box Coleção Mega Forças", "Box Coleção Mega Forças: selados e o que vem | Collecta"],
    ["Box Coleção Pokémon Center (Japão)", "Box Coleção Pokémon Center (Japão): selados | Collecta"],
    ["GEM Pack (chinês simplificado)", "GEM Pack (chinês simplificado): selados | Collecta"],
    ["Card Display 30th Celebration (chinês)", "Card Display 30th Celebration (chinês): selados | Collecta"],
    ["Vendetta", "Vendetta: selados, preços e o que vem | Collecta"],
  ];
  for (const [nome, esperado] of casos) {
    assert.equal(marca(sealedCollectionTitle(nome)), esperado, nome);
    assert.ok(marca(sealedCollectionTitle(nome)).length <= TITLE_MAX, nome);
  }
  const page = le("app/selado/[slug]/[colecao]/page.tsx");
  assert.match(page, /title: sealedCollectionTitle\(collection\.name\)/);
});

test("V18-3: guias, prateleiras de selado e hubs até 60 com a marca", () => {
  const longos = [
    ...GUIDES.map((g) => [`/guia/${g.slug}`, g.metaTitle]),
    ...SEALED_SHELVES.map((s) => [`/selado/${s.game}/${s.slug}`, s.title]),
    ...GAME_HUBS.map((h) => [h.path, h.title]),
  ].filter(([, t]) => marca(t).length > TITLE_MAX);
  assert.deepEqual(longos, []);
  // G1246: o guia de presente mudou de endereço e de title, sem Natal.
  assert.equal(guideBySlug(GIFT_GUIDE_SLUG).metaTitle, "Presente Pokémon até R$ 100: o que comprar");
  assert.equal(SEALED_SHELVES.find((s) => s.slug === "elite-trainer-box").title, "ETB Pokémon: Coleção Treinador Avançado");
});

test("V18-3: títulos fixos da tabela", () => {
  const casos = [
    ["app/acessorios/page.tsx", "Acessórios de TCG: sleeves, deck box e álbum"],
    ["app/cartinhas-pokemon/page.tsx", "Cartinhas Pokémon originais: selados e avulsas"],
    ["app/selado/page.tsx", "Selados de TCG: booster box, ETB e blister"],
    ["app/torneios/page.tsx", "Torneios de TCG em Goiânia: semanais e gratuitos"],
  ];
  for (const [arquivo, titulo] of casos) {
    assert.ok(le(arquivo).includes(`"${titulo}"`), arquivo);
    assert.ok(marca(titulo).length <= TITLE_MAX, arquivo);
  }
});

test("V18-3: título da lista de selados do jogo até 60, com a forma curta do kit", () => {
  const lista = ["Booster Box OP-14", "Starter Deck ST-29", "Kit Colecionável Luffy"].map((name) => ({ name }));
  const titulo = sealedTitle("One Piece", lista);
  assert.ok(marca(titulo).length <= TITLE_MAX, titulo);
  assert.match(titulo, /^Selados One Piece: /);
});

test("V18-4: description da coleção de avulsas até 155 e sempre com o 6x sem juros", () => {
  assert.equal(SEM_JUROS, " sem juros");
  assert.equal(
    collectionDescription("pokemon", "SITTG", "Pokémon", 4),
    `4 cartas avulsas da coleção Tempestade Prateada (SITTG) de Pokémon na Collecta. Pix ou cartão em até 6x${SEM_JUROS} e envio para todo o Brasil.`,
  );
  assert.equal(
    collectionDescription("onepiece", "OP18", "One Piece", 14),
    `14 cartas avulsas da coleção The Dominance of God (OP18) de One Piece na Collecta. Pix ou cartão em até 6x${SEM_JUROS} e envio para todo o Brasil.`,
  );
  for (const [game, code] of [["pokemon", "ARTG"], ["pokemon", "BSTG"], ["pokemon", "SFS"], ["onepiece", "EB05"], ["onepiece", "OP17"], ["pokemon", "PBL"]]) {
    for (const n of [1, 99, 1000]) {
      const d = collectionDescription(game, code, JOGO[game], n);
      assert.ok(d.length <= DESCRIPTION_MAX, `${code} ${n}: ${d.length}`);
      assert.match(d, /em até 6x/, code);
      assert.match(d, new RegExp(`\\(${code}\\)`), code);
    }
  }
});

test("V18-4: description da coleção de selado até 155, com os formatos e o Pix", () => {
  const reinado = ["Booster Box Reinado Delta", "Blister Quadruplo Reinado Delta", "Combo de Pacotes Reinado Delta"].map((name) => ({ name }));
  const fim = [". Lacre original, Pix ou cartão e envio para todo o Brasil.", ". Lacre original e envio para todo o Brasil."];
  const d = sealedStockFit("Reinado Delta", reinado, fim, true);
  assert.match(d, /^3 (produtos )?selados de Reinado Delta (em estoque )?na Collecta: booster box, blister e combo( de pacotes)?\. Lacre original, Pix ou cartão e envio para todo o Brasil\.$/);
  assert.ok(d.length <= DESCRIPTION_MAX);
  assert.equal(sealedStockFit("Reinado Delta", [], fim, true), null);
  // Pré-venda não vira estoque: o " em estoque e 1 em pré-venda" nunca sai.
  const comPre = [{ name: "Booster Box X" }, { name: "Blister Y", shipsFrom: "2027-01-20" }];
  assert.match(sealedStockFit("X", comPre, fim, true), /em estoque e 1 em pré-venda/);
});

test("V18-4: description dos hubs e das graduadas até 155", () => {
  const pokemon = GAME_HUBS.find((h) => h.game === "pokemon");
  assert.equal(
    hubDescription(pokemon, 50, 420),
    "Pokémon TCG na Collecta: 50 selados e 420 cartas avulsas em estoque. Loja física em Goiânia, envio para todo o Brasil, Pix ou cartão.",
  );
  for (const hub of GAME_HUBS) {
    for (const [boxes, cards] of [[0, 0], [1, 1], [999, 9999]]) {
      const d = hubDescription(hub, boxes, cards);
      assert.ok(d.length <= DESCRIPTION_MAX, `${hub.game} ${boxes}/${cards}: ${d.length}`);
      assert.doesNotMatch(d, /R\$|\b0 /);
    }
  }
  const slabs = Array.from({ length: 100 }, () => ({ grade: "PSA 10" }));
  const g = gradedDescription("One Piece", slabs);
  assert.ok(g.length <= DESCRIPTION_MAX, g);
  assert.match(g, /^100 cartas One Piece graduadas na Collecta: slabs PSA com foto real\. Pix ou cartão em até 6x/);
});

test("V18-4: descriptions fixas da tabela até 155", () => {
  for (const arquivo of ["app/cartinhas-pokemon/page.tsx", "app/selado/page.tsx", "app/guia/page.tsx", "app/politica-de-devolucao/page.tsx"]) {
    const d = /description:\s*\n?\s*["`]([^"`]+)["`]/.exec(le(arquivo))?.[1];
    assert.ok(d, arquivo);
    assert.ok(d.length <= DESCRIPTION_MAX, `${arquivo}: ${d.length}`);
  }
});

test("V18-4: /one-piece vai para o hub /one-piece-card-game (301)", () => {
  const config = le("next.config.mjs");
  assert.match(config, /source: "\/one-piece", destination: "\/one-piece-card-game", permanent: true/);
});

test("G320: a resposta do guia de Riftbound só fala em cartas avulsas", () => {
  const texto = JSON.stringify(guideBySlug("como-comecar-riftbound"));
  assert.doesNotMatch(texto, /deck pronto/i);
  assert.match(texto, /Para começar, o caminho mais curto são as cartas avulsas de uma lista\./);
});
