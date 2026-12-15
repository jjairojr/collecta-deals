import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { after, test } from "node:test";
import { createServer } from "vite";

const vite = await createServer({ server: { middlewareMode: true, hmr: false }, appType: "custom", logLevel: "error" });
after(() => vite.close());

const { plural } = await vite.ssrLoadModule("/src/orderReturn.ts");

// Lote 189 (G606): cada frase do painel com número, com 0, 1 e 2. O 0 fica no plural.
const words = [
  ["P1 cartão da compra", "item", "itens"],
  ["P2 Itens comprados", "unidade", "unidades"],
  ["P3 Já vendido", "item", "itens"],
  ["P4 vincular itens", "selecionado", "selecionados"],
  ["P5 Venda total", "item", "itens"],
  ["P6 Receita da Liga", "venda", "vendas"],
  ["P7 Última venda", "pedido", "pedidos"],
  ["P8 Variáveis", "lançamento", "lançamentos"],
  ["P9 Total all time", "despesa cadastrada", "despesas cadastradas"],
  ["P10 Enviados", "entregue", "entregues"],
  ["P11 Buyout", "vendedor", "vendedores"],
  ["P13 Importar JP", "restante", "restantes"],
  ["P14 Baixar CSV", "linha", "linhas"],
  ["P15 Exportar Liga", "unidade", "unidades"],
  ["P16 edições carregadas", "card", "cards"],
  ["P17 carta vendida", "vendida", "vendidas"],
  ["P18 Importar", "coleção", "coleções"],
  ["P19 menu (leitor de tela)", "novo", "novos"],
];

for (const [where, one, many] of words) {
  test(`plural ${where}: 0, 1 e 2`, () => {
    assert.equal(plural(0, one, many), `0 ${many}`);
    assert.equal(plural(1, one, many), `1 ${one}`);
    assert.equal(plural(2, one, many), `2 ${many}`);
  });
}

// As frases de hoje não voltam: cada uma passa pelo plural().
const src = (file) => readFileSync(new URL(`../src/components/${file}`, import.meta.url), "utf8");
const fixed = [
  ["PurchasesPage.tsx", "${order.items.length} itens", 'plural(order.items.length, "item", "itens")'],
  ["PurchasesPage.tsx", "${totals.units} unidades", 'plural(totals.units, "unidade", "unidades")'],
  ["PurchasesPage.tsx", "${totals.sold} itens desses pedidos", 'plural(totals.sold, "item", "itens")} desses pedidos'],
  ["PurchasesPage.tsx", "${picked.size} selecionados", 'plural(picked.size, "selecionado", "selecionados")'],
  // Sobra do QA (d1b1525c): barra "Juntar em um lote" do P4.
  ["PurchasesPage.tsx", "{items.length} selecionados", 'plural(items.length, "selecionado", "selecionados")'],
  ["FinanceiroPage.tsx", "${totals.items} itens", 'plural(totals.items, "item", "itens")'],
  ["LigaSalesPage.tsx", "${totals.items} vendas", 'plural(totals.items, "venda", "vendas")'],
  ["LigaSalesPage.tsx", "${totals.packages} pedidos", 'plural(totals.packages, "pedido", "pedidos")'],
  ["ExpensesPage.tsx", "${oneOffs.length} lançamentos", 'plural(oneOffs.length, "lançamento", "lançamentos")'],
  ["ExpensesPage.tsx", "${expenses.length} despesas", 'plural(expenses.length, "despesa cadastrada", "despesas cadastradas")'],
  ["PedidosPage.tsx", "${counts.byStatus.delivered} entregues", 'plural(counts.byStatus.delivered, "entregue", "entregues")'],
  ["BuyoutGrid.tsx", "{cand.sellers} vendedores", 'plural(cand.sellers, "vendedor", "vendedores")'],
  ["JpImportPage.tsx", "shown} restantes", 'plural(rows.length - shown, "restante", "restantes")'],
  ["LigaExportPage.tsx", "{prontos.length} linhas", 'plural(prontos.length, "linha", "linhas")'],
  ["LigaExportPage.tsx", "0)} unidades", '"unidade", "unidades")} ·'],
  ["LigaExportPage.tsx", "{a.cards} cards", 'plural(a.cards, "card", "cards")'],
  ["SoldCardTile.tsx", "${l.units} vendidas", 'plural(l.units, "vendida", "vendidas")'],
  ["ImportsPage.tsx", "{g.sets} coleções", 'plural(g.sets, "coleção", "coleções")'],
  ["ui/sidebar.tsx", "${count} novos", 'plural(count, "novo", "novos")'],
  // P12 e P20 mantêm o número como era (milhar com ponto na Arena, texto digitado nas Promoções).
  ["ArenaPage.tsx", "check-ins · {points(paid)} pagos", 'event.checkins.length === 1 ? "check-in" : "check-ins"'],
  ["ArenaPage.tsx", "{points(paid)} pagos com", 'paid === 1 ? "pago" : "pagos"'],
  ["PromosPage.tsx", '|| "48"} horas.', '=== 1 ? "hora" : "horas"'],
];

for (const [file, before, now] of fixed) {
  test(`${file} usa o plural: ${now}`, () => {
    const code = src(file);
    assert.ok(!code.includes(before), `ainda tem "${before}"`);
    assert.ok(code.includes(now), `falta "${now}"`);
  });
}
