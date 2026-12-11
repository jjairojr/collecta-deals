import "./hooks.mjs";
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

const { gameLinks, hasPhoneButton, isMenuItemOpen, moreLinks } = await import("../lib/menu.ts");
const ler = (p) => readFileSync(new URL(`../${p}`, import.meta.url), "utf8");
const menu = ler("components/chrome/TabBar.tsx");

const pokemon = { id: "pokemon", name: "Pokémon", graded: true };
const onepiece = { id: "onepiece", name: "One Piece" };
const riftbound = { id: "riftbound", name: "Riftbound" };
const jogos = [pokemon, onepiece, riftbound];

test("no celular, Pokémon e One Piece têm botão; o resto fica no MAIS, na ordem do desenho", () => {
  assert.deepEqual(jogos.filter(hasPhoneButton), [pokemon, onepiece]);
  assert.deepEqual(
    moreLinks(jogos, true).map((i) => `${i.label} ${i.href}`),
    [
      "RIFTBOUND: CARTAS /singles/riftbound",
      "RIFTBOUND: SELADOS /selado/riftbound",
      "ACESSORIOS /acessorios",
      "TORNEIOS /torneios",
      "A LOJA /loja",
      "FRETE E ENTREGA /frete",
    ],
  );
});

test("jogo novo com produto entra no MAIS sozinho, com graduadas se tiver", () => {
  const labels = moreLinks([...jogos, { id: "lorcana", name: "Disney Lorcana", graded: true }]).map((i) => i.label);
  assert.deepEqual(labels.slice(2, 5), ["LORCANA: CARTAS", "LORCANA: SELADOS", "LORCANA: GRADUADAS"]);
  assert.ok(!labels.includes("ACESSORIOS"), "sem acessório em estoque, sem a entrada");
});

test("todo endereço do menu do computador está a no máximo 2 toques no celular", () => {
  const celular = new Set([
    ...jogos.filter(hasPhoneButton).flatMap(gameLinks),
    ...moreLinks(jogos, true),
  ].map((i) => i.href));
  for (const i of [...jogos.flatMap(gameLinks), ...["/acessorios", "/torneios", "/loja"].map((href) => ({ href }))]) {
    assert.ok(celular.has(i.href), i.href);
  }
});

test("o submenu dos jogos fala em cartas avulsas, nos endereços de sempre", () => {
  assert.deepEqual(gameLinks(pokemon), [
    { href: "/singles/pokemon", label: "CARTAS AVULSAS" },
    { href: "/selado/pokemon", label: "SELADOS" },
    { href: "/graduadas/pokemon", label: "GRADUADAS" },
  ]);
  assert.equal(gameLinks(onepiece).length, 2);
  assert.doesNotMatch(menu, /SINGLES/);
});

test("o MAIS fica rosa na página de um item dele", () => {
  const rosa = (p) => moreLinks(jogos, true).some((i) => isMenuItemOpen(i.href, p));
  for (const p of ["/singles/riftbound", "/singles/riftbound/pagina/2", "/selado/riftbound", "/acessorios/sleeves", "/acessorio/x", "/torneios", "/loja", "/frete"]) {
    assert.ok(rosa(p), p);
  }
  for (const p of ["/", "/singles/pokemon", "/selado/onepiece", "/carrinho", "/singles"]) {
    assert.ok(!rosa(p), p);
  }
});

test("o MAIS vale até 930px, no CSS e no toque", () => {
  assert.match(ler("app/globals.css"), /--breakpoint-menu: 58\.15rem;/);
  assert.match(menu, /matchMedia\("\(min-width: 58\.15rem\)"\)/);
  assert.match(menu, /flex items-stretch menu:hidden/);
});

test("o INSERT COIN some de 931 a 1089px, onde ficaria em cima de A LOJA", () => {
  assert.match(menu, /sm:flex menu:hidden min-\[68\.125rem\]:flex">\s+INSERT COIN/);
});

test("o menu segue a ordem da loja: Pokémon primeiro", () => {
  assert.match(ler("app/layout.tsx"), /const games = inGameOrder\(/);
});

test("o primeiro Tab pula para o conteúdo, só onde há o menu da loja", () => {
  const layout = ler("app/layout.tsx");
  const topo = layout.slice(layout.indexOf("<ShopTop>"), layout.indexOf("</ShopTop>"));
  assert.ok(topo.indexOf('href="#conteudo"') > 0 && topo.indexOf('href="#conteudo"') < topo.indexOf("<DeadlineBar"));
  assert.match(layout, /<main id="conteudo" tabIndex=\{-1\}/);
});

test("no computador, o menu diz se está aberto e o Esc fecha", () => {
  assert.match(menu, /aria-expanded=\{open \|\| wide\.open\}/);
  assert.match(menu, /wide\.dismissed\s+\? ""\s+: "group-hover:visible/);
  // o contorno de shared/arcade.css não tem camada: sem o ! ele sai cortado
  assert.match(menu, /focus-visible:outline-offset-\[-3px\]!/);
});
