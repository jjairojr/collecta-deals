import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import ts from "typescript";

// G1029 (rodada de compra no celular, 23/12; design.md "Rodada (23/12 noite)"):
// C1, a caixa azul do carrinho sem a frase do frete, que o resumo já diz;
// C2, o "Pagamento seguro" em letra normal, numa linha só a 320 e a 360.
const FILE = "components/cart/CartView.tsx";
const src = readFileSync(new URL(`../${FILE}`, import.meta.url), "utf8");
const sf = ts.createSourceFile(FILE, src, ts.ScriptTarget.ES2022, true, ts.ScriptKind.TSX);

function walk(node, fn) {
  fn(node);
  ts.forEachChild(node, (c) => walk(c, fn));
}

// O texto que o JSX mostra: as linhas do texto sem a margem, e o {" "} como espaço.
function textOf(node) {
  if (ts.isJsxText(node)) {
    return node.text
      .split("\n")
      .map((l, i, all) => (i === 0 ? l.trimEnd() : i === all.length - 1 ? l.trimStart() : l.trim()))
      .filter((l, i, all) => l !== "" || all.length === 1)
      .join(" ");
  }
  if (ts.isJsxExpression(node)) {
    return node.expression && ts.isStringLiteral(node.expression) ? node.expression.text : "";
  }
  if (ts.isJsxElement(node)) {
    return node.children.map(textOf).join("");
  }
  return "";
}

const tag = (el) => el.openingElement.tagName.getText(sf);
const classOf = (el) => {
  const a = el.openingElement.attributes.properties.find((p) => p.name?.getText(sf) === "className");
  return a && a.initializer && ts.isStringLiteral(a.initializer) ? a.initializer.text : undefined;
};

const paragraphs = [];
walk(sf, (n) => {
  if (ts.isJsxElement(n) && tag(n) === "p") {
    paragraphs.push(n);
  }
});
const pWith = (text) => {
  const found = paragraphs.filter((p) => textOf(p).includes(text));
  assert.equal(found.length, 1, `um parágrafo só com "${text}"`);
  return found[0];
};

// Fica dentro de um {cond && ...}, {cond ? ... : ...} ou de outro trecho que pode sumir?
function conditional(node) {
  for (let n = node.parent; n && !ts.isReturnStatement(n); n = n.parent) {
    if (ts.isJsxExpression(n) || ts.isConditionalExpression(n) || ts.isBinaryExpression(n)) {
      return true;
    }
  }
  return false;
}
const returnOf = (node) => {
  let n = node.parent;
  while (n && !ts.isReturnStatement(n)) {
    n = n.parent;
  }
  return n;
};

test("G1029 C1: a caixa azul diz só o pagamento e o envio, com o strong em \"Pix ou cartão\"", () => {
  const box = pWith("Pague com");
  assert.equal(textOf(box), "Pague com Pix ou cartão pelo Mercado Pago. Enviamos para todo o Brasil com rastreio.");
  const strong = box.children.filter((c) => ts.isJsxElement(c) && tag(c) === "strong");
  assert.equal(strong.length, 1);
  assert.equal(textOf(strong[0]), "Pix ou cartão");
  assert.equal(classOf(strong[0]), "font-bold text-brand-soft");
  // A caixa não muda: mesmo tamanho de letra, cor, mascote e fundo azul.
  assert.equal(classOf(box), "text-[15px] leading-snug text-white");
  assert.match(src, /bg-royal px-5 py-4"[\s\S]{0,300}src="\/mascot\.png"[\s\S]{0,300}Pague com\{" "\}/);
  assert.doesNotMatch(src, /O frete é calculado pelo seu CEP/);
});

test("G1029 C1: o resumo diz o frete pelo CEP em todo carrinho com item, sem condição", () => {
  const box = pWith("Pague com");
  const frete = pWith("você vê o preço e o prazo na primeira etapa, pelo CEP.");
  assert.match(textOf(frete), /^Frete: você vê o preço e o prazo na primeira etapa, pelo CEP\./);
  // Os dois estão no mesmo return (o carrinho com item), e a frase do resumo não depende de nada.
  assert.ok(returnOf(box) && returnOf(box) === returnOf(frete), "mesmo return");
  assert.equal(conditional(frete), false, "a frase do frete não tem condição");
  assert.equal(conditional(box), false, "a caixa azul não tem condição");
  // O carrinho vazio volta antes e não mostra nenhum dos dois.
  const empty = src.indexOf("if (lines.length === 0) {");
  assert.ok(empty > 0 && empty < box.getStart(sf) && empty < frete.getStart(sf));
});

test("G1029 C2: \"Pagamento seguro pelo Mercado Pago\" em text-xs text-muted, sem a letra de 8 px", () => {
  const p = pWith("Pagamento seguro");
  assert.equal(textOf(p), "Pagamento seguro pelo Mercado Pago");
  assert.equal(classOf(p), "mt-3 text-center text-xs text-muted");
  assert.doesNotMatch(src, /PAGAMENTO SEGURO VIA MERCADO PAGO/);
  // Uma linha a 320: o resumo deixa 230 px (320 − 2×20 da página − 2×5 da borda − 2×20 por dentro),
  // e a frase mede cerca de 213 px em DM Sans 12 px. Frase mais longa ou letra maior pode quebrar.
  assert.ok(textOf(p).length <= 34, "a frase cabe numa linha a 320");
  assert.doesNotMatch(classOf(p), /font-pixel|text-\[|text-sm|text-base|tracking-/);
  assert.equal(conditional(p), false);
  // Continua logo abaixo do WhatsApp, no resumo.
  const whats = src.indexOf("ou feche o pedido pelo WhatsApp");
  assert.ok(whats > 0 && whats < p.getStart(sf));
  assert.ok(p.getStart(sf) - whats < 400, "logo abaixo do WhatsApp");
});
