import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import "./hooks.mjs";
import { a100 } from "./letra-grande.mjs";

const ler = (arquivo) => readFileSync(new URL(`../${arquivo}`, import.meta.url), "utf8");
const pagina = ler("components/product/SealedDetailView.tsx");
// G1289: a 100%, sem as classes de letra grande.
const barra = a100(ler("components/product/BuyBar.tsx"));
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
  // G1129: com kits, a barra observa o COMPRAR AGORA da página; sem kits, o ADICIONAR.
  assert.match(pagina, /<button\s+ref=\{barBuyNow \? undefined : pageButton\}\s+type="button"\s+onClick=\{[^}]*addToCart/);
  assert.match(pagina, /<button\s+ref=\{barBuyNow \? pageButton : undefined\}\s+type="button"\s+onClick=\{\(\) => buyNow\(\)\}/);
  assert.match(pagina, /<SoldOutBox[\s\S]*?buttonRef=\{pageButton\}[\s\S]*?\/>/);
  assert.match(ler("components/product/SoldOutBox.tsx"), /<a\s+ref=\{buttonRef\}/);
});

test("compra o mesmo que a página: kit, quantidade, preço e pré-venda", () => {
  assert.equal(barras.length, 2);
  const compra = barras[1];
  assert.match(compra, /kit \? `Kit \$\{kit\.units\} unidades` : preorder \? undefined : barName/);
  // G1345: barName é o nome curto das ETB e do booster 30 JP; nos outros, item.name.
  assert.match(pagina, /const barName = \(sealed && sealedCartName\(item\.slug, item\.name\)\) \|\| item\.name;/);
  assert.match(compra, /price=\{brl\(price\)\}/);
  assert.match(compra, /cardPrice !== undefined \? "no Pix" : undefined/);
  assert.match(compra, /onClick=\{[^}]*addToCart/);
  assert.match(compra, /\{preorder \? "GARANTIR" : "ADICIONAR"\}/);
});

test("pré-venda: a barra diz quando sai, nos três casos", async () => {
  const { preorderBar } = await import("../lib/preorder.ts");
  const hoje = "2026-12-11";
  const gem = { slug: "pokemon-gem-pack-vol-07", shipsFrom: "2026-12-15" };
  assert.equal(preorderBar({ slug: "outro", shipsFrom: "2026-12-28" }, hoje), "Pré-venda: envio a partir de 28/12");
  assert.equal(preorderBar(gem, hoje), "Pré-venda: envio até 15/12");
  assert.equal(preorderBar(gem, "2026-12-15"), "Pré-venda: envio até 15/12");
  // data que passou, do produto comum e do que tem prazo, ou que falta
  for (const [item, dia] of [
    [{ slug: "outro", shipsFrom: "2026-12-10" }, hoje],
    [gem, "2026-12-16"],
    [{ slug: "outro" }, hoje],
  ]) {
    assert.equal(preorderBar(item, dia), "Pré-venda: data a confirmar");
  }
});

test("pré-venda: a data entra no lugar do nome, embaixo do kit, e nunca é cortada", () => {
  // G950: até 24/12 o ramo sem pré-venda leva "Correio: após o Natal" (tests/g950-*).
  assert.match(barras[1], /shipping=\{preorder \? preorderBar\(item\) : christmasMail && !kit && !barTitle \? "Correio: após o Natal" : undefined\}/);
  assert.doesNotMatch(barras[0], /shipping/);
  assert.match(barra, /truncate[^"]*">\{title\}<\/div>\}\s+\{shipping && <div className="(?![^"]*(truncate|nowrap))[^"]*">\{shipping\}<\/div>\}/);
});

test("esgotado: sem preço, com a mesma pergunta da página", async () => {
  const esgotado = barras[0];
  assert.match(esgotado, /price="Esgotado"/);
  assert.doesNotMatch(esgotado, /addToCart|brl\(/);
  assert.match(esgotado, /href=\{restockURL\(item\.name, path\)\}/);
  assert.match(ler("components/product/SoldOutBox.tsx"), /href=\{restockURL\(name, path\)\}/);
  const { restockURL } = await import("../lib/whatsapp.ts");
  const texto = new URL(restockURL("Booster Exemplo", "/selado/booster-exemplo")).searchParams.get("text");
  assert.match(texto, /^Olá! Vocês vão ter de novo Booster Exemplo\? https?:\/\/\S+\/selado\/booster-exemplo$/);
});

test("o espaço no fim da página e o aviso NO CARRINHO usam o caminho da barra do carrinho", () => {
  assert.equal(ler("app/globals.css").match(/--barra-fixa:/g).length, 1);
  assert.match(ler("components/cart/CartView.tsx"), /className="barra-fixa /);
  assert.doesNotMatch(ler("components/cart/CartToast.tsx"), /selado|BuyBar/);
});

test("a barra repete a 1ª frase do aviso da página; produto sem aviso fica com o nome", async () => {
  const { barTitleOf, noticeOf } = await import("../lib/sealed-guide.ts");
  const box = (name, language, game = "pokemon") => ({ name, language, game });
  for (const unidade of ["Hiroshima", "Tohoku"]) {
    assert.equal(barTitleOf(box(`Box Coleção - Pokémon Center ${unidade}`, "Japonês")), "Não traz pacotes de booster");
  }
  const lata = box("Mini Lata - Celebração de 30 Anos", "Português");
  assert.equal(barTitleOf(lata), "O preço é de 1 lata");
  assert.ok(noticeOf(lata).startsWith(`${barTitleOf(lata)}. `));
  for (const outro of [
    box("Box Coleção - Pokémon Center Fukuoka", "Japonês"),
    box("Baralho Batalha de Celebração de 30 Anos - Espeon ex", "Português"),
    box("Booster coleção de 30 Anos Japonês", "Japonês"),
    box("Deck Inicial - ST-33 - Kuzan", "Inglês", "onepiece"),
  ]) {
    assert.equal(noticeOf(outro), undefined, outro.name);
    assert.equal(barTitleOf(outro), undefined, outro.name);
  }
  assert.match(ler("app/selado/[slug]/page.tsx"), /barTitle=\{barTitleOf\(item\)\}/);
  assert.match(barras[1], /: \(barTitle \?\? /);
  assert.doesNotMatch(barras[0], /barTitle/);
});

test("medição: o mesmo add_to_cart, e só o da barra leva a marca", () => {
  assert.match(pagina, /const BAR_LIST = "barra_selado";/);
  assert.match(barras[1], /onClick=\{\(\) => addToCart\(BAR_LIST\)\}/);
  assert.match(pagina, /ref=\{barBuyNow \? undefined : pageButton\}\s+type="button"\s+onClick=\{\(\) => addToCart\(\)\}/);
  // o kit e a unidade passam a marca adiante
  assert.match(pagina, /price: kit\.price \/ 100,\s+\},\s+origin,\s+\);/);
  assert.match(pagina, /trackAddToCart\(sealedItem\(item, added\), origin\);/);
});
