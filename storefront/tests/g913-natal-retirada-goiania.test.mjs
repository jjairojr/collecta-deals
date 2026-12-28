import "./hooks.mjs";
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

// G913 + G912 + G911 (exceção de Natal, CEO 21/12):
// - CEP de Goiânia ou região (74000-000 a 74999-999): a retirada vai para o 1º lugar, sem vir marcada.
// - CEP de fora (SP): a retirada fica no lugar de sempre.
// - 1 linha acima das opções no lugar do aviso repetido em cada transportadora, só quando
//   TODAS as opções cotadas levam o aviso (Lead 21/12). Se alguma chega a tempo, aviso em cada cartão.
// - "A única opção a tempo do Natal." só junto com essa linha e com CEP de Goiânia/região.
// - Revisão: sem a Previsão perto do "não chega".
// - Carrinho: a frase do CEO (a mesma da linha do topo), sem prazo.
// Tudo pela mesma conta do aviso de hoje (beforeChristmas / mayMissChristmas): some em 25/12.
const {
  CHRISTMAS_NOTE,
  CHRISTMAS_PICKUP_FIRST_LINE,
  CHRISTMAS_SHIPPING_LINE,
  allMissChristmas,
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

test("textos exatos: CEO para a linha do topo e o carrinho, Designer para a retirada", () => {
  assert.equal(
    CHRISTMAS_SHIPPING_LINE,
    "Nenhuma entrega chega antes do Natal. Retirada na loja em Goiânia até 24/12 às 20h ou a partir de 26/12.",
  );
  assert.equal(CHRISTMAS_PICKUP_FIRST_LINE, "A única opção a tempo do Natal.");
  for (const t of [CHRISTMAS_SHIPPING_LINE, CHRISTMAS_PICKUP_FIRST_LINE]) {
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
  // G1476: a retirada também sobe com o Ano-Novo (newYearFirst, só na variante a).
  assert.match(view, /const pickupFirst = pickupFirstForChristmas\(cepDigits\) \|\| newYearFirst;/);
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
    /const pickupCard = pickupOption && pickupAsCard && mode !== "vault" && \(\s*<ChoiceCard\s*title="Retirar em Goiânia-GO"\s*lines=\{\[\.\.\.\(pickupFirst && christmasLine \? \[CHRISTMAS_PICKUP_FIRST_LINE\] : \[\]\), \.\.\.\(newYearFirst \? \[NEW_YEAR_PICKUP_FIRST_LINE\] : \[\]\), "Você busca\. Dia combinado pelo WhatsApp\.", <StoreHoursInline key="horario" capital \/>\]\}\s*price="GRATIS"\s*note=\{christmasClosed \? christmasClosedNote\(\) : \(newYearClosed \?\? undefined\)\}\s*selected=\{mode === "pickup"\}/,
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
  // Começa em "ship" (ou "join" antes da G906, que tirou o join da URL): nunca em "pickup".
  assert.match(view, /useState<Mode>\((?:initialJoin \? "join" : )?"ship"\)/);
  // Preço e frete grátis das transportadoras, iguais.
  assert.match(view, /price=\{free \? "GRATIS" : brl\(cents\(s\.priceBRL\)\)\}/);
  assert.match(view, /\.\.\.\(free \? \["frete grátis nesta compra"\] : \[\]\)/);
});

test("linha única só quando TODAS as opções levam o aviso; lista vazia não conta", () => {
  assert.equal(allMissChristmas([]), false, "sem cotação ainda");
  assert.equal(allMissChristmas([true]), true);
  assert.equal(allMissChristmas([true, true, true]), true);
  // Uma opção que chega a tempo: nada de linha única.
  assert.equal(allMissChristmas([true, false]), false);
  assert.equal(allMissChristmas([false, true, true]), false);
  assert.equal(allMissChristmas([false]), false);
});

// O que a tela mostra, pelas mesmas contas do CheckoutView (as fórmulas ficam presas no teste abaixo).
function tela(cep, misses, today) {
  const christmasLine = allMissChristmas(misses);
  const pickupFirst = pickupFirstForChristmas(cep.replace(/\D/g, ""), today);
  return {
    linha: christmasLine,
    retiradaEm1o: pickupFirst,
    linhaDaRetirada: pickupFirst && christmasLine,
    avisoNoCartao: misses.map((m) => !christmasLine && m),
  };
}

test("cenários: Goiânia e SP hoje, uma opção a tempo, aviso desligado", () => {
  const hoje = "2026-12-21";
  // Goiânia hoje (SEDEX 28/12, Jadlog): todas levam o aviso pela conta de hoje.
  const sedex = mayMissChristmas(1, [], hoje);
  const jadlog = mayMissChristmas(5, [], hoje);
  assert.deepEqual(tela("74120-020", [sedex, jadlog], hoje), {
    linha: true,
    retiradaEm1o: true,
    linhaDaRetirada: true,
    avisoNoCartao: [false, false],
  });
  // SP hoje: linha única, retirada no lugar de sempre, sem a 1ª linha dela.
  assert.deepEqual(tela("01310-100", [sedex, jadlog], hoje), {
    linha: true,
    retiradaEm1o: false,
    linhaDaRetirada: false,
    avisoNoCartao: [false, false],
  });
  // Goiânia com uma opção que chega a tempo: fica como hoje, aviso em cada cartão que não chega.
  assert.deepEqual(tela("74120-020", [true, false], hoje), {
    linha: false,
    retiradaEm1o: true,
    linhaDaRetirada: false,
    avisoNoCartao: [true, false],
  });
  // 26/12: nada de Natal.
  const depois = "2026-12-26";
  assert.deepEqual(tela("74120-020", [mayMissChristmas(1, [], depois), mayMissChristmas(5, [], depois)], depois), {
    linha: false,
    retiradaEm1o: false,
    linhaDaRetirada: false,
    avisoNoCartao: [false, false],
  });
});

test("checkout: a linha acima das opções e o aviso de cada cartão pela mesma conta", () => {
  assert.equal(view.split("{christmasShippingLine()}").length - 1, 1);
  assert.match(
    view,
    /const christmasLine =\s*hasCEP && !localScreen && allMissChristmas\(\(carriers \?\? \[\]\)\.map\(\(s\) => mayMissChristmas\(s\.deliveryDays, lines\)\)\);/,
  );
  const line = view.indexOf("{christmasLine && <p");
  assert.ok(line > 0 && line < view.indexOf('role="radiogroup" aria-label="Como receber"'));
  // christmasLine vem antes do cartão da retirada, que usa a conta.
  assert.ok(view.indexOf("const christmasLine =") < view.indexOf("const pickupCard ="));
  const map = view.slice(view.indexOf("carriers?.map((s) =>"), view.indexOf("{!pickupFirst && pickupCard}"));
  assert.equal(map.split("note=").length - 1, 1, "1 aviso por cartão de transportadora");
  assert.match(map, /note=\{!christmasLine && mayMissChristmas\(s\.deliveryDays, lines\) \? christmasNote\(\) : undefined\}/);
});

test("Revisão: sem Previsão perto do \"não chega\" até 24/12", () => {
  assert.match(
    view,
    /const reviewMissesChristmas = mode === "ship" && !!chosen && chosen\.serviceID >= 0 && mayMissChristmas\(deliveryDays, lines\);/,
  );
  assert.match(view, /\{deliveryDays > 0 && !reviewMissesChristmas && \(\s*<p className="text-muted">[\s\S]{0,300}Previsão: /);
  assert.match(view, /\{reviewMissesChristmas && \(\s*<p>\s*<strong className="block text-white">\{christmasNote\(\)\}<\/strong>/);
  assert.equal(CHRISTMAS_NOTE, "Não chega antes do Natal. Retire na loja em Goiânia até 24/12 às 20h.");
});

test("carrinho: a linha de Natal só até 24/12, pela data do navegador", () => {
  assert.match(cart, /import \{ useBeforeChristmas \} from "@\/components\/chrome\/ChristmasClosedNote";/);
  assert.match(cart, /const beforeXmas = useBeforeChristmas\(\);/);
  assert.match(cart, /import \{ christmasShippingLine \} from "@\/lib\/christmas";/);
  assert.match(cart, /\{beforeXmas && <p className="mt-2 text-sm font-bold text-white">\{christmasShippingLine\(\)\}<\/p>\}/);
  assert.doesNotMatch(cart, /Pelo correio, não chega/, "a Jadlog não é correio");
  // Logo depois do parágrafo do frete, que não muda.
  const frete = cart.indexOf(". Em Goiânia, retire na loja sem frete: <StoreHoursInline />.");
  const linha = cart.indexOf("{christmasShippingLine()}");
  assert.ok(frete > 0 && linha > frete && linha - frete < 400);
  assert.equal(beforeChristmas("2026-12-24"), true);
  assert.equal(beforeChristmas("2026-12-25"), false);
});
