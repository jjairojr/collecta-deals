import "./hooks.mjs";
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

const { conditionLabel, conditionOptions } = await import("../lib/condition.ts");

const ler = (f) => readFileSync(new URL(`../${f}`, import.meta.url), "utf8");
const pagina = ler("components/product/SingleDetailView.tsx");
const barras = pagina.match(/<BuyBar[\s\S]*?<\/BuyBar>/g);

test("G456: a barra de baixo entra quando o botão da página sai da tela, com estoque ou esgotada", () => {
  assert.match(pagina, /const barOpen = useOutOfView\(soldOut \? askButton : addButton, `\$\{item\.slug\}:\$\{soldOut\}`\);/);
  assert.match(pagina, /\{barOpen &&/);
  assert.match(pagina, /<SoldOutBox[\s\S]*?buttonRef=\{askButton\}[\s\S]*?\/>/);
  assert.equal(barras.length, 2);
});

test("G456: com estoque, nome com o número uma vez só, preço no Pix e ADICIONAR", () => {
  const b = barras[1];
  assert.match(b, /title=\{`\$\{card\.name\} \$\{card\.number\}`\}/);
  assert.match(b, /price=\{brl\(item\.price\)\}/);
  assert.match(b, /priceNote=\{item\.cardPrice !== undefined \? "no Pix" : undefined\}/);
  assert.match(b, /onClick=\{addFromBar\}[\s\S]*?ADICIONAR/);
});

test("G456: esgotada, a barra diz Esgotado e leva ao WhatsApp, sem preço e sem ADICIONAR", () => {
  const b = barras[0];
  assert.match(b, /price="Esgotado"/);
  assert.match(b, /href=\{restockURL\(cardHeading\(item\), `\/carta\/\$\{item\.slug\}`\)\}/);
  assert.match(b, /PERGUNTAR/);
  assert.doesNotMatch(b, /brl\(|ADICIONAR/);
});

test("G456: a barra confere o estoque, vale um toque por vez e leva a marca barra_carta", () => {
  assert.match(pagina, /const BAR_LIST = "barra_carta";/);
  const f = pagina.match(/const addFromBar = async \(\) => \{[\s\S]*?\n  \};/)[0];
  assert.match(f, /if \(barBusy\.current\) \{\s+return;/);
  assert.match(f, /const mine = \+\+turn\.current;\s+const \{ ok, left \} = await checkStock\(\);\s+if \(ok && mine === turn\.current\) \{\s+addMain\(BAR_LIST, left\);/);
  assert.match(f, /barBusy\.current = false;\s+\};$/);
  // o aviso NO CARRINHO fica acima da barra, e não sobre o botão que está fora da tela
  assert.match(pagina, /if \(origin !== BAR_LIST\) \{\s+toastNear\(/);
});

test("G456: só no celular a foto fica com 260 px de altura e o botão numa linha a 360", () => {
  assert.match(pagina, /bg-brand p-6 max-lg:p-3"/);
  assert.match(pagina, /aspect-\[5\/7\] max-lg:mx-auto max-lg:max-w-\[185px\]/);
  assert.ok((185 * 7) / 5 <= 260);
  assert.match(pagina, /<span className="max-\[374px\]:text-\[10px\]">ADICIONAR AO CARRINHO<\/span>/);
});

test("G457: sem foto, o quadro diz FOTO EM BREVE, e não que a foto é real", () => {
  assert.doesNotMatch(pagina, /FOTO REAL/);
  assert.match(pagina, /\? `FOTO EM BREVE\\nSLAB \$\{graderOf\(item\.grade\)\}`\s+: "FOTO EM BREVE"/);
});

test("G458: a sigla vem com o que ela quer dizer; sigla desconhecida fica como veio", () => {
  assert.equal(conditionLabel("NM"), "NM · Quase nova");
  assert.equal(conditionLabel("SP"), "SP · Pouco uso");
  assert.equal(conditionLabel("MP"), "MP · Uso moderado");
  assert.equal(conditionLabel("HP"), "HP · Muito uso");
  assert.equal(conditionLabel("LP"), "LP");
  assert.equal(conditionLabel("PSA 10"), "PSA 10");
});

test("G458: o filtro vai do melhor estado para o pior, sem PSA no meio; só em Graduadas mostra as notas", () => {
  assert.deepEqual(conditionOptions(["MP", "PSA 10", "NM", "SP", "NM", "", "PSA 9"]), ["NM", "SP", "MP"]);
  assert.deepEqual(conditionOptions(["HP", "LP", "MP"]), ["MP", "HP", "LP"]);
  assert.deepEqual(conditionOptions(["PSA 9", "PSA 10", "PSA 10"]), ["PSA 10", "PSA 9"]);
  assert.deepEqual(conditionOptions([]), []);
});

test("G458: selo do estado na página e na lista, nunca em carta com nota", () => {
  assert.match(pagina, /\{!item\.grade && item\.condition && \(\s+<Badge className="border-2 border-white bg-outline uppercase text-white">\s+\{conditionLabel\(item\.condition\)\}/);
  assert.match(ler("components/SingleCard.tsx"), /\{!item\.grade && item\.condition !== "NM" && \(\s+<span className="absolute bottom-2 left-2 bg-white/);
});

test("G459: NO PIX ao lado do preço e a linha do cartão com a frase do selado", () => {
  const selado = ler("components/product/SealedDetailView.tsx");
  for (const f of [pagina, selado]) {
    assert.match(f, /<span className="font-pixel text-\[9px\] text-brand-soft">NO PIX<\/span>/);
    assert.match(f, /ou <strong className="text-white">\{brl\((item\.)?cardPrice\)\}<\/strong>\s+\{plan/);
    assert.match(f, /` em \$\{plan\.count\}x de \$\{brl\w*\(plan\.each\)\} sem juros`/);
  }
  assert.match(pagina, /` em até 6x\$\{SEM_JUROS\} no cartão`/);
  assert.doesNotMatch(pagina, /no Pix · ou/);
});

test("a foto menor abre inteira no toque, só no celular e só quando há foto", () => {
  assert.match(pagina, /\{item\.imageURL && item\.imageURL !== brokenPhoto && \(\s+<button[\s\S]*?setPhotoOpen\(true\)[\s\S]*?className="absolute inset-0 lg:hidden"/);
  assert.match(pagina, /\{photoOpen && item\.imageURL && \(\s+<ArtViewer src=\{fullPhoto\(item\.imageURL\)\}/);
});
