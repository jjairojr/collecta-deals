import "./hooks.mjs";
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

// Lote 272 (CEO, "N chega até dia 24"): nenhum envio por transportadora chega até 24/12, nem em
// Goiânia. Até 24/12 toda transportadora leva o aviso e nenhuma previsão mostra dia até 24/12.
// De 25/12 em diante, volta a conta de antes, com a postagem em 2 dias úteis.
const { CHRISTMAS_NOTE, CHRISTMAS_PICKUP_NOTE, beforeChristmas, deliveryBy, deliveryLabel, mayMissChristmas } =
  await import("../lib/christmas.ts");
const { HANDLING_LABEL, SHIPPING } = await import("../lib/store.ts");

const le = (arquivo) => readFileSync(new URL(`../${arquivo}`, import.meta.url), "utf8");
const ATE_NATAL = ["2026-12-20", "2026-12-21", "2026-12-22", "2026-12-23", "2026-12-24"];

test("postagem em 2 dias úteis", () => {
  assert.deepEqual(SHIPPING.handlingDays, [0, 2]);
  assert.equal(HANDLING_LABEL, "2 dias úteis");
});

test("até 24/12: toda transportadora avisa e nenhuma previsão cai até 24/12", () => {
  for (const hoje of ATE_NATAL) {
    assert.equal(beforeChristmas(hoje), true, hoje);
    for (let dias = 0; dias <= 20; dias++) {
      assert.equal(mayMissChristmas(dias, [], hoje), true, `${hoje}, ${dias} dias`);
      const by = deliveryBy(dias, [], hoje);
      assert.ok(by === undefined || by > "2026-12-24", `${hoje}, ${dias} dias: ${by}`);
    }
  }
});

test("SEDEX de Goiânia (1 dia) e de SP (2 dias) hoje: sem data, com aviso", () => {
  // Domingo 20/12: posta na terça 22/12. Antes mostrava 23/12 (Goiânia) e 24/12 (SP) sem aviso.
  assert.equal(deliveryBy(1, [], "2026-12-20"), undefined);
  assert.equal(deliveryBy(2, [], "2026-12-20"), undefined);
  assert.equal(mayMissChristmas(1, [], "2026-12-20"), true);
  // Pagando em 22/12, a postagem é 24/12 e a entrega pula o Natal: a data mostrada é depois dele.
  assert.equal(deliveryLabel(deliveryBy(1, [], "2026-12-22")), "seg, 28/12");
  // O PAC para SP (5 dias) já passava do Natal: a data continua, agora com o aviso.
  assert.equal(deliveryLabel(deliveryBy(5, [], "2026-12-20")), "qua, 30/12");
});

test("pré-venda até 24/12: também avisa e não mostra data até 24/12", () => {
  assert.equal(deliveryBy(1, [{ shipsFrom: "2026-12-22" }], "2026-12-20"), undefined);
  assert.equal(mayMissChristmas(1, [{ shipsFrom: "2026-12-22" }], "2026-12-20"), true);
});

test("de 25/12 em diante: sem aviso e com data, como antes", () => {
  for (const hoje of ["2026-12-25", "2026-12-26", "2026-12-28", "2027-01-04"]) {
    assert.equal(beforeChristmas(hoje), false, hoje);
    assert.equal(mayMissChristmas(1, [], hoje), false, hoje);
    assert.ok(deliveryBy(1, [], hoje), hoje);
  }
});

test("o texto do aviso fala do Natal e leva à retirada", () => {
  assert.equal(CHRISTMAS_NOTE, "Não chega antes do Natal. Retire na loja em Goiânia até 24/12 às 20h.");
  // A retirada (#367) fica igual.
  assert.equal(CHRISTMAS_PICKUP_NOTE, "Retirada até 24/12 às 20h ou a partir de 26/12.");
});

test("checkout: o aviso da Revisão vale também para a cotação sem prazo, e só para transportadora", () => {
  const checkout = le("components/checkout/CheckoutView.tsx");
  // G912: a conta virou reviewMissesChristmas, a mesma de antes.
  assert.match(
    checkout,
    /const reviewMissesChristmas = mode === "ship" && !!chosen && chosen\.serviceID >= 0 && mayMissChristmas\(deliveryDays, lines\);/,
  );
  assert.match(checkout, /\{reviewMissesChristmas && \(\s*<p>\s*<strong className="block text-white">\{christmasNote\(\)\}<\/strong>/);
  // G913: cada transportadora leva o aviso, menos quando todas levam: aí vira 1 linha acima das opções.
  assert.match(checkout, /note=\{!christmasLine && mayMissChristmas\(s\.deliveryDays, lines\) \? christmasNote\(\) : undefined\}/);
  assert.match(checkout, /title="Retirar em Goiânia-GO"[\s\S]{0,200}note=\{christmasClosed \? christmasClosedNote\(\) : newYearClosed \? NEW_YEAR_CLOSED_NOTE : undefined\}/);
});

test("faixa do topo e imagem de compartilhamento: postagem de verdade, sem 24H", () => {
  const faixa = le("components/chrome/AnnouncementBar.tsx");
  assert.doesNotMatch(faixa, /24H/i);
  assert.match(faixa, /`POSTAGEM EM ATÉ \$\{HANDLING_LABEL\.toUpperCase\(\)\}`/);
  const og = le("app/opengraph-image.tsx");
  assert.doesNotMatch(og, /24H/i);
  assert.match(og, /POSTAGEM EM ATÉ \$\{HANDLING_LABEL\}/);
  // O "·" fica fora do pixelText, que o tira junto com os acentos.
  assert.match(og, /\{`A LOJA DE CARTAS MAIS RAPIDA DO BRASIL · \$\{pixelText\(`POSTAGEM EM ATÉ \$\{HANDLING_LABEL\}`\)\}`\}/);
});
