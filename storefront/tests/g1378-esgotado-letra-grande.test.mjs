// G1378 (gaps.md; design.md "Aviso de item esgotado (SoldOutLines)"): com zoom ou letra grande, a
// lista de itens esgotados fica estreita, a coluna do nome encolhe até 0 e o nome sai do cartão e
// cobre o "Tirar". Abaixo de 14em de lista (@container), o nome vai para a 1ª linha com a largura
// toda e quebra palavra comprida; arte e "Tirar" ficam lado a lado embaixo. O texto não muda.
import "./letra-grande-telas.mjs";
import assert from "node:assert/strict";
import { registerHooks } from "node:module";
import test from "node:test";
import { a100 } from "./letra-grande.mjs";

// O aviso lê o carrinho pelo useCart: aqui o carrinho é inventado, com os itens esgotados do teste.
registerHooks({
  resolve(spec, ctx, next) {
    if (spec === "@/lib/cart") {
      const fonte = "export function useCart(){return globalThis.__carrinhoG1378}";
      return { url: `data:text/javascript,${encodeURIComponent(fonte)}`, shortCircuit: true };
    }
    return next(spec, ctx);
  },
});

const { createElement: h } = await import("react");
const { renderToStaticMarkup: html } = await import("react-dom/server");
const { default: SoldOutLines } = await import("@/components/cart/SoldOutLines");

const linha = (sku, name, meta) => ({ slug: sku, sku, kind: "sealed", name, meta, seller: "Collecta", price: 1000, qty: 1 });
// Nome inventado, com uma palavra de 38 letras sem espaço: maior que a lista a 320 com zoom 200%.
const LONGO = "Coleção Superfantasmagoricamenteextraordinária Pokémon";
const desenha = (soldOut, lines = [linha("fica", "Booster que fica", "Pokémon")]) => {
  globalThis.__carrinhoG1378 = { lines, soldOut, remove: () => {} };
  return html(h(SoldOutLines));
};
const classes = (s) => [...s.matchAll(/class="([^"]*)"/g)].map((m) => m[1]);

const UL = "mt-3 divide-y-2 divide-outline @container";
const LI = "flex items-center gap-3 py-2.5 last:pb-0 @max-[14em]:flex-wrap @max-[14em]:gap-y-2";
const COLUNA = "min-w-0 flex-1 @max-[14em]:order-first @max-[14em]:basis-full";
const NOME = "text-[15px] font-bold leading-tight text-white @max-[14em]:[overflow-wrap:anywhere]";

test("G1378.1 a lista é o container e as 4 classes estão no lugar certo, em cada item", () => {
  const s = desenha([linha("a", "ETB 30 Anos", "Pokémon · Inglês"), linha("b", LONGO, "Pokémon")]);
  const c = classes(s);
  assert.equal(c.filter((x) => x === UL).length, 1);
  assert.equal(c.filter((x) => x === LI).length, 2);
  assert.equal(c.filter((x) => x === COLUNA).length, 2);
  assert.equal(c.filter((x) => x === NOME).length, 2);
  // A ordem: lista, item, arte, coluna, nome; o nome continua o 1º div da coluna.
  assert.match(s, new RegExp(`<ul class="${UL.replace(/[[\]().*+?^$|\\]/g, "\\$&")}"><li class="`));
  assert.ok(s.includes(`<div class="${COLUNA}"><div class="${NOME}">ETB 30 Anos</div>`));
});

test("G1378.2 nome inventado longo, sem espaço: sai inteiro, na classe que quebra a palavra", () => {
  const s = desenha([linha("b", LONGO, "Pokémon")]);
  assert.equal("Superfantasmagoricamenteextraordinária".length, 38);
  assert.ok(s.includes(`<div class="${NOME}">${LONGO}</div>`), "o nome inteiro, sem corte nem reticências");
  // O nome não é truncate nem line-clamp: com a lista estreita, ele quebra e fica no cartão.
  const nome = c1(s, LONGO);
  assert.doesNotMatch(nome, /truncate|line-clamp/);
  assert.match(nome, /@max-\[14em\]:\[overflow-wrap:anywhere\]/);
  // O "Tirar" segue com 44 px de altura e o mesmo nome no leitor de tela.
  assert.ok(s.includes(`aria-label="Tirar ${LONGO} do carrinho"`));
  assert.match(s, /class="min-h-\[44px\] shrink-0 [^"]*">Tirar<\/button>/);
});

/** A classe do elemento cujo texto é `texto`. */
function c1(s, texto) {
  const m = new RegExp(`class="([^"]*)">${texto}<`).exec(s);
  assert.ok(m, texto);
  return m[1];
}

test("G1378.3 a 100% (sem @container e sem @max-[…]) o aviso é o de antes, com 1 e com 2 itens", () => {
  const ANTES = {
    ul: "mt-3 divide-y-2 divide-outline",
    li: "flex items-center gap-3 py-2.5 last:pb-0",
    coluna: "min-w-0 flex-1",
    nome: "text-[15px] font-bold leading-tight text-white",
  };
  for (const itens of [[linha("a", "ETB 30 Anos", "Pokémon")], [linha("a", "ETB 30 Anos", "Pokémon"), linha("b", LONGO, "Pokémon")]]) {
    for (const lines of [[], [linha("fica", "Booster que fica", "Pokémon")]]) {
      const hoje = a100(desenha(itens, lines));
      const antes = desenha(itens, lines)
        .replace(UL, ANTES.ul)
        .replaceAll(LI, ANTES.li)
        .replaceAll(COLUNA, ANTES.coluna)
        .replaceAll(NOME, ANTES.nome);
      assert.equal(hoje, antes, `${itens.length} item(ns), ${lines.length ? "com" : "sem"} o resto`);
    }
  }
});

test("G1378.4 o texto do aviso não muda", () => {
  const um = desenha([linha("a", "ETB 30 Anos", "Pokémon")]);
  assert.ok(um.includes(">1 item do carrinho esgotou</h2>"));
  assert.ok(um.includes(">Ele não entra no total nem no pedido.</p>"));
  const dois = desenha([linha("a", "ETB 30 Anos", "Pokémon"), linha("b", LONGO, "Pokémon")], []);
  assert.ok(dois.includes(">2 itens do carrinho esgotaram</h2>"));
  assert.ok(dois.includes(">Não sobrou nada para pagar agora.</p>"));
  assert.ok(dois.includes(">VER SELADOS</a>"));
});
