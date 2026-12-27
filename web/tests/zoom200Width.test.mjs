import assert from "node:assert/strict";
import { readFileSync, readdirSync } from "node:fs";
import { test } from "node:test";

// G1409 (+ G1346): com zoom de 200% num celular de 320/360/390, a página tem 160/180/195 px
// de CSS e não pode rolar de lado (scrollWidth − clientWidth = 0) no Financeiro, Liga Vendas,
// Ofertas, Pedidos, Compras e Anúncios. A medida no navegador (Chrome e WebKit) fica no
// relatório do PR, porque o npm test do painel não abre navegador. Aqui fica o contrato do
// código: o que muda só abaixo de 260 px (`max-[259px]:`) e a conta de largura do topo.
const dir = new URL("../src/components/", import.meta.url);
const read = (name) => readFileSync(new URL(name, dir), "utf8");
const topBar = read("TopBar.tsx");
const snapshot = read("SnapshotIndicator.tsx");
const sidebar = read("ui/sidebar.tsx");
const header = read("PageHeader.tsx");
const financeiro = read("FinanceiroPage.tsx");
const liga = read("LigaSalesPage.tsx");
const stock = read("StockPage.tsx");
const deals = read("DealsPage.tsx");
const purchases = read("PurchasesPage.tsx");

const classOf = (src, marker) => {
  const at = src.indexOf(marker);
  assert.ok(at >= 0, `não achei ${marker}`);
  return src.slice(at).match(/className=(?:"([^"]*)"|\{`([^`]*)`|\{cn\("([^"]*)")/).slice(1).find((c) => c !== undefined);
};
const has = (cls, ...want) => {
  const list = cls.split(/\s+/);
  for (const w of want) assert.ok(list.includes(w), `falta ${w} em "${cls}"`);
};
const lacks = (cls, ...bad) => {
  const list = cls.split(/\s+/);
  for (const b of bad) assert.ok(!list.includes(b), `não devia ter ${b} em "${cls}"`);
};
// Tailwind: 1 unidade = 4 px.
const px = (cls, prefix) => {
  const m = cls.split(/\s+/).find((c) => c.startsWith(prefix));
  assert.ok(m, `falta ${prefix}* em "${cls}"`);
  return Number(m.slice(prefix.length)) * 4;
};

test("topo abaixo de 260 px: cabe em 160 px (320 com zoom 200%)", () => {
  const head = classOf(topBar, "<header");
  const row = classOf(topBar, '<div className="flex h-[60px]');
  const brand = classOf(topBar, "<SidebarMobileTrigger");
  const brandBox = topBar.slice(topBar.indexOf("<SidebarMobileTrigger"));
  const brandCls = brandBox.match(/<div className="([^"]*lg:hidden[^"]*)"/)[1];
  const right = topBar.match(/<div className="(ml-auto [^"]*)"/)[1];
  const refresh = topBar.match(/<Button variant="accent" size="sm" className="([^"]*)" aria-label="Atualizar ofertas"/);
  const reading = snapshot.match(/className="(flex whitespace-nowrap[^"]*)"/)[1];
  const menu = sidebar.match(/aria-label="Abrir o menu"\s*className=\{cn\(\s*"([^"]*)"/)[1];
  assert.ok(brand !== undefined);

  has(brandCls, "max-[259px]:hidden");
  has(head, "max-[259px]:px-2");
  has(row, "max-[259px]:gap-1");
  has(right, "max-[259px]:gap-1", "shrink-0");
  assert.ok(refresh, "o Atualizar mantém aria-label=\"Atualizar ofertas\"");
  has(refresh[1], "max-[259px]:w-11", "max-[259px]:px-0", "max-sm:h-11");
  has(reading, "max-[259px]:w-11", "max-[259px]:px-0", "max-[259px]:justify-center");
  has(menu, "max-lg:w-11");

  // 8 + menu 44 + 4 + leitura 44 + 4 + Atualizar 44 + 8 = 156 ≤ 160.
  const pad = px(head, "max-[259px]:px-");
  const gap = px(row, "max-[259px]:gap-");
  const inner = px(right, "max-[259px]:gap-");
  const menuW = px(menu, "max-lg:w-");
  const readW = px(reading, "max-[259px]:w-");
  const refW = px(refresh[1], "max-[259px]:w-");
  const total = 2 * pad + menuW + gap + readW + inner + refW;
  assert.equal(total, 156);
  assert.ok(total <= 160);
});

test("leitura abaixo de 260 px: só o ícone, com o mesmo nome acessível", () => {
  assert.match(snapshot, /aria-label=\{`Leitura\$\{\/\^\\d\/\.test\(stamp\) \? " de " : ": "\}\$\{stamp\}\$\{capturedAt \? `, \$\{timeAgo\(capturedAt\)\}` : ""\}`\}/);
  assert.match(snapshot, /cn\("text-sm font-semibold tabular-nums text-slate-200 max-\[259px\]:hidden", capturedAt && "hidden sm:inline"\)/);
  assert.match(snapshot, /\{capturedAt && <span className="[^"]*max-\[259px\]:hidden[^"]*">\{timeAgo\(capturedAt\)\}<\/span>\}/);
  assert.match(snapshot, /h-3 w-3 text-slate-500 transition-transform max-\[259px\]:hidden/);
  assert.match(sidebar, /aria-label="Abrir o menu"/);
});

test("título abaixo de 260 px: sem ícone, text-xl, e o bloco pode encolher", () => {
  has(classOf(header, '<div className="flex min-w-0 items-center gap-3"'), "min-w-0");
  has(header.match(/<div className="(sticker sticker-sm flex h-11 w-11[^"]*)"/)[1], "max-[259px]:hidden");
  assert.match(header, /<div className="min-w-0">/);
  const h1 = header.match(/<h1 className="([^"]*)"/)[1];
  has(h1, "text-3xl", "max-[259px]:text-xl", "max-[259px]:[overflow-wrap:anywhere]");
});

test("Financeiro: as datas quebram linha em toda largura e cada campo encolhe", () => {
  const at = financeiro.indexOf("text-xs text-slate-400");
  const row = financeiro.slice(financeiro.lastIndexOf("<div", at), at + 30).match(/className="([^"]*)"/)[1];
  has(row, "flex", "flex-wrap", "min-w-0");
  const inputs = financeiro.match(/className="w-\[9\.5rem\][^"]*"/g) ?? [];
  assert.equal(inputs.length, 2);
  // 9.5rem = 152 px, mais que os 128 px úteis a 320 com zoom 200%.
  for (const i of inputs) assert.equal(i, 'className="w-[9.5rem] min-w-0 max-w-full"');
});

test("Liga Vendas: busca w-64 que encolhe, dentro de um grupo que encolhe", () => {
  assert.match(liga, /<div className="ml-auto flex min-w-0 max-w-full flex-wrap items-center gap-2">/);
  const search = liga.match(/className="(w-64[^"]*)"/)[1];
  assert.equal(search, "w-64 max-w-full");
});

test("Anúncios: fieldset Sugerir, grupo, busca, botão fora do site e botões sem ícone", () => {
  const fieldset = stock.match(/<fieldset disabled=\{stale !== null\} className="([^"]*)"/)[1];
  has(fieldset, "min-w-0", "max-w-full", "flex-wrap");
  const group = stock.slice(0, stock.indexOf("<fieldset disabled={stale")).match(/<div className="([^"]*)">\s*$/)[1];
  has(group, "ml-auto", "flex-wrap", "max-[259px]:min-w-0", "max-[259px]:max-w-full");
  lacks(group, "min-w-0", "max-w-full");
  assert.match(stock, /<div className="relative w-full min-w-\[min\(200px,100%\)\] max-w-xs sm:w-auto sm:flex-1">/);
  assert.match(stock, /whitespace-nowrap rounded-\[8px\][^`]*max-\[259px\]:whitespace-normal/);
  for (const label of ["Faltam na Liga", "Compartilhar", "Lista em inglês"]) {
    const end = stock.indexOf(`/> ${label}\n`);
    assert.ok(end > 0, label);
    const button = stock.slice(stock.lastIndexOf("<Button", end), end);
    assert.match(button, /className="max-\[259px\]:\[&_svg\]:hidden"/, label);
    // O ícone some, o texto fica: o nome acessível continua o mesmo.
    assert.doesNotMatch(button, /aria-label/, label);
  }
});

test("Ofertas: as abas só quebram linha abaixo de 260 px", () => {
  const tabs = deals.match(/<TabsList className="([^"]*)">/)[1];
  // O `!` vence o border-radius 999px do .pill (theme.css, fora das camadas do Tailwind),
  // como o rounded-[20px]! do filtro do Pedidos.
  assert.equal(tabs, "max-[259px]:flex-wrap max-[259px]:rounded-[14px]!");
});

test("Compras: Novo item avulso abaixo de 260 px com px-2.5, sem ícone e com o mesmo texto", () => {
  const at = purchases.indexOf('{addingLoose ? "Fechar" : "Novo item avulso"}');
  const button = purchases.slice(purchases.lastIndexOf("<Button", at), at);
  assert.match(button, /className="max-sm:h-11 max-\[259px\]:px-2\.5 max-\[259px\]:\[&_svg\]:hidden"/);
});

test("as 18 grades de cartões ficam em 1 coluna abaixo de 260 px", () => {
  const files = readdirSync(dir).filter((f) => f.endsWith(".tsx"));
  const found = [];
  for (const f of files) {
    const src = read(f);
    assert.doesNotMatch(src, /grid grid-cols-2 gap-3 lg:grid-cols-4"/, f);
    for (const m of src.matchAll(/grid grid-cols-2 gap-3 max-\[259px\]:grid-cols-1 lg:grid-cols-4"/g)) found.push(f);
  }
  assert.equal(found.length, 18);
  assert.deepEqual([...new Set(found)].sort(), [
    "ArenaPage.tsx", "AvaliacoesPage.tsx", "ExpensesPage.tsx", "FinanceiroPage.tsx", "ImportsPage.tsx",
    "InventoryPanel.tsx", "JpImportPage.tsx", "KpiStrip.tsx", "LigaSalesPage.tsx", "PedidosPage.tsx",
    "PromosPage.tsx", "PurchasesPage.tsx",
  ]);
});
