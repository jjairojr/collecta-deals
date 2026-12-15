import assert from "node:assert/strict";
import { after, test } from "node:test";
import { createElement as h } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { createServer } from "vite";

const vite = await createServer({ server: { middlewareMode: true, hmr: false }, appType: "custom", logLevel: "error" });
after(() => vite.close());

const { default: PedidosPage } = await vite.ssrLoadModule("/src/components/PedidosPage.tsx");
const { packing } = await vite.ssrLoadModule("/src/orderPosting.ts");

const line = (name, more = {}) => ({ sku: name, game: "pokemon", name, qty: 1, unitBRL: 10, ...more });
const back = (units) => ({ id: `r${units}`, units, at: "2026-12-14T15:00:00Z", live: true });
const order = (number, more = {}) => ({
  id: `o${number}`,
  number,
  status: "paid",
  lines: [line("Iono")],
  buyer: { name: "Cliente Exemplo", email: "cliente@exemplo.test", phone: "62900000000", cpf: "11111111111" },
  address: { cep: "01001000", city: "São Paulo", state: "SP" },
  shipping: { serviceID: 2, serviceName: "SEDEX", company: "Correios" },
  totals: { itemsBRL: 10, shippingBRL: 10, totalBRL: 20 },
  mp: {},
  createdAt: "2026-12-15T14:00:00Z",
  paidAt: "2026-12-15T15:00:00Z",
  ...more,
});

// A tela como ela abre: com pedido pago, em "A enviar"; sem nenhum, em "Todos".
const screen = (orders) => {
  const alerts = { orders, loaded: true, failure: null, since: 0, refresh: async () => {}, replace: () => {}, markSeen: () => {} };
  const html = renderToStaticMarkup(h(PedidosPage, { alerts }));
  const cells = (tag) => [...html.matchAll(new RegExp(`<${tag}[ >].*?</${tag}>`, "g"))].map(([cell]) => cell.replace(/^<[^>]+>/, "").replace(/<[^>]+>/g, "|").replace(/\|+/g, "|").replace(/^\||\|$/g, ""));
  return { html, heads: cells("th"), cells: cells("td") };
};

test("em \"A enviar\" a lista diz quantos itens vão na caixa e quais, com o serviço (G731)", () => {
  const { heads, cells } = screen([order(206, { lines: [line("Iono", { qty: 4 }), line("Umbreon VMAX")] })]);
  assert.equal(heads[6], "Itens");
  assert.equal(cells[5], "SEDEX|Correios");
  assert.equal(cells[6], "5 un.|Iono, Umbreon VMAX");
  assert.match(cells[2], /São Paulo - SP\|SEDEX · 5 un\./);
});

test("com mais de 100 pagos, o cartão quebra entre uma parte e outra, e nunca corta o número (G723)", () => {
  const pickup = { serviceID: -1, serviceName: "Retirar em mãos", company: "Goiânia" };
  const many = Array.from({ length: 112 }, (_, i) => order(i + 1, i < 8 ? { shipping: pickup } : {}));
  const { html } = screen(many);
  const line = html.match(/<div class="([^"]*)">(<span class="[^"]*">104 para postar.*?)<\/div>/);
  assert.equal(line[2].replace(/<[^>]+>/g, ""), "104 para postar · 8 para retirar");
  assert.doesNotMatch(line[1], /truncate/);
  assert.match(line[2], /^<span class="whitespace-nowrap[^"]*">104 para postar<\/span><span class="[^"]*hidden"> · <\/span>/);
});

test("nas outras abas a coluna continua Rastreio, e o frete como era", () => {
  const { heads, cells } = screen([order(206, { status: "shipped", trackingCode: "AA123456789BR" })]);
  assert.equal(heads[6], "Rastreio");
  assert.equal(cells[5], "Correios · SEDEX");
  assert.equal(cells[6], "AA123456789BR");
  assert.doesNotMatch(cells[2], / un\./);
});

test("conta só o que falta enviar: o que voltou ao estoque sai da conta e dos nomes", () => {
  const lines = [line("Iono", { qty: 3, returns: [back(1)] }), line("Mew ex", { returns: [back(1)] }), line("Squirtle")];
  const { units, names, phone } = packing(order(1, { lines }));
  assert.deepEqual([units, names, phone], ["3 un.", "Iono, Squirtle", "SEDEX · 3 un."]);
});

test("kit inteiro conta um, e kit quebrado conta as unidades que sobraram", () => {
  const kit = (more) => packing(order(1, { lines: [line("Kit 4 boosters", { units: 4, ...more })] })).units;
  assert.equal(kit({ qty: 2 }), "2 un.");
  assert.equal(kit({ returns: [back(1)] }), "3 un.");
  assert.equal(kit({ qty: 2, returns: [back(4)] }), "1 un.");
});

test("retirada e pedido junto não têm transportadora, e no celular só a conta", () => {
  const pickup = { serviceID: -1, serviceName: "Retirar em mãos", company: "Goiânia" };
  const joined = { serviceID: -2, serviceName: "Junto com outro pedido", company: "Collecta", joinOrder: 213 };
  const said = (shipping) => {
    const { service, company, phone } = packing(order(1, { shipping }));
    return [service, company, phone];
  };
  assert.deepEqual(said(pickup), ["Retirar na loja", "", "1 un."]);
  assert.deepEqual(said(joined), ["Junto com o #213", "", "1 un."]);
});
