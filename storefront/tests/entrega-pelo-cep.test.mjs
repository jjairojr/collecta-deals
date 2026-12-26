import "./hooks.mjs";
import test from "node:test";
import assert from "node:assert/strict";
import { readdirSync, readFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const { carriersOf, cheapestFirst, pickupIsCard, quoteSummary } = await import("../lib/checkout.ts");

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const read = (file) => readFileSync(path.join(root, file), "utf8");
const view = read("components/checkout/CheckoutView.tsx");
const service = (serviceID, name, priceBRL) => ({ serviceID, name, company: "Correios", priceBRL, deliveryDays: 5 });

test("fretes do mais barato ao mais caro, sem mexer na lista que veio nem na medição", () => {
  const came = [service(2, "SEDEX", 64.7), service(1, "PAC", 28.82), service(17, "Mini Envios", 23), service(-1, "Retirar", 0)];
  const shown = cheapestFirst(carriersOf(came));
  assert.deepEqual(shown.map((s) => s.name), ["Mini Envios", "PAC", "SEDEX"]);
  assert.equal(came[0].name, "SEDEX");
  assert.deepEqual(quoteSummary(shown), quoteSummary(carriersOf(came)));
});

test("PAC grátis vem primeiro, e preço igual mantém a ordem do servidor", () => {
  const shown = cheapestFirst([service(2, "SEDEX", 30), service(3, "Jadlog", 30), service(1, "PAC", 0)]);
  assert.deepEqual(shown.map((s) => s.name), ["PAC", "SEDEX", "Jadlog"]);
});

test("Entrega: CEP, fretes, cartão e linha da retirada, endereço e juntar, nessa ordem", () => {
  const from = view.indexOf("<StepCard step={STEP_DELIVERY}");
  // G913: a retirada é o mesmo cartão (pickupCard), antes dos fretes só com CEP de Goiânia até a véspera do Natal.
  const order = ['name="cep"', "ESCOLHA COMO RECEBER", "{pickupFirst && pickupCard}", "carriers?.map", "{!pickupFirst && pickupCard}", "É de Goiânia-GO? Retire na loja, grátis", "ENDERECO DE ENTREGA", "Já tem um pedido pago?"];
  const at = order.map((text) => view.indexOf(text, from));
  assert.ok(at.every((n) => n > 0), String(at));
  assert.deepEqual(at, [...at].sort((a, b) => a - b));
});

test("G649: a retirada é linha até a cotação terminar, e depois o último cartão", () => {
  assert.equal(pickupIsCard(false, false), false, "sem CEP ou calculando: linha");
  assert.equal(pickupIsCard(false, true), true, "com entregas, recusado ou erro: cartão");
  assert.equal(pickupIsCard(true, false), true, "marcada antes do CEP: cartão rosa");
  // "Terminou" inclui a lista vazia (CEP recusado) e o erro, que também grava a lista vazia.
  assert.match(view, /pickupIsCard\(mode === "pickup", hasCEP && !quoting && carriers !== null\)/);
  assert.match(view, /setCarriers\(\[\]\);\s*setQuoteError\(true\);/);
  // Nunca os dois juntos, e o toque na linha leva o foco ao cartão marcado.
  assert.match(view, /const pickupCard = pickupOption && pickupAsCard && mode !== "vault" && \(\s*<ChoiceCard/);
  assert.match(view, /\{pickupOption && !pickupAsCard && \(\s*<ModeLink onClick=\{enterPickup\}>/);
  assert.match(view, /flushSync\(\(\) => pickMode\("pickup"\)\);[\s\S]{0,120}aria-checked="true"[\s\S]{0,40}\.focus\(/);
  // O texto do CEP recusado continua oferecendo a loja (G1204: ele mora no NoCarrierHelp).
  const help = read("components/checkout/NoCarrierHelp.tsx");
  assert.ok(view.includes("<NoCarrierHelp cep={cepDigits} hasPickup={Boolean(pickupOption)} />"));
  assert.ok(help.includes("retire na loja em Goiânia ou fale com a gente."));
  assert.ok(help.includes("Ou retire na loja em Goiânia, ou fale com a gente."));
});

test("nada vem marcado, e a retirada não apaga os fretes", () => {
  assert.ok(!/found\.length === 1/.test(view), "frete único também espera a escolha");
  assert.match(view, /if \(joining \|\| !hasCEP \|\| payloadLines\.length === 0\)/);
  // G906: o "juntar" do link de complemento entra depois, pelo sessionStorage.
  assert.match(view, /useState<Mode>\("ship"\)/);
});

test("um aviso de cada vez: sem escolha, o endereço ainda não é cobrado", () => {
  assert.match(view, /return chosen \? errors : \{\};/);
  assert.ok(view.includes("Escolha um frete ou a retirada na loja"));
});

test("retirada é sempre na loja: nenhum \"em mãos\" nem \"dia e local\" no site", () => {
  const files = ["app", "components", "lib"].flatMap((dir) =>
    readdirSync(path.join(root, dir), { recursive: true })
      .filter((f) => /\.tsx?$/.test(f))
      .map((f) => path.join(dir, f)),
  );
  assert.ok(files.length > 100);
  const tier = /export const PICKUP_TIER = "Retirada em mãos";/;
  assert.match(read("lib/checkout.ts"), tier);
  assert.deepEqual(files.filter((f) => /em m[aã]os|dia e local/i.test(read(f).replace(tier, ""))), []);
  assert.ok(!view.includes("PICKUP_TIER"), "a tela não usa o nome do GA");
  assert.match(read("lib/checkout.ts"), /mode === "pickup"\) \{\n    return PICKUP_TIER;/, "só a medição usa o nome antigo");
  // O nome que vem do servidor é outro: a tela não pode mostrá-lo.
  assert.ok(!/pickupOption\.(name|company)/.test(view));
});

test("só o checkout e o pedido trocam o topo da loja", () => {
  assert.match(read("components/chrome/ShopTop.tsx"), /path === "\/checkout" \|\| path\.startsWith\("\/pedido\/"\) \? <CheckoutHeader \/>/);
  const layout = read("app/layout.tsx");
  const shop = layout.slice(layout.indexOf("<ShopTop>"), layout.indexOf("</ShopTop>"));
  for (const part of ["<DeadlineBar", "<Header />", "<TabBar"]) {
    assert.ok(shop.includes(part), part);
  }
});
