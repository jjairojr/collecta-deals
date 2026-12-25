import "./hooks.mjs";
import test from "node:test";
import assert from "node:assert/strict";

const { storeToday, promisedDate, shipsBy, shipsByPromise, preorderAnswer, preorderCard, preorderBadge, preorderLine, orderLine, preorderNote, orderPreorder, checkoutNote, cartNote, payNote, orderNote, stockCount, PREORDER_TBD } = await import("../lib/preorder.ts");
const { productFaq } = await import("../lib/sealed-faq.ts");
const { sealedProductJsonLd } = await import("../lib/seo.ts");

const ONTEM = "2020-01-01";
const FUTURO = "2999-12-31";

test("a data vale até o próprio dia, no horário da loja", () => {
  assert.equal(promisedDate("2026-11-30", "2026-11-29"), "2026-11-30");
  assert.equal(promisedDate("2026-11-30", "2026-11-30"), "2026-11-30");
  assert.equal(promisedDate("2026-11-30", "2026-12-01"), undefined);
  assert.equal(promisedDate(undefined, "2026-12-01"), undefined);
  // 01/12 às 01:30 UTC ainda é 30/11 em Goiânia.
  assert.equal(storeToday(new Date("2026-12-01T01:30:00Z")), "2026-11-30");
  assert.equal(storeToday(new Date("2026-12-01T03:30:00Z")), "2026-12-01");
});

test("linha do carrinho, do checkout e do pedido", () => {
  assert.equal(preorderLine({ shipsFrom: "2026-12-10" }, "2026-12-01"), "Pré-venda · envio a partir de 10/12");
  assert.equal(preorderLine({ shipsFrom: "2026-11-30" }, "2026-12-01"), "Pré-venda, data de envio a confirmar");
});

test("pedido inteiro: sem pré-venda, com data, e sem data se um item não tem", () => {
  const hoje = "2026-12-01";
  assert.equal(orderPreorder([{}, {}], hoje), null);
  assert.deepEqual(orderPreorder([{ shipsFrom: "2026-12-10" }, {}, { shipsFrom: "2026-12-05" }], hoje), { kind: "from", date: "2026-12-10" });
  assert.deepEqual(orderPreorder([{ shipsFrom: "2026-12-10" }, { shipsFrom: "2026-11-30" }], hoje), { kind: "tbd" });
  // Pedido já enviado: guarda a data da venda.
  assert.deepEqual(orderPreorder([{ shipsFrom: "2026-11-06" }], ""), { kind: "from", date: "2026-11-06" });
});

test("pré-venda não conta como em estoque", () => {
  const pronto = { shipsFrom: undefined };
  const pre = { shipsFrom: FUTURO };
  assert.equal(stockCount([pronto, pronto], "produto", "produtos"), "2 produtos em estoque");
  assert.equal(stockCount([pronto, pronto, pre], "produto", "produtos", " de X"), "2 produtos de X em estoque e 1 em pré-venda");
  assert.equal(stockCount([pronto, pre, pre], "produto", "produtos"), "1 produto em estoque e 2 em pré-venda");
  assert.equal(stockCount([pre, pre], "produto", "produtos"), "2 produtos em pré-venda");
});

const selado = (shipsFrom) => ({
  kind: "sealed", slug: "pokemon-x", sku: "x", game: "pokemon", gameLabel: "Pokémon", name: "(CHN) Caixa X", headline: "Caixa X",
  set: "", meta: "Pokémon", price: 35000, qty: 3, badge: "PRE-VENDA", shipsFrom,
});

test("pergunta da página do produto", () => {
  const resposta = (d) => productFaq(selado(d), undefined).find((f) => /pré-venda/.test(f.q)).a;
  assert.match(resposta(FUTURO), /começam em 31\/12/);
  assert.match(resposta(ONTEM), new RegExp(PREORDER_TBD));
  assert.doesNotMatch(resposta(ONTEM), /01\/01/);
});

test("llms: data futura aparece, vencida não", () => {
  assert.equal(preorderNote({ shipsFrom: "2026-12-10" }, "2026-12-01"), "pré-venda, envio a partir de 10/12");
  assert.equal(preorderNote({ shipsFrom: "2026-11-30" }, "2026-12-01"), "pré-venda, data de envio a confirmar");
});

test("dados estruturados: PreOrder só com data que vale; vencida, em estoque (G1134)", () => {
  const json = (d) => JSON.stringify(sealedProductJsonLd(selado(d)));
  assert.match(json(FUTURO), /schema.org\/PreOrder/);
  assert.match(json(FUTURO), /"availabilityStarts":"2999-12-31"/);
  assert.match(json(ONTEM), /schema.org\/InStock/);
  assert.doesNotMatch(json(ONTEM), /PreOrder|availabilityStarts/);
});

const VOL7 = { slug: "pokemon-gem-pack-vol-07", sku: "sealed|pokemon|(chn) caixa de booster - gem pack vol.7|||", name: "(CHN) Caixa de Booster - GEM Pack Vol.7", shipsFrom: "2026-12-15" };
const VOL2 = { slug: "pokemon-gem-pack-vol-2-booster-box-cn-cn-nm", sku: "sealed|pokemon|(chn) caixa de booster - gem pack vol.2||cn|nm", name: "(CHN) Caixa de Booster - Gem Pack Vol.2", shipsFrom: "2026-12-15" };
const JUNTO = "O pedido todo, com os itens em estoque, sai junto, até 15/12/2026.";
const ANTES = "2026-12-02";
const DEPOIS = "2026-12-16";
const ATE = "Pré-venda · envio até 15/12";
const FRASE = "Pré-venda: envio até 15/12/2026. Se não enviarmos até essa data, devolvemos o valor pago.";

test("prazo do Vol.7: só ele, só com 15/12 no painel, até o próprio dia", () => {
  assert.equal(shipsBy(VOL7, ANTES), "2026-12-15");
  assert.equal(shipsBy(VOL7, "2026-12-15"), "2026-12-15");
  assert.equal(shipsBy(VOL7, DEPOIS), undefined);
  assert.equal(shipsBy({ ...VOL7, shipsFrom: "2026-11-30" }, ANTES), undefined);
  assert.equal(shipsBy({ ...VOL7, shipsFrom: "2026-12-20" }, ANTES), undefined);
  assert.equal(shipsBy(VOL2, ANTES), undefined);
  assert.equal(shipsBy({ shipsFrom: "2026-12-15" }, ANTES), undefined);
  // Cada tela sabe uma coisa: lista (slug), carrinho e kit (sku), pedido (nome).
  assert.ok(shipsBy({ slug: VOL7.slug, shipsFrom: VOL7.shipsFrom }, ANTES));
  assert.ok(shipsBy({ sku: `${VOL7.sku}#x2`, shipsFrom: VOL7.shipsFrom }, ANTES));
  assert.ok(shipsBy({ name: `${VOL7.name} · Kit 2 un`, shipsFrom: VOL7.shipsFrom }, ANTES));
});

test("prazo do Vol.7: textos com 15/12 no painel", () => {
  assert.equal(preorderCard(VOL7, ANTES), ATE);
  assert.equal(preorderBadge(VOL7, ANTES), ATE);
  assert.equal(preorderLine(VOL7, ANTES), FRASE);
  assert.equal(shipsByPromise(VOL7, ANTES), FRASE);
  assert.equal(preorderAnswer(VOL7, ANTES), FRASE);
  assert.equal(preorderNote(VOL7, ANTES), FRASE);
  assert.equal(checkoutNote([VOL7], ANTES), `${FRASE} O envio ou a retirada acontece junto com o restante do pedido.`);
});

test("prazo do Vol.7: com 30/11 no painel ou depois de 15/12, a confirmar", () => {
  for (const [item, dia] of [[{ ...VOL7, shipsFrom: "2026-11-30" }, ANTES], [VOL7, DEPOIS]]) {
    assert.equal(preorderCard(item, dia), PREORDER_TBD);
    assert.equal(preorderBadge(item, dia), PREORDER_TBD);
    assert.equal(preorderLine(item, dia), PREORDER_TBD);
    assert.equal(shipsByPromise(item, dia), undefined);
    assert.doesNotMatch(preorderAnswer(item, dia), /até|devolvemos/);
    assert.doesNotMatch(checkoutNote([item], dia), /até|devolvemos/);
    assert.doesNotMatch(preorderNote(item, dia), /até|devolvemos/);
  }
});

test("outro produto com 15/12 continua a partir de, sem devolução", () => {
  assert.equal(preorderCard(VOL2, ANTES), "Envio a partir de 15/12");
  assert.equal(preorderBadge(VOL2, ANTES), "Pré-venda · envio 15/12");
  assert.equal(preorderLine(VOL2, ANTES), "Pré-venda · envio a partir de 15/12");
  assert.equal(shipsByPromise(VOL2, ANTES), undefined);
  assert.doesNotMatch(checkoutNote([VOL2], ANTES), /devolvemos/);
});

test("pedido guarda a promessa do Vol.7, mesmo depois do prazo; enviado não fala em atraso", () => {
  const linha = { name: VOL7.name, shipsFrom: VOL7.shipsFrom };
  for (const dia of [ANTES, DEPOIS]) {
    assert.equal(orderLine(linha, false, dia), FRASE);
    assert.equal(orderNote([linha], false, dia), FRASE);
    assert.equal(orderNote([linha, {}], false, dia), `${FRASE} ${JUNTO}`);
  }
  assert.equal(orderLine(linha, true), ATE);
  assert.doesNotMatch(orderNote([linha], true), /devolvemos/);
  // Comprado com 30/11 no painel: sem prazo prometido.
  assert.equal(orderLine({ ...linha, shipsFrom: "2026-11-30" }, false, ANTES), PREORDER_TBD);
});

test("Vol.7 junto com outra pré-venda: o aviso do pedido não promete uma data só", () => {
  assert.equal(orderPreorder([VOL7, VOL2], ANTES).kind, "mixed");
  assert.equal(orderPreorder([VOL2, VOL7], ANTES).kind, "mixed");
  assert.match(checkoutNote([VOL7, VOL2], ANTES), /datas diferentes/);
  assert.equal(checkoutNote([{}], ANTES), null);
  assert.equal(orderNote([{}], false, ANTES), null);
});

test("Vol.7 com item em estoque: sai tudo junto, até o prazo, no carrinho, no checkout e no pedido", () => {
  assert.equal(cartNote([VOL7, {}], ANTES), JUNTO);
  assert.equal(checkoutNote([VOL7, {}], ANTES), `${FRASE} ${JUNTO}`);
  // Só o Vol.7, sem o prazo, outra pré-venda ou pedido já enviado: como antes.
  assert.equal(cartNote([VOL7], ANTES), null);
  assert.equal(cartNote([{}], ANTES), null);
  assert.equal(cartNote([VOL7, {}], DEPOIS), null);
  assert.equal(cartNote([{ ...VOL7, shipsFrom: "2026-11-30" }, {}], ANTES), null);
  assert.equal(cartNote([VOL7, VOL2, {}], ANTES), null);
  assert.equal(cartNote([VOL2, {}], ANTES), null);
  for (const t of [checkoutNote([{ ...VOL7, shipsFrom: "2026-11-30" }, {}], ANTES), checkoutNote([VOL2, {}], ANTES), checkoutNote([VOL7, VOL2, {}], ANTES), orderNote([{ name: VOL7.name, shipsFrom: VOL7.shipsFrom }, {}], true)]) {
    assert.doesNotMatch(t, /sai junto/);
  }
});

test("guia de pré-venda vale para os dois tipos de data", async () => {
  const { guideBySlug } = await import("../lib/guides.ts");
  const texto = JSON.stringify(guideBySlug("pre-venda-como-funciona"));
  assert.match(texto, /prazo máximo de envio quando diz “até”/);
  assert.doesNotMatch(texto, /começam? na data|data de início do envio|[Aa] partir da data indicada/);
});

test("acima do PAGAR no celular: só com o Vol.7 e a promessa", () => {
  assert.equal(payNote([VOL7], ANTES), FRASE);
  assert.equal(payNote([VOL7, {}], ANTES), `${FRASE} ${JUNTO}`);
  assert.match(payNote([VOL7, VOL2], ANTES), /datas diferentes/);
  for (const linhas of [[{}], [VOL2], [VOL2, {}], [{ ...VOL7, shipsFrom: "2026-11-30" }, {}], [{ shipsFrom: "2026-11-30" }]]) {
    assert.equal(payNote(linhas, ANTES), null);
  }
  assert.equal(payNote([VOL7, {}], DEPOIS), null);
});
