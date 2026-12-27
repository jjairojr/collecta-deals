import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";

// G1342: na Liga Vendas, a 320–390, o lápis fica na última coluna e a tabela está
// rolada para a direita. O editor abria na borda esquerda da tabela, com Salvar, ✕ e
// Cancelar venda fora da tela. A medida no navegador (320, 360 e 390; 100%, letra e
// zoom de 200%; Chrome e WebKit; aba Vendas e Por pedido) fica no relatório do PR,
// porque o npm test do painel não abre navegador. Aqui fica o contrato do código.
const page = readFileSync(new URL("../src/components/LigaSalesPage.tsx", import.meta.url), "utf8");
const start = page.indexOf("function SaleEditor(");
const editor = page.slice(start, page.indexOf("function FieldLabel(", start));

test("o editor de venda existe e serve a linha de venda e a do item do pacote", () => {
  assert.ok(start > 0 && editor.length > 0);
  const uses = page.match(/<SaleEditor s=\{s\}/g) ?? [];
  assert.equal(uses.length, 2);
});

test("ao abrir: tabela volta ao começo, editor e botões entram na tela, foco em Venda total", () => {
  assert.match(editor, /closest<HTMLElement>\("\.overflow-x-auto"\)/);
  assert.match(editor, /scroller\.scrollLeft = 0;/);
  assert.match(editor, /el\.scrollIntoView\(\{ block: "nearest" \}\);/);
  assert.match(editor, /actions\.current\?\.scrollIntoView\(\{ block: "nearest" \}\);/);
  assert.match(editor, /<label ref=\{priceField\} className="[^"]*">\s*<FieldLabel>Venda total/);
  assert.match(editor, /priceField\.current\?\.querySelector\("input"\)\?\.focus\(\{ preventScroll: true \}\);/);
  // A volta ao começo vem depois de ajustar a largura e antes de rolar a página.
  const fit = editor.indexOf("    fit();");
  const left = editor.indexOf("scroller.scrollLeft = 0;");
  const into = editor.indexOf("el.scrollIntoView(");
  assert.ok(fit > 0 && fit < left && left < into);
});

test("o editor fica preso com o recuo da célula e do tamanho da parte visível da tabela", () => {
  assert.match(editor, /<div ref=\{box\} className="sticky left-4 max-w-\[min\(100%,calc\(100vw-3rem\)\)\]">/);
  // O sticky usa o recuo das células, e a largura desconta esse recuo dos 2 lados:
  // mesmo x ao abrir e depois de rolar, sem encostar na borda da tabela.
  assert.match(editor, /inset \+= parseFloat\(getComputedStyle\(cell\)\.paddingLeft\) \|\| 0;/);
  assert.match(editor, /el\.style\.left = `\$\{inset\}px`;/);
  assert.match(editor, /el\.style\.maxWidth = `min\(100%, \$\{Math\.max\(scroller\.clientWidth - 2 \* inset, 0\)\}px\)`;/);
  assert.match(editor, /new ResizeObserver\(fit\)/);
  assert.match(editor, /return \(\) => watch\.disconnect\(\);/);
});

test("botões numa linha própria: Salvar · ✕ Fechar edição · Cancelar venda, 44 px no celular", () => {
  const at = editor.indexOf("<div ref={actions}");
  assert.ok(at > 0);
  const row = editor.slice(at, editor.indexOf("\n        </div>\n", at));
  assert.match(row, /^<div ref=\{actions\} className="no-label flex w-full flex-wrap items-center gap-2 sm:w-auto sm:gap-1">/);
  const salvar = row.search(/<Check className="h-4 w-4" \/>\s*Salvar\s*<\/Button>/);
  const fechar = row.indexOf('aria-label="Fechar edição"');
  const cancelar = row.search(/<Undo2 className="h-4 w-4" \/>\s*Cancelar venda\s*<\/Button>/);
  assert.ok(salvar > 0 && fechar > salvar && cancelar > fechar, "ordem Salvar · ✕ · Cancelar venda");
  const buttons = row.split("<Button").slice(1);
  assert.equal(buttons.length, 3);
  assert.match(buttons[0], /className="h-11 sm:h-8" onClick=\{save\}/);
  assert.match(buttons[1], /className="h-11 w-11 px-0 sm:h-8 sm:w-8"/);
  assert.match(buttons[1], /onClick=\{onCancel\}/);
  assert.match(buttons[1], /title="Fechar edição"/);
  assert.match(
    buttons[2],
    /className="ml-auto h-auto min-h-11 max-w-full whitespace-normal px-2 text-left text-rose-300 sm:h-8 sm:min-h-0 sm:px-3\.5"/,
  );
  assert.match(buttons[2], /onClick=\{\(\) => setCancelling\(true\)\}/);
});
