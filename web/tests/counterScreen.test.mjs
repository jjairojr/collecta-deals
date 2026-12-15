import assert from "node:assert/strict";
import { after, test } from "node:test";
import { createElement as h } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { createServer } from "vite";

const vite = await createServer({ server: { middlewareMode: true, hmr: false }, appType: "custom", logLevel: "error" });
after(() => vite.close());

const { firstTab, isNarrow, NARROW, exitButton, buyerField, WRITE_OFF_NOTE, stays, saleNote, soldLine } = await vite.ssrLoadModule("/src/counterScreen.ts");
const { Menu } = await vite.ssrLoadModule("/src/components/ui/menu.tsx");

test("no celular Estoque e Compras abre em Itens; no computador, em Compras (lote 152)", () => {
  assert.equal(firstTab(true), "items");
  assert.equal(firstTab(false), "orders");
  // A mesma quebra do sm do Tailwind: 639 é celular, 640 já não.
  assert.equal(NARROW, "(max-width: 639px)");
  // Sem janela (servidor, teste), segue como computador.
  assert.equal(isNarrow(), false);
});

test("o botão da baixa diz o motivo e não parece venda (lote 152)", () => {
  assert.equal(exitButton({ kind: "sale" }, " 1"), "Vender 1");
  assert.equal(exitButton({ kind: "writeOff", reason: "perda" }, " de 1"), "Dar baixa (Perda) de 1");
  assert.equal(exitButton({ kind: "writeOff", reason: "uso" }, " nas 2"), "Dar baixa (Uso próprio) nas 2");
  assert.equal(exitButton({ kind: "writeOff", reason: "brinde" }, ""), "Dar baixa (Brinde)");
  assert.equal(WRITE_OFF_NOTE, "Sai do estoque sem venda. Não entra como receita.");
});

test("perda e uso próprio não pedem comprador; brinde pergunta para quem (lote 152)", () => {
  assert.deepEqual(buyerField({ kind: "sale" }), { label: "Comprador", placeholder: "nome do comprador" });
  assert.equal(buyerField({ kind: "writeOff", reason: "perda" }), null);
  assert.equal(buyerField({ kind: "writeOff", reason: "uso" }), null);
  assert.deepEqual(buyerField({ kind: "writeOff", reason: "brinde" }), { label: "Para quem", placeholder: "nome de quem ganhou" });
});

test("no celular o menu da linha vira o botão \"Mais\" de contorno; no computador segue o ⋯ (lote 152)", () => {
  const items = [{ label: "Editar", icon: null, onSelect: () => {} }];
  const phone = renderToStaticMarkup(h(Menu, { label: "Mais ações de X", items, variant: "outline", className: "h-11", text: "Mais" }));
  assert.match(phone, /pill/);
  assert.match(phone, /h-11/);
  assert.match(phone, />Mais<\/button>/);
  const desk = renderToStaticMarkup(h(Menu, { label: "Mais ações de X", items }));
  assert.doesNotMatch(desk, /Mais</);
  assert.match(desk, /px-2\.5/);
});

test("a linha do total diz o que falta e usa fica/ficam (lote 152)", () => {
  assert.equal(stays(1), "1 fica em estoque");
  assert.equal(stays(2), "2 ficam em estoque");
  assert.equal(saleNote(null, 1), "Falta o preço · 1 fica em estoque.");
  assert.equal(saleNote(null, 3), "Falta o preço · 3 ficam em estoque.");
  assert.equal(saleNote(null, null), "Falta o preço.");
  assert.equal(saleNote("R$ 10,00", null), "R$ 10,00 no total.");
  assert.equal(saleNote("R$ 10,00", 2), "R$ 10,00 no total · 2 ficam em estoque.");
  assert.ok(!saleNote(null, 1).includes("—"));
});

test("no celular o lote que saiu diz venda com valor ou o motivo da baixa, e o dia (lote 152)", () => {
  assert.equal(soldLine(undefined, "R$ 5,00", "12/12"), "vendido R$ 5,00 · 12/12");
  assert.equal(soldLine("perda", "R$ 0,00", "12/12"), "Perda · 12/12");
  assert.equal(soldLine("brinde", "R$ 0,00", "12/12"), "Brinde · 12/12");
  assert.equal(soldLine("uso", "R$ 0,00", ""), "Uso próprio");
  assert.equal(soldLine(undefined, "R$ 5,00", ""), "vendido R$ 5,00");
});
