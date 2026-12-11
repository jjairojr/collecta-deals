import assert from "node:assert/strict";
import { test } from "node:test";
import { addressLabel, pickupWait, recipientOf, serviceLabel } from "../src/orderAddress.ts";

// Pedido de exemplo (dados inventados).
const order = (address, shipping = { serviceName: "PAC", company: "Correios" }) => ({
  buyer: { name: "Ana Exemplo", email: "ana@example.com", phone: "11999998888", cpf: "52998224725" },
  address,
  shipping,
});

const mail = {
  cep: "69301000",
  street: "Rua Exemplo",
  number: "100",
  complement: "apto 2",
  district: "Centro",
  city: "Boa Vista",
  state: "RR",
};

test("sem quem recebe, o endereço copiado é igual ao de hoje", () => {
  assert.equal(
    addressLabel(order(mail)),
    "Ana Exemplo\nRua Exemplo, 100, apto 2\nCentro\nBoa Vista - RR\nCEP 69301-000\nTel (11) 99999-8888",
  );
  assert.equal(recipientOf(order({ ...mail, recipient: "   " })), "");
  assert.equal(addressLabel(order({ ...mail, recipient: "   " })).split("\n")[0], "Ana Exemplo");
});

test("com quem recebe, o nome dele é a primeira linha e o telefone continua o de quem comprou", () => {
  const o = order({ ...mail, recipient: "Maria Exemplo" });
  assert.equal(recipientOf(o), "Maria Exemplo");
  assert.equal(
    addressLabel(o),
    "Maria Exemplo\nRua Exemplo, 100, apto 2\nCentro\nBoa Vista - RR\nCEP 69301-000\nTel (11) 99999-8888",
  );
  assert.ok(!addressLabel(o).includes("Ana Exemplo"));
});

test("retirada não usa o nome de quem recebe, mesmo guardado", () => {
  const o = order(
    { cep: "", street: "", number: "", district: "", city: "", state: "", recipient: "Maria Exemplo" },
    { serviceID: -1, serviceName: "Retirar em mãos", company: "Goiânia" },
  );
  assert.equal(recipientOf(o), "");
  assert.equal(addressLabel(o), "Ana Exemplo\nRetirar na loja · Goiânia\nTel (11) 99999-8888");
});

const pickup = (more = {}) => ({ shipping: { serviceID: -1, serviceName: "Retirar em mãos", company: "Goiânia" }, status: "paid", ...more });

test("retirada aparece como Retirar na loja; os outros fretes ficam com o nome gravado", () => {
  assert.equal(serviceLabel(pickup()), "Retirar na loja");
  assert.equal(serviceLabel({ shipping: { serviceID: 1, serviceName: "PAC", company: "Correios" } }), "PAC");
  assert.equal(serviceLabel({ shipping: { serviceID: -2, serviceName: "Juntar com outro pedido", company: "Collecta" } }), "Juntar com outro pedido");
});

test("dias de espera contam do pagamento, pelo dia de Brasília", () => {
  const wait = (paidAt, now) => pickupWait(pickup({ paidAt }), new Date(now));
  assert.equal(wait("2026-12-11T10:00:00-03:00", "2026-12-11T23:59:00-03:00"), "Retirada · hoje");
  // 23h30 em Brasília já é o dia seguinte em UTC.
  assert.equal(wait("2026-12-10T23:30:00-03:00", "2026-12-11T00:10:00-03:00"), "Retirada · há 1 dia");
  assert.equal(wait("2026-12-11T01:30:00Z", "2026-12-11T02:30:00Z"), "Retirada · hoje");
  assert.equal(wait("2026-11-18T20:00:00-03:00", "2026-12-11T09:00:00-03:00"), "Retirada · há 23 dias");
  assert.equal(wait("2026-12-31T23:00:00-03:00", "2027-01-02T08:00:00-03:00"), "Retirada · há 2 dias");
  assert.equal(wait("0001-01-01T00:00:00Z", "2026-12-11T09:00:00-03:00"), "Retirada");
});

test("a espera some depois de retirado e não aparece em envio nem em pedido sem pagamento", () => {
  const now = new Date("2026-12-11T09:00:00-03:00");
  const paidAt = "2026-12-01T09:00:00-03:00";
  for (const status of ["delivered", "pending", "cancelled", "refunded", "expired"]) {
    assert.equal(pickupWait(pickup({ status, paidAt }), now), "", status);
  }
  assert.equal(pickupWait(pickup({ status: "shipped", paidAt }), now), "Retirada · há 10 dias");
  assert.equal(pickupWait({ status: "paid", paidAt, shipping: { serviceID: 1, serviceName: "PAC", company: "Correios" } }, now), "");
});
