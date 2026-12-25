import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { declaredBRL, declaredLabel, declaredValue, packageLabel, packageLines } from "../src/orderPackage.ts";

// Dados inventados.
test("6 boosters: envelope 16×4×24 cm e o peso, sem valor declarado", () => {
  const line = packageLabel({ envelope: true, width: 16, height: 4, length: 24, weightKG: 0.2, quantity: 1 });
  assert.equal(line, "envelope 16×4×24 cm, 0,20 kg");
  assert.doesNotMatch(line, /R\$|declar/);
});

test("caixa repetida diz quantas e o peso de cada", () => {
  assert.equal(
    packageLabel({ envelope: false, width: 12, height: 16, length: 9, weightKG: 0.9, quantity: 2 }),
    "2× caixa 12×16×9 cm, 0,90 kg cada",
  );
  assert.equal(packageLabel({ envelope: true, width: 11, height: 16, length: 2, weightKG: 0.175, quantity: 1 }), "envelope 11×16×2 cm, 0,175 kg");
});

test("sem pacotes, sem linha", () => {
  assert.deepEqual(packageLines(undefined), []);
  assert.deepEqual(packageLines([]), []);
});

// Lote 273: valor declarado = itens pagos, já sem o desconto e sem o frete, até R$ 111,80.
const ENVELOPE = [{ envelope: true, width: 16, height: 4, length: 24, weightKG: 0.2, quantity: 1 }];
const pedido = (totals, packages = ENVELOPE) => ({ totals: { shippingBRL: 0, totalBRL: 0, ...totals }, packages });

test("6 boosters pagos R$ 335,40: declara R$ 111,80", () => {
  const o = pedido({ itemsBRL: 335.4 });
  assert.equal(declaredBRL(o), 111.8);
  assert.equal(declaredLabel(o), "declarar R$ 111,80");
});

test("R$ 80,00 em itens: declara R$ 80,00, sem somar o frete", () => {
  const o = pedido({ itemsBRL: 80, shippingBRL: 23 });
  assert.equal(declaredBRL(o), 80);
  assert.equal(declaredLabel(o), "declarar R$ 80,00");
});

test("o desconto reduz o valor declarado", () => {
  assert.equal(declaredLabel(pedido({ itemsBRL: 80, discountBRL: 8 })), "declarar R$ 72,00");
  // Abaixo do teto só depois do desconto.
  assert.equal(declaredLabel(pedido({ itemsBRL: 120, discountBRL: 12 })), "declarar R$ 108,00");
  // Acima do teto mesmo com desconto.
  assert.equal(declaredLabel(pedido({ itemsBRL: 335.4, discountBRL: 33.54 })), "declarar R$ 111,80");
  // Centavos sem erro de conta e desconto maior que os itens.
  assert.equal(declaredLabel(pedido({ itemsBRL: 55.9, discountBRL: 5.59 })), "declarar R$ 50,31");
  assert.equal(declaredBRL(pedido({ itemsBRL: 10, discountBRL: 15 })), 0);
});

test("retirada, juntar e cofre: sem pacote, sem valor declarado", () => {
  assert.equal(declaredBRL({ totals: { itemsBRL: 80, shippingBRL: 0, totalBRL: 80 } }), undefined);
  assert.equal(declaredLabel(pedido({ itemsBRL: 80 }, [])), "");
});

// Lote 273, botão copiar: só o número, sem "R$" e sem "declarar", para colar no Melhor Envio.
test("copiar valor: só 111,80, 80,00 ou nada", () => {
  assert.equal(declaredValue(pedido({ itemsBRL: 335.4 })), "111,80");
  assert.equal(declaredValue(pedido({ itemsBRL: 80 })), "80,00");
  assert.equal(declaredValue(pedido({ itemsBRL: 80, discountBRL: 8 })), "72,00");
  assert.equal(declaredValue(pedido({ itemsBRL: 80 }, [])), "");
});

test("copiar valor: botão com o próprio useCopy, textos do Designer e CopyByHand de reserva", () => {
  const src = readFileSync(new URL("../src/components/PedidosPage.tsx", import.meta.url), "utf8");
  assert.match(src, /const declaredCopy = useCopy\(\);/);
  assert.match(src, /aria-label="Copiar valor declarado"/);
  assert.match(src, /onClick=\{\(\) => declaredCopy\.copy\(declaredValue\(order\)\)\}/);
  assert.match(src, /\{declaredCopy\.copied \? "Copiado" : "Copiar valor"\}/);
  assert.match(src, /<CopyByHand text=\{declaredCopy\.refused\}/);
  // O "Copiado" do endereço segue no seu próprio estado.
  assert.match(src, /\{copied \? "Copiado" : "Copiar endereço"\}/);
});

// G845: a tabela de pedidos rola de lado; o pedido aberto mede a caixa que se vê e fica nela, de 360 a 1440.
test("pedido aberto na tela: largura da caixa, preso à esquerda, uma coluna abaixo de 1280", () => {
  const src = readFileSync(new URL("../src/components/PedidosPage.tsx", import.meta.url), "utf8");
  assert.match(src, /className="sticker sticker-sm @container overflow-x-auto rounded-\[12px\] bg-panel \[overflow-anchor:none\]"/);
  assert.match(src, /<TableCell colSpan=\{8\} className="p-4">\s*\{\/\*[^]*?\*\/\}\s*<div className="sticky left-4 w-\[calc\(100cqw-2rem\)\]">/);
  assert.match(src, /<div className="grid grid-cols-1 gap-4 xl:grid-cols-3">/);
  assert.match(src, /<section className="space-y-2 xl:col-span-2">/);
  assert.doesNotMatch(src, /lg:grid-cols-3|lg:col-span-2/);
});

// G845, rodada da Designer: a 360 e 390 a tabela do item cabe. Abaixo de 640 o preço unitário vai para baixo do total.
test("item do pedido no celular: sem coluna de preço unitário, \"cada\" embaixo do total e rodapé de 3+1", () => {
  const src = readFileSync(new URL("../src/components/PedidosPage.tsx", import.meta.url), "utf8");
  const table = src.slice(src.indexOf("{order.lines.map((l) => {"), src.indexOf("</table>", src.indexOf("{order.lines.map((l) => {")));
  const cada = /\{unitBRL !== null && <div className="text-xs font-normal text-slate-400 sm:hidden">\{brl2\(unitBRL\)\} cada<\/div>\}/g;
  assert.equal(table.match(cada)?.length, 2, "o \"cada\" nas 2 linhas, a guardada e a devolvida");
  assert.equal(table.match(/max-sm:hidden">\s*\{unitBRL !== null && brl2\(unitBRL\)\}/g)?.length, 2, "preço unitário some abaixo de 640 nas 2 linhas");
  assert.match(table, /\{brl2\(kept\.totalBRL\)\}\s*\{unitBRL !== null && <div/);
  assert.match(table, /\{brl2\(totalBRL\)\}\s*\{unitBRL !== null && <div/);
  assert.equal(table.match(/className="w-16 px-3 py-[12] max-sm:w-14 max-sm:px-2"/g)?.length, 2, "foto");
  assert.equal(table.match(/w-12 whitespace-nowrap px-3 py-2 tabular-nums max-sm:px-1/g)?.length, 2, "quantidade");
  assert.equal(table.match(/<td className="px-3 py-2 max-sm:px-2">/g)?.length, 2, "nome");
  assert.equal(table.match(/text-right[^"]*max-sm:pl-1 max-sm:pr-2"/g)?.length, 2, "total da linha");
  assert.match(table, /<td className="max-sm:hidden" \/>\s*<td colSpan=\{3\} className="px-3 py-2 text-right text-\[11px\] text-slate-500">/);
  assert.match(table, /font-bold tabular-nums text-slate-100 max-sm:pr-2">\s*\{brl2\(order\.totals\.totalBRL\)\}/);
  assert.doesNotMatch(table, /colSpan=\{4\}/);
});
