import "./hooks.mjs";
import test from "node:test";
import assert from "node:assert/strict";
import { readdirSync, readFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const { carriersOf, cheapestFirst, quoteSummary } = await import("../lib/checkout.ts");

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

test("Entrega: CEP, fretes, retirada, endereço e juntar, nessa ordem", () => {
  const from = view.indexOf('title="Entrega"');
  const order = ['name="cep"', "ESCOLHA COMO RECEBER", "carriers?.map", 'title="Retirar na loja"', "ENDERECO DE ENTREGA", "Já tem um pedido pago?"];
  const at = order.map((text) => view.indexOf(text, from));
  assert.ok(at.every((n) => n > 0), String(at));
  assert.deepEqual(at, [...at].sort((a, b) => a - b));
});

test("nada vem marcado, e a retirada não apaga os fretes", () => {
  assert.ok(!/found\.length === 1/.test(view), "frete único também espera a escolha");
  assert.match(view, /if \(joining \|\| !hasCEP \|\| payloadLines\.length === 0\)/);
  assert.match(view, /useState<Mode>\(initialJoin \? "join" : "ship"\)/);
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
  assert.equal(view.split("PICKUP_TIER").length - 1, 2, "só o import e a medição usam o nome antigo");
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
