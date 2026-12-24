import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { after, test } from "node:test";
import { createElement as h } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { createServer } from "vite";

// G1013: selo "sem código", chip "Sem código de barras · N", filtro e campo nos dois
// formulários. Só dado fictício.
const vite = await createServer({ server: { middlewareMode: true, hmr: false }, appType: "custom", logLevel: "error" });
after(() => vite.close());

const { codedProducts, keepItem, lacksGtin, missingGtin, productKey, showsEmptyOrder } = await vite.ssrLoadModule("/src/stockView.ts");
const { knownProducts } = await vite.ssrLoadModule("/src/sameProduct.ts");
const { GtinField } = await vite.ssrLoadModule("/src/components/PurchasesPage.tsx");

const lot = (over) => ({
  id: over.id,
  kind: "sealed",
  game: "pokemon",
  gameName: "Pokémon",
  name: "ETB Exemplo",
  number: "",
  set: "SEALED",
  buyBRL: 300,
  qty: 1,
  realized: false,
  createdAt: "2026-12-01T10:00:00Z",
  ...over,
});
const none = { q: "", game: "all", kinds: new Set(), status: "holding", transitOnly: false, noCostOnly: false, noGtinOnly: false };

test("a conta é por produto: 3 lotes do mesmo selado sem código contam 1", () => {
  const stock = [lot({ id: "a" }), lot({ id: "b" }), lot({ id: "c", name: "etb  exemplo" }), lot({ id: "d", name: "Booster Box Exemplo" })];
  const coded = codedProducts(stock);
  assert.equal(missingGtin(stock, coded, "holding"), 2);
  assert.ok(stock.every((t) => lacksGtin(t, coded)));
});

test("um lote do produto com código que confere tira o selo de todos e o chip volta a 0", () => {
  const stock = [lot({ id: "a" }), lot({ id: "b", gtin: "7896192380340", createdAt: "2026-12-10T10:00:00Z" })];
  const coded = codedProducts(stock);
  assert.equal(missingGtin(stock, coded, "holding"), 0);
  assert.ok(!lacksGtin(stock[0], coded) && !lacksGtin(stock[1], coded));
  // Vendido também vale: a reposição herda o código.
  const sold = [lot({ id: "a" }), lot({ id: "b", gtin: "7896192380340", realized: true })];
  assert.equal(missingGtin(sold, codedProducts(sold), "holding"), 0);
});

test("código que não confere conta como sem código", () => {
  for (const gtin of ["7896192380341", "7896192", "78961923803401", "78961923803A0"]) {
    const stock = [lot({ id: "a", gtin })];
    assert.equal(missingGtin(stock, codedProducts(stock), "holding"), 1, gtin);
  }
});

test("acessório e carta ficam fora do selo e da conta", () => {
  const stock = [
    lot({ id: "s", kind: "accessory", game: "acessorios", name: "Sleeve Exemplo", set: "ACESSORIO" }),
    lot({ id: "c", kind: undefined, name: "Carta Exemplo", number: "TS01-001", set: "TS01" }),
  ];
  const coded = codedProducts(stock);
  assert.equal(missingGtin(stock, coded, "all"), 0);
  assert.ok(!lacksGtin(stock[0], coded) && !lacksGtin(stock[1], coded));
});

test("o mesmo nome em outro jogo é outro produto, como no servidor", () => {
  const stock = [lot({ id: "a", gtin: "7896192380340" }), lot({ id: "b", game: "onepiece" })];
  assert.notEqual(productKey(stock[0]), productKey(stock[1]));
  assert.equal(missingGtin(stock, codedProducts(stock), "holding"), 1);
});

test("a conta respeita o filtro de status como o Sem custo", () => {
  const stock = [lot({ id: "a" }), lot({ id: "b", name: "Outro Selado", realized: true })];
  const coded = codedProducts(stock);
  assert.equal(missingGtin(stock, coded, "holding"), 1);
  assert.equal(missingGtin(stock, coded, "sold"), 1);
  assert.equal(missingGtin(stock, coded, "all"), 2);
});

test("o filtro mostra os lotes do produto sem código e esconde compra vazia", () => {
  const stock = [lot({ id: "a" }), lot({ id: "b" }), lot({ id: "c", name: "Com Código", gtin: "810199502014" })];
  const coded = codedProducts(stock);
  const f = { ...none, noGtinOnly: true, coded };
  assert.deepEqual(stock.filter((t) => keepItem(t, f)).map((t) => t.id), ["a", "b"]);
  assert.ok(keepItem(stock[2], { ...none, coded }), "desligado não esconde nada");
  assert.ok(!showsEmptyOrder(f) && showsEmptyOrder(none));
});

test("o produto conhecido traz o código que confere, mesmo que o mais novo esteja errado", () => {
  const stock = [
    lot({ id: "a", gtin: "7896192380340", createdAt: "2026-12-01T10:00:00Z" }),
    lot({ id: "b", gtin: "7896192380341", createdAt: "2026-12-10T10:00:00Z" }),
  ];
  const [known] = knownProducts(stock, { kind: "sealed", game: "pokemon", name: "ETB Exemplo", number: "", variant: "", condition: "" });
  assert.equal(known.gtin, "7896192380340");
});

const field = (value, props = {}) => renderToStaticMarkup(h(GtinField, { value, onChange() {}, accessory: false, ...props }));

// G1039: a linha que se vê não anuncia; as duas regiões do leitor de tela ficam
// depois do label, vazias no primeiro desenho.
const REGIONS = '<span aria-live="polite" aria-atomic="true" class="sr-only"></span><span role="alert" aria-atomic="true" class="sr-only"></span>';

test("o campo: borda e alerta só no erro, aria-invalid em todo erro, linha reservada", () => {
  const ok = field("7896192380340");
  assert.match(ok, /min-h-\[22px\] flex-col"><span class="mt-1 block text-\[11px\] normal-case tracking-normal text-emerald-300">✓ EAN-13 conferido</);
  assert.doesNotMatch(ok, /border-rose-500|aria-invalid/);
  const wrong = field("7896192380341");
  assert.match(wrong, /aria-invalid="true"/);
  assert.match(wrong, /border-rose-500/);
  assert.match(wrong, /<span class="mt-1 block text-\[11px\] normal-case tracking-normal text-rose-300">Este código não confere\. Algum número foi trocado: confira na caixa\.</);
  for (const typed of ["78961923803401", "78961923803A0"]) {
    const html = field(typed);
    assert.match(html, /border-rose-500/, typed);
    assert.match(html, /aria-invalid="true"/, typed);
  }
  const short = field("7896192");
  assert.match(short, /text-slate-400">7 números\. O código tem 8, 12 ou 13\.</);
  assert.doesNotMatch(short, /border-rose-500|aria-invalid/);
  assert.match(field(""), /text-amber-300">Sem código de barras/);
  assert.match(field("", { accessory: true }), /text-slate-400">Sem código de barras/);
  assert.match(field("2000000000008"), /text-amber-300">✓ EAN-13 conferido\. Começa com 2/);
  assert.match(field("7896192380341", { notSaved: true }), /confira na caixa\. Não foi gravado\.</);
  // Letra fica no campo: nada some calado.
  assert.match(field("78961923803A0"), /value="78961923803A0"/);
  assert.match(field(""), /max-sm:col-span-2/);
});

test("G1039: as regiões existem desde o início, vazias, fora do label, e só elas anunciam", () => {
  for (const value of ["", "7", "96385074", "810199502014", "7896192380340", "7896192380341", "78961923803A0", "78961923803401"]) {
    for (const props of [{}, { notSaved: true }, { accessory: true }]) {
      const html = field(value, props);
      assert.ok(html.endsWith("</label>" + REGIONS), `${value} ${JSON.stringify(props)}`);
      assert.equal(html.match(/aria-live=/g).length, 1, value);
      assert.equal(html.match(/role="alert"/g).length, 1, value);
    }
  }
});

const src = readFileSync(new URL("../src/components/PurchasesPage.tsx", import.meta.url), "utf8");

test("Novo item: o campo aparece em todo selado e acessório, não só no produto que já tinha código", () => {
  assert.match(src, /\{kind !== "single" && <GtinField value=\{gtin\} onChange=\{setGtin\} accessory=\{kind === "accessory"\} \/>\}/);
  assert.doesNotMatch(src, /same\?\.gtin &&/);
  assert.doesNotMatch(src, /same\?\.gtin \?/);
  assert.match(src, /\.\.\.\(kind !== "single" && gtinToSend\(gtin\) \? \{ gtin: gtinToSend\(gtin\) \} : \{\}\)/);
});

test("Editar: letra não some calada, e o que não confere vai para o servidor recusar", () => {
  assert.doesNotMatch(src, /gtin\.replace\(/);
  assert.match(src, /const nextGtin = gtinToSend\(gtin\);/);
  assert.equal(src.match(/<GtinField/g).length, 2);
  assert.match(src, /refused = patch\.gtin !== undefined && \(saved\.gtin \?\? ""\) !== patch\.gtin;/);
});

test("selo, chip e aviso do topo com o texto do Designer", () => {
  assert.match(src, /bg-slate-500\/10 px-1\.5 text-\[10px\] font-bold text-slate-300">\s*sem código\s*</);
  assert.match(src, /coded && !item\.realized && lacksGtin\(item, coded\)/);
  assert.match(src, /<Barcode className="h-3 w-3" \/> Sem código de barras · \{missingGtinCount\}/);
  assert.match(
    src,
    /\{missingGtinCount\} \{missingGtinCount === 1 \? "selado" : "selados"\} sem código de barras no estoque\. O Google\s+não compara o preço deles\. Filtre por “Sem código de barras” e preencha em Editar\./,
  );
});

test("G1026: o campo sabe quando está em foco e passa isso à linha e ao aria-live", () => {
  assert.match(src, /const \[typing, setTyping\] = useState\(false\);/);
  assert.match(src, /onFocus=\{\(\) => setTyping\(true\)\}\n\s+onBlur=\{\(\) => setTyping\(false\)\}/);
  assert.match(src, /const line = gtinLine\(reading, \{ accessory, notSaved, typing \}\);/);
  // G1039: o veredito vem da leitura e do foco, e a região só muda pelo gtinSpeak.
  assert.match(src, /const \{ polite, alert \} = gtinVerdict\(reading, line, typing\);/);
  assert.match(src, /useState\(\(\) => gtinVoiceStart\(\{ polite, alert \}\)\)/);
  assert.match(src, /setVoice\(\(v\) => gtinSpeak\(v, \{ polite, alert \}\)\);\n\s+\}, \[polite, alert\]\);/);
  assert.match(src, /className="sr-only">\n\s+\{voice\.said\.polite\}/);
  assert.match(src, /className="sr-only">\n\s+\{voice\.said\.alert\}/);
  assert.doesNotMatch(src, /gtinLive\(/);
  // A linha que se vê segue com o texto e a cor de antes.
  assert.match(field("96385074"), /text-emerald-300">✓ EAN-8 conferido</);
  assert.match(field("78961923"), /text-rose-300">Este código não confere/);
  assert.match(field("7"), /text-slate-400">1 número\. O código tem 8, 12 ou 13\.</);
});
