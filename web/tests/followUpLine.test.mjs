import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import { followUpLine } from "../src/followUpLine.ts";

// Lote 261 (G806): quem posta pelo celular vê "segurar envio" e a pré-venda.
const page = readFileSync(new URL("../src/components/PedidosPage.tsx", import.meta.url), "utf8");

test("G806: no pedido aberto, a etiqueta vira frase com o aviso de Conversas", () => {
  assert.equal(followUpLine("segurar envio até 18:30"), "Segurar envio até 18:30. Veja em Conversas antes de postar.");
  assert.equal(
    followUpLine("pós-venda: aguardando aprovação"),
    "Pós-venda: aguardando aprovação. Veja em Conversas antes de postar.",
  );
  assert.equal(followUpLine("pós-venda: IA escrevendo"), "Pós-venda: IA escrevendo. Veja em Conversas antes de postar.");
  assert.equal(followUpLine(undefined), "");
  assert.equal(followUpLine("  "), "");
});

test("G806: as etiquetas são as de hoje, sem palavra nova", () => {
  const conversas = readFileSync(new URL("../src/components/ConversasPage.tsx", import.meta.url), "utf8");
  for (const label of ["`segurar envio até ${spClock(c.windowEndsAt, now)}`", '"pós-venda: aguardando aprovação"', '"pós-venda: IA escrevendo"']) {
    assert.ok(conversas.includes(label), label);
  }
});

test("G806: no celular, o bloco do comprador traz o selo da pré-venda e a etiqueta", () => {
  const mobile = page.slice(page.indexOf('<div className="sm:hidden">'), page.indexOf("</TableCell>", page.indexOf('<div className="sm:hidden">')));
  assert.match(mobile, /\{statusLines\}\s*\{preorder && \(/);
  assert.match(mobile, /<Badge variant="amber">Pré-venda · \{shipsFromLabel\(preorder\)\}<\/Badge>/);
  assert.match(mobile, /\{followUp && <div className="mt-1 whitespace-nowrap text-\[10px\] font-semibold text-amber-300">\{followUp\}<\/div>\}/);
});

test("G806: a frase fica acima do campo Rastreio e não trava o envio", () => {
  const bar = page.indexOf('{hold && <p className="basis-full text-sm font-semibold text-amber-300">{hold}</p>}');
  assert.ok(bar > 0);
  assert.ok(bar < page.indexOf('<Field label="Rastreio">'));
  assert.match(page, /const hold = followUpLine\(followUp\);/);
  // O botão de postar continua sem depender da etiqueta.
  assert.doesNotMatch(page, /disabled=\{[^}]*hold/);
  // A etiqueta só vem para pedido pago.
  assert.match(page, /followUp=\{o\.status === "paid" \? followUps\[o\.id\] : undefined\}/);
});
