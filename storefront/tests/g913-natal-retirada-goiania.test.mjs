import "./hooks.mjs";
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

// G913 + G912 + G911 (exceção de Natal, CEO 21/12):
// - CEP de Goiânia ou região (74000-000 a 74999-999): a retirada vai para o 1º lugar, sem vir marcada.
// - CEP de fora (SP): a retirada fica no lugar de sempre.
// - 1 linha acima das opções no lugar do aviso repetido em cada transportadora.
// - Revisão: sem a Previsão perto do "não chega".
// - Carrinho: 1 linha curta, sem prazo.
// Tudo pela mesma conta do aviso de hoje (beforeChristmas / mayMissChristmas): some em 25/12.
const {
  CHRISTMAS_CART_LINE,
  CHRISTMAS_NOTE,
  CHRISTMAS_PICKUP_FIRST_LINE,
  CHRISTMAS_SHIPPING_LINE,
  beforeChristmas,
  deliveryBy,
  isGoianiaCEP,
  mayMissChristmas,
  pickupFirstForChristmas,
} = await import("../lib/christmas.ts");

const le = (arquivo) => readFileSync(new URL(`../${arquivo}`, import.meta.url), "utf8");
const view = le("components/checkout/CheckoutView.tsx");
const cart = le("components/cart/CartView.tsx");

const GOIANIA = ["74120-020", "74120020", "74000-000", "74899-999", "74993-501", "74999-999"];
const FORA = ["01310-100", "01310100", "75250-062", "75380-289", "73999-999", "75000-000", "20040-020"];
const ATE_NATAL = ["2026-12-20", "2026-12-21", "2026-12-23", "2026-12-24"];
const DEPOIS = ["2026-12-25", "2026-12-26", "2027-01-05"];

test("textos exatos: CEO para a linha do topo, Designer para a retirada e o carrinho", () => {
  assert.equal(
    CHRISTMAS_SHIPPING_LINE,
    "Nenhuma entrega chega antes do Natal. Retirada na loja em Goiânia até 24/12 às 20h ou a partir de 26/12.",
  );
  assert.equal(CHRISTMAS_PICKUP_FIRST_LINE, "A única opção a tempo do Natal.");
  assert.equal(
    CHRISTMAS_CART_LINE,
    "Pelo correio, não chega antes do Natal. Retirada em Goiânia até 24/12 às 20h ou a partir de 26/12.",
  );
  for (const t of [CHRISTMAS_SHIPPING_LINE, CHRISTMAS_PICKUP_FIRST_LINE, CHRISTMAS_CART_LINE]) {
    assert.doesNotMatch(t, /R\$|grát|gratis|frete|dias? úte|previs/i, t);
    // Só as datas do rodapé.
    for (const d of t.match(/\d{2}\/\d{2}/g) ?? []) {
      assert.ok(["24/12", "26/12"].includes(d), `${d} em "${t}"`);
    }
  }
});

test("Goiânia ou região = CEP 74000-000 a 74999-999 (Goiânia e Aparecida de Goiânia)", () => {
  for (const cep of GOIANIA) {
    assert.equal(isGoianiaCEP(cep), true, cep);
  }
  for (const cep of [...FORA, "", "7412002", "741200200", "74a20020"]) {
    assert.equal(isGoianiaCEP(cep), false, cep);
  }
});

test("CEP de Goiânia até 24/12: retirada em 1º", () => {
  for (const today of ATE_NATAL) {
    for (const cep of GOIANIA) {
      assert.equal(pickupFirstForChristmas(cep.replace(/\D/g, ""), today), true, `${cep} ${today}`);
    }
  }
});

test("CEP de SP (e de fora): a retirada não vai para o 1º lugar", () => {
  for (const today of [...ATE_NATAL, ...DEPOIS]) {
    for (const cep of FORA) {
      assert.equal(pickupFirstForChristmas(cep.replace(/\D/g, ""), today), false, `${cep} ${today}`);
    }
  }
});

test("aviso desligado (25/12 em diante): ordem de sempre, sem linha, Previsão de volta", () => {
  for (const today of DEPOIS) {
    assert.equal(beforeChristmas(today), false, today);
    assert.equal(pickupFirstForChristmas("74120020", today), false, today);
    // A linha do topo e o "não chega" da Revisão usam mayMissChristmas: os dois somem.
    assert.equal(mayMissChristmas(3, [], today), false, today);
  }
  // A Previsão da Revisão volta com data (o SEDEX de 3 dias comprado em 26/12).
  assert.ok(deliveryBy(3, [], "2026-12-26"));
  // Até 24/12 a linha e o aviso estão ligados.
  for (const today of ATE_NATAL) {
    assert.equal(mayMissChristmas(3, [], today), true, today);
  }
});

test("checkout: a retirada é o mesmo cartão, antes dos fretes só com pickupFirst", () => {
  assert.match(view, /const pickupFirst = pickupFirstForChristmas\(cepDigits\);/);
  const group = view.indexOf('role="radiogroup" aria-label="Como receber"');
  const first = view.indexOf("{pickupFirst && pickupCard}");
  const map = view.indexOf("carriers?.map((s) =>", group);
  const last = view.indexOf("{!pickupFirst && pickupCard}");
  const vault = view.indexOf("{vaultOption && vaultAsCard");
  assert.ok(group > 0 && group < first && first < map && map < last && last < vault, [group, first, map, last, vault].join());
  assert.equal(view.split("pickupCard}").length - 1, 2, "o cartão entra 1 vez em cada ponta, nunca nas duas");
  // O cartão não muda de condição, preço nem escolha; só ganha a 1ª linha quando sobe.
  assert.match(
    view,
    /const pickupCard = pickupOption && pickupAsCard && mode !== "vault" && \(\s*<ChoiceCard\s*title="Retirar em Goiânia-GO"\s*lines=\{\[\.\.\.\(pickupFirst \? \[CHRISTMAS_PICKUP_FIRST_LINE\] : \[\]\), "Você busca\. Dia combinado pelo WhatsApp\."\]\}\s*price="GRATIS"\s*note=\{christmasClosed \? CHRISTMAS_CLOSED_NOTE : undefined\}\s*selected=\{mode === "pickup"\}/,
  );
});

test("checkout: nada vem marcado; pickupFirst só mexe na ordem e na linha", () => {
  const uses = view.match(/[^\n]*pickupFirst\b[^\n]*/g);
  assert.equal(uses.length, 4, uses.join("\n"));
  for (const u of uses) {
    assert.doesNotMatch(u, /setMode|pickMode|setCarrierID|showLocal|setPayment|price|Cents|BRL/, u);
  }
  // A escolha continua sendo só do cliente (G649 / lote 258).
  assert.match(view, /setCarrierID\(\(prev\) => \(found\.some\(\(s\) => s\.serviceID === prev\) \? prev : null\)\);/);
  assert.match(view, /useState<Mode>\(initialJoin \? "join" : "ship"\)/);
  // Preço e frete grátis das transportadoras, iguais.
  assert.match(view, /price=\{free \? "GRATIS" : brl\(cents\(s\.priceBRL\)\)\}/);
  assert.match(view, /\.\.\.\(free \? \["frete grátis nesta compra"\] : \[\]\)/);
});

test("checkout: 1 linha acima das opções no lugar do aviso de cada transportadora", () => {
  assert.equal(view.split("{CHRISTMAS_SHIPPING_LINE}").length - 1, 1);
  assert.match(
    view,
    /const christmasLine = hasCEP && !localScreen && !!carriers\?\.some\(\(s\) => mayMissChristmas\(s\.deliveryDays, lines\)\);/,
  );
  const line = view.indexOf("{christmasLine && <p");
  assert.ok(line > 0 && line < view.indexOf('role="radiogroup" aria-label="Como receber"'));
  const map = view.slice(view.indexOf("carriers?.map((s) =>"), view.indexOf("{!pickupFirst && pickupCard}"));
  assert.doesNotMatch(map, /CHRISTMAS_NOTE|note=/, "nenhum cartão de transportadora leva o aviso");
});

test("Revisão: sem Previsão perto do \"não chega\" até 24/12", () => {
  assert.match(
    view,
    /const reviewMissesChristmas = mode === "ship" && !!chosen && chosen\.serviceID >= 0 && mayMissChristmas\(deliveryDays, lines\);/,
  );
  assert.match(view, /\{deliveryDays > 0 && !reviewMissesChristmas && \(\s*<p className="text-muted">[\s\S]{0,300}Previsão: /);
  assert.match(view, /\{reviewMissesChristmas && \(\s*<p>\s*<strong className="block text-white">\{CHRISTMAS_NOTE\}<\/strong>/);
  assert.equal(CHRISTMAS_NOTE, "Não chega antes do Natal. Retire na loja em Goiânia até 24/12 às 20h.");
});

test("carrinho: a linha de Natal só até 24/12, pela data do navegador", () => {
  assert.match(cart, /import \{ useBeforeChristmas \} from "@\/components\/chrome\/ChristmasClosedNote";/);
  assert.match(cart, /const beforeXmas = useBeforeChristmas\(\);/);
  assert.match(cart, /\{beforeXmas && <p className="mt-2 text-sm font-bold text-white">\{CHRISTMAS_CART_LINE\}<\/p>\}/);
  // Logo depois do parágrafo do frete, que não muda.
  const frete = cart.indexOf(". Em Goiânia, retire na loja sem frete.");
  const linha = cart.indexOf("{CHRISTMAS_CART_LINE}");
  assert.ok(frete > 0 && linha > frete && linha - frete < 400);
  assert.equal(beforeChristmas("2026-12-24"), true);
  assert.equal(beforeChristmas("2026-12-25"), false);
});
