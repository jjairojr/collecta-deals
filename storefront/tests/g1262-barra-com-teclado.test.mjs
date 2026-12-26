import "./hooks.mjs";
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

// G1262 (Designer, 23ª volta): com o teclado aberto, a barra do total do checkout tomava 172 dos
// 318 px que sobram a 320. Com o teclado, ela fica em 1 linha (TOTAL R$ X e CONTINUAR), sem o
// aviso que repete o erro do campo, sem o voltar e sem o "no Pix". Teclado fechado: como era.
const { oneFloor } = await import("../lib/keyboard-lift.ts");
const view = readFileSync(new URL("../components/checkout/CheckoutView.tsx", import.meta.url), "utf8");
const bar = view.slice(view.indexOf("ref={payBar}"), view.indexOf("function PickupPlace"));

test("com o teclado, a barra usa as classes de 1 andar, as de 360 para cima, em qualquer largura", () => {
  // As classes de baixo de 360 que punham a barra em 2 andares saem; as de sempre ficam.
  assert.equal(oneFloor("max-[359px]:flex-wrap"), "");
  assert.equal(
    oneFloor("min-h-12 max-[359px]:order-first max-[359px]:basis-full max-[359px]:min-h-11"),
    "min-h-12",
  );
  assert.equal(
    oneFloor("col-start-2 justify-self-start max-[359px]:col-start-3 max-[359px]:justify-self-end"),
    "col-start-2 justify-self-start",
  );
  assert.equal(
    oneFloor("col-span-3 col-start-1 row-start-2 max-[359px]:col-span-1 max-[359px]:col-start-2 max-[359px]:row-start-1"),
    "col-span-3 col-start-1 row-start-2",
  );
  assert.equal(oneFloor("max-[359px]:flex-1"), "");
  for (const cls of ["max-[359px]:flex-wrap", "max-[359px]:flex-1", "min-h-12 max-[359px]:basis-full"]) {
    assert.doesNotMatch(oneFloor(cls), /max-\[359px\]/);
  }
});

test("teclado aberto é a barra subida em cima dele; no CEP a barra fica embaixo e nada muda", () => {
  assert.match(view, /const \[kbOpen, setKbOpen\] = useState\(false\);/);
  assert.match(view, /const up = cepFocused\(\) \? 0 : keyboardLift\(window\.innerHeight, vv\);\s*setKbOpen\(up > 0\);/);
  // Sem teclado, a barra é a de antes: 1 andar a 360, 2 abaixo de 360, 2 com ABRIR NAVEGADOR.
  assert.match(
    view,
    /const floors = \(two: string, narrow: string\) => \(barTwoFloors \? two : kbOpen \? oneFloor\(narrow\) : narrow\);/,
  );
});

test("com o teclado saem o aviso que repete o erro do campo, o voltar e a nota; o resto fica", () => {
  // O aviso de um campo (showProblem) é guardado; só ele some com o teclado. Outro aviso
  // (estoque, preço que mudou, sem conexão) continua na barra.
  assert.match(view, /setNotice\(p\.notice\);\s*setFieldNotice\(p\.notice\);/);
  assert.match(bar, /\{notice && !\(kbOpen && notice === fieldNotice\) && \(\s*<p role="alert"/);
  assert.match(bar, /\{step > 1 && !kbOpen && \(\s*<button[\s\S]{0,400}aria-label="Voltar para a etapa anterior"/);
  assert.match(bar, /\{!kbOpen && \(\s*<span\s+className=\{`col-span-3 col-start-1 min-w-0 text-\[11px\] text-muted/);
  // O total, o rótulo e o botão de seguir não têm condição de teclado.
  for (const keep of ["{brl(shownTotalCents)}", '{shownChosen ? "TOTAL" : "SEM O FRETE"}', "{unitsLabel(units)}", '"CONTINUAR"}']) {
    assert.ok(bar.includes(keep), keep);
  }
  assert.equal((bar.match(/kbOpen/g) ?? []).length, 5, "só o fundo, o aviso, o voltar, a nota e a marca data-teclado");
});

test("com o teclado, a barra perde a folga de baixo do iPhone: até 72 px", () => {
  // 4 (borda) + 8 + 48 (CONTINUAR) + 8 = 68 px. A área do iPhone embaixo fica atrás do teclado.
  assert.match(
    bar,
    /\$\{kbOpen \? "pb-2 pt-2" : "pb-\[max\(12px,env\(safe-area-inset-bottom\)\)\] pt-3"\}/,
  );
  assert.match(bar, /border-t-4 border-brand/);
  assert.match(bar, /min-h-\[48px\] shrink-0 rounded-\[10px\] bg-brand px-4 font-pixel text-\[10px\]/);
  assert.match(bar, /data-teclado=\{kbOpen \? "" : undefined\}/);
});

test("preço, frete e total não mudam: G1262 não toca na conta", () => {
  const conta = view.slice(view.indexOf("const shippingWaits ="), view.indexOf("const shippingWaits =") + 400);
  assert.doesNotMatch(conta, /kbOpen/);
  assert.match(view, /const shownTotalCents = shownTotal\(itemsCents, shippingCents, discountCents, shippingWaits\);/);
});
