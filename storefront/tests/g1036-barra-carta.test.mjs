import "./hooks.mjs";
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

// G1036: na carta, a mesma barra fixa do selado no celular, com o ADICIONAR na 1ª tela.
// Regra e testes em review/design.md, seção "G1036 + G1038 + G1037". Só dado inventado.
// O teste 6 do Designer (SealedDetailView e BuyBar sem mudança) é conferido no git diff do PR.
const ler = (arquivo) => readFileSync(new URL(`../${arquivo}`, import.meta.url), "utf8");
const carta = ler("components/product/SingleDetailView.tsx");
const barras = carta.match(/<BuyBar[\s\S]*?<\/BuyBar>/g) ?? [];
const barra = barras[0] ?? "";

const { cardBarNote, cardBarTitle, BAR_PIX_NOTE_MAX } = await import("../lib/card-bar.ts");

const inventada = (over = {}) => ({ name: "Cleffa Inventada", number: "009", price: 50_000, cardPrice: 52_000, ...over });

test("G1036.1: a carta usa a BuyBar e o BUY_BAR_BUTTON, medindo o ADICIONAR da página", () => {
  assert.match(carta, /^import BuyBar, \{ BUY_BAR_BUTTON \} from "@\/components\/product\/BuyBar";$/m);
  assert.match(carta, /^import \{ useOutOfView \} from "@\/lib\/use-out-of-view";$/m);
  assert.match(carta, /const barOpen = useOutOfView\(addButton, `\$\{item\.slug\}:\$\{soldOut\}`\) && !soldOut;/);
  // O ADICIONAR medido é o da página, o mesmo que o watchButton olha.
  assert.match(carta, /<button\s+ref=\{addButton\}\s+type="button"/);
  assert.match(carta, /watchButton\(addButton\.current, trackCardButtonView\)/);
  assert.equal(barras.length, 1);
  assert.match(barra, /className=\{BUY_BAR_BUTTON\}/);
});

test("G1036.2: a barra só existe com a carta em estoque", () => {
  assert.match(carta, /\{barOpen && \(\s*<BuyBar /);
  assert.equal(carta.split("{barOpen &&").length - 1, 1);
  assert.match(carta, /const soldOut = item\.soldOut \|\| gone;/);
});

test("G1036.3: o botão da barra confere o estoque e põe no carrinho como barra_carta", () => {
  assert.match(carta, /^const CARD_BAR_LIST = "barra_carta";$/m);
  assert.match(
    barra,
    /onClick=\{async \(\) => \{\s*const \{ ok, left \} = await checkStock\(\);\s*if \(ok\) \{\s*addMain\(CARD_BAR_LIST, left\);\s*\}\s*\}\}/,
  );
  assert.match(barra, /aria-label="Adicionar ao carrinho"/);
  assert.match(barra, />\s*ADICIONAR\s*<\/button>/);
  // Só o ADICIONAR, como no selado: o COMPRAR AGORA fica na página.
  assert.doesNotMatch(barra, /AGORA|buyNow/);
});

test("G1036.4: com nota, o título começa por ela; sem nota, é nome e número", () => {
  assert.equal(cardBarTitle(inventada({ grade: "PSA 10" })), "PSA 10 · Cleffa Inventada 009");
  assert.equal(cardBarTitle(inventada({ grade: "BGS 9.5" })), "BGS 9.5 · Cleffa Inventada 009");
  assert.equal(cardBarTitle(inventada()), "Cleffa Inventada 009");
  assert.equal(cardBarTitle(inventada({ grade: "" })), "Cleffa Inventada 009");
  assert.match(barra, /<BuyBar title=\{cardBarTitle\(item\)\} price=\{brl\(item\.price\)\} priceNote=\{cardBarNote\(item\)\}>/);
});

test("G1036.5: o \"no Pix\" some a partir de R$ 10.000 e sem preço no cartão", () => {
  assert.equal(BAR_PIX_NOTE_MAX, 1_000_000);
  assert.equal(cardBarNote(inventada({ price: 999_999 })), "no Pix");
  assert.equal(cardBarNote(inventada({ price: 900_000 })), "no Pix");
  assert.equal(cardBarNote(inventada({ price: 1_000_000 })), undefined);
  assert.equal(cardBarNote(inventada({ price: 1_500_000 })), undefined);
  assert.equal(cardBarNote(inventada({ cardPrice: undefined })), undefined);
  assert.equal(cardBarNote(inventada({ cardPrice: 0 })), "no Pix");
});

test("G1036.7: a foto da carta continua do mesmo tamanho", () => {
  assert.match(carta, /aspect-\[5\/7\]/);
  assert.match(carta, /\bp-6\b/);
  // A altura do selado (clamp) não vem para a carta.
  assert.doesNotMatch(carta, /h-\[clamp\(/);
});

test("G1036.8: o nome que já traz a nota perde a nota, que fica só na frente", () => {
  const vezes = (t, w) => t.split(w).length - 1;
  const charizard = (name, grade = "PSA 10") => cardBarTitle({ name, number: "199", grade, price: 900_000 });
  for (const name of ["Charizard ex", "Charizard ex (PSA 10)", "Charizard ex PSA 10", "Charizard ex (psa 10)", "Charizard ex PSA10", "PSA 10 Charizard ex", "Charizard ex ( PSA 10 )"]) {
    const t = charizard(name);
    assert.equal(t, "PSA 10 · Charizard ex 199", name);
    assert.equal(vezes(t.toUpperCase().replace(/\s+/g, ""), "PSA10"), 1, t);
  }
  assert.equal(charizard("Blastoise ex (BGS 9.5)", "BGS 9.5"), "BGS 9.5 · Blastoise ex 199");
  assert.equal(charizard("Blastoise ex (BGS 9x5)", "BGS 9.5"), "BGS 9.5 · Blastoise ex (BGS 9x5) 199");
  // Só a nota inteira sai.
  assert.equal(charizard("Charizard ex PSA 100"), "PSA 10 · Charizard ex PSA 100 199");
  assert.equal(charizard("Charizard ex (PSA 9)"), "PSA 10 · Charizard ex (PSA 9) 199");
  assert.equal(charizard("Dracule Mihawk (2026 PSA Magazine Promo)"), "PSA 10 · Dracule Mihawk (2026 PSA Magazine Promo) 199");
  assert.equal(charizard("PSA 10"), "PSA 10 · PSA 10 199");
  assert.equal(charizard("Charizard ex (PSA 10) PSA 10"), "PSA 10 · Charizard ex 199");
  assert.equal(charizard("Charizard ex XPSA 10"), "PSA 10 · Charizard ex XPSA 10 199");
});

test("G1036.9: carta sem nota fica com o nome inteiro", () => {
  for (const grade of [undefined, "", "  "]) {
    assert.equal(cardBarTitle(inventada({ name: "Charizard ex (PSA 10)", number: "199", grade })), "Charizard ex (PSA 10) 199");
    assert.equal(cardBarTitle(inventada({ name: "Dracule Mihawk (2026 PSA Magazine Promo)", number: "OP14-020-MP", grade })), "Dracule Mihawk (2026 PSA Magazine Promo) OP14-020-MP");
  }
});
