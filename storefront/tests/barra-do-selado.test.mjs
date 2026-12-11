import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import "./hooks.mjs";

const ler = (arquivo) => readFileSync(new URL(`../${arquivo}`, import.meta.url), "utf8");
const pagina = ler("components/product/SealedDetailView.tsx");
const barra = ler("components/product/BuyBar.tsx");
const barras = pagina.match(/<BuyBar[\s\S]*?<\/BuyBar>/g);

test("a barra é só do selado, só no celular, e fora da tela não está na página", () => {
  assert.match(pagina, /const barOpen = useOutOfView\(pageButton, [^)]+\) && sealed;/);
  assert.match(pagina, /\{barOpen &&\s+\(item\.soldOut \? \(\s*<BuyBar/);
  assert.match(barra, /className="barra-fixa fixed [^"]*\blg:hidden"/);
  for (const f of ["SingleDetailView.tsx", "SoldOutBox.tsx"]) {
    assert.doesNotMatch(ler(`components/product/${f}`), /BuyBar/, f);
  }
});

test("aparece com menos de 80% do botão da página à vista, com estoque ou esgotado", () => {
  const medida = ler("lib/use-out-of-view.ts");
  assert.match(medida, /const SEEN = 0\.8;/);
  assert.match(medida, /intersectionRatio < SEEN/);
  assert.match(medida, /threshold: SEEN/);
  assert.match(pagina, /<button\s+ref=\{pageButton\}\s+type="button"\s+onClick=\{[^}]*addToCart/);
  assert.match(pagina, /<SoldOutBox[\s\S]*?buttonRef=\{pageButton\}[\s\S]*?\/>/);
  assert.match(ler("components/product/SoldOutBox.tsx"), /<a\s+ref=\{buttonRef\}/);
});

test("compra o mesmo que a página: kit, quantidade, preço e pré-venda", () => {
  assert.equal(barras.length, 2);
  const compra = barras[1];
  assert.match(compra, /kit \? `Kit \$\{kit\.units\} unidades` : item\.name/);
  assert.match(compra, /price=\{brl\(price\)\}/);
  assert.match(compra, /cardPrice !== undefined \? "no Pix" : undefined/);
  assert.match(compra, /onClick=\{[^}]*addToCart/);
  assert.match(compra, /\{preorder \? "GARANTIR" : "ADICIONAR"\}/);
});

test("esgotado: sem preço, com o mesmo pedido de aviso da página", async () => {
  const esgotado = barras[0];
  assert.match(esgotado, /price="Esgotado"/);
  assert.doesNotMatch(esgotado, /addToCart|brl\(/);
  assert.match(esgotado, /href=\{restockURL\(item\.name, path\)\}/);
  assert.match(ler("components/product/SoldOutBox.tsx"), /href=\{restockURL\(name, path\)\}/);
  const { restockURL } = await import("../lib/whatsapp.ts");
  const texto = new URL(restockURL("Booster Exemplo", "/selado/booster-exemplo")).searchParams.get("text");
  assert.match(texto, /^Olá! Quero ser avisado quando Booster Exemplo voltar ao estoque: https?:\/\/\S+\/selado\/booster-exemplo$/);
});

test("o espaço no fim da página e o aviso NO CARRINHO usam o caminho da barra do carrinho", () => {
  assert.equal(ler("app/globals.css").match(/--barra-fixa:/g).length, 1);
  assert.match(ler("components/cart/CartView.tsx"), /className="barra-fixa /);
  assert.doesNotMatch(ler("components/cart/CartToast.tsx"), /selado|BuyBar/);
});

test("Hiroshima e Tohoku: a barra diz que não traz booster; nenhum outro produto muda", async () => {
  const { barTitleOf } = await import("../lib/sealed-guide.ts");
  const box = (name, language, game = "pokemon") => ({ name, language, game });
  for (const unidade of ["Hiroshima", "Tohoku"]) {
    assert.equal(barTitleOf(box(`Box Coleção - Pokémon Center ${unidade}`, "Japonês")), "Não traz pacotes de booster");
  }
  for (const outro of [
    box("Box Coleção - Pokémon Center Fukuoka", "Japonês"),
    box("Mini Lata - Celebração de 30 Anos", "Português"),
    box("Baralho Batalha de Celebração de 30 Anos - Espeon ex", "Português"),
    box("Booster coleção de 30 Anos Japonês", "Japonês"),
    box("Deck Inicial - ST-33 - Kuzan", "Inglês", "onepiece"),
  ]) {
    assert.equal(barTitleOf(outro), undefined, outro.name);
  }
  assert.match(ler("app/selado/[slug]/page.tsx"), /barTitle=\{barTitleOf\(item\)\}/);
  assert.match(barras[1], /title=\{barTitle \?\? /);
  assert.doesNotMatch(barras[0], /barTitle/);
});

test("medição: o mesmo add_to_cart, e só o da barra leva a marca", () => {
  assert.match(pagina, /const BAR_LIST = "barra_selado";/);
  assert.match(barras[1], /onClick=\{\(\) => addToCart\(BAR_LIST\)\}/);
  assert.match(pagina, /ref=\{pageButton\}\s+type="button"\s+onClick=\{\(\) => addToCart\(\)\}/);
  // o kit e a unidade passam a marca adiante
  assert.match(pagina, /price: kit\.price \/ 100,\s+\},\s+origin,\s+\);/);
  assert.match(pagina, /trackAddToCart\(sealedItem\(item, added\), origin\);/);
});
