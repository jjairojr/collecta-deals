import assert from "node:assert/strict";
import { test } from "node:test";
import { addressLabel, paidWaitLine, pickupLate, pickupWait, recipientOf, serviceLabel } from "../src/orderAddress.ts";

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
  const due = " · retirar até 24/12, 20h";
  assert.equal(wait("2026-12-11T10:00:00-03:00", "2026-12-11T23:59:00-03:00"), `Pago hoje${due}`);
  // 23h30 em Brasília já é o dia seguinte em UTC.
  assert.equal(wait("2026-12-10T23:30:00-03:00", "2026-12-11T00:10:00-03:00"), `Pago há 1 dia${due}`);
  assert.equal(wait("2026-12-11T01:30:00Z", "2026-12-11T02:30:00Z"), `Pago hoje${due}`);
  assert.equal(wait("2026-11-18T20:00:00-03:00", "2026-12-11T09:00:00-03:00"), `Pago há 23 dias${due}`);
  assert.equal(wait("2026-12-31T23:00:00-03:00", "2027-01-02T08:00:00-03:00"), "Pago há 2 dias");
  assert.equal(wait("0001-01-01T00:00:00Z", "2026-12-11T09:00:00-03:00"), `Retirada${due}`);
  assert.equal(wait("0001-01-01T00:00:00Z", "2027-01-02T08:00:00-03:00"), "Retirada");
});

// G855 (lote 282): o prazo que o site promete em storefront/lib/christmas.ts.
test("a retirada paga mostra o prazo do Natal até 24/12 às 20h e a reabertura até 25/12", () => {
  const paidAt = "2026-12-17T15:00:00-03:00";
  const wait = (now) => pickupWait(pickup({ paidAt }), new Date(now));
  assert.equal(wait("2026-12-21T09:00:00-03:00"), "Pago há 4 dias · retirar até 24/12, 20h");
  assert.equal(wait("2026-12-23T23:59:00-03:00"), "Pago há 6 dias · retirar até 24/12, 20h");
  assert.equal(wait("2026-12-24T08:00:00-03:00"), "Pago há 7 dias · retirar hoje até 20h");
  assert.equal(wait("2026-12-24T19:59:00-03:00"), "Pago há 7 dias · retirar hoje até 20h");
  assert.equal(wait("2026-12-24T20:00:00-03:00"), "Pago há 7 dias · retirada a partir de 26/12");
  assert.equal(wait("2026-12-25T23:59:00-03:00"), "Pago há 8 dias · retirada a partir de 26/12");
  // Já é 26/12 em Brasília: o prazo some.
  assert.equal(wait("2026-12-26T00:10:00-03:00"), "Pago há 9 dias");
  assert.equal(wait("2027-01-05T10:00:00-03:00"), "Pago há 19 dias");
  // Sem dia da semana, como o site: em 2026, 24/12 é quinta e 26/12 é sábado.
  for (const now of ["2026-12-21T09:00:00-03:00", "2026-12-24T08:00:00-03:00", "2026-12-24T20:00:00-03:00"]) {
    assert.doesNotMatch(wait(now), /\b(seg|ter|qua|qui|sex|s[áa]b|dom)\b/i, now);
  }
});

test("a retirada fica amarela a partir de 3 dias pago, pelo dia de Brasília", () => {
  const late = (paidAt, now, more = {}) => pickupLate(pickup({ paidAt, ...more }), new Date(now));
  assert.equal(late("2026-12-21T09:00:00-03:00", "2026-12-21T20:00:00-03:00"), false);
  assert.equal(late("2026-12-19T09:00:00-03:00", "2026-12-21T20:00:00-03:00"), false);
  assert.equal(late("2026-12-18T23:30:00-03:00", "2026-12-21T00:10:00-03:00"), true);
  assert.equal(late("2026-12-17T15:00:00-03:00", "2026-12-21T09:00:00-03:00"), true);
  assert.equal(late("2026-12-01T09:00:00-03:00", "2026-12-11T09:00:00-03:00", { status: "shipped" }), true);
  // Sem hora do pagamento não há conta: não acende.
  assert.equal(late("0001-01-01T00:00:00Z", "2026-12-21T09:00:00-03:00"), false);
  for (const status of ["delivered", "pending", "cancelled", "refunded", "expired"]) {
    assert.equal(late("2026-12-01T09:00:00-03:00", "2026-12-21T09:00:00-03:00", { status }), false, status);
  }
  const pac = { status: "paid", paidAt: "2026-12-01T09:00:00-03:00", shipping: { serviceID: 1, serviceName: "PAC", company: "Correios" } };
  assert.equal(pickupLate(pac, new Date("2026-12-21T09:00:00-03:00")), false);
});

test("a espera some depois de retirado e não aparece em envio nem em pedido sem pagamento", () => {
  const now = new Date("2026-12-11T09:00:00-03:00");
  const paidAt = "2026-12-01T09:00:00-03:00";
  for (const status of ["delivered", "pending", "cancelled", "refunded", "expired"]) {
    assert.equal(pickupWait(pickup({ status, paidAt }), now), "", status);
  }
  // Fora de "A enviar" a linha continua a de antes, sem o prazo do Natal.
  assert.equal(pickupWait(pickup({ status: "shipped", paidAt }), now), "Retirada · há 10 dias");
  assert.equal(pickupWait({ status: "paid", paidAt, shipping: { serviceID: 1, serviceName: "PAC", company: "Correios" } }, now), "");
});

// Na tela cada parte usa espaço que não quebra; aqui a frase é comparada como se lê.
const line = (orders) => paidWaitLine(orders).replaceAll("\u00a0", " ");

test("contador dos pagos separa o que vai pelo correio, a retirada e o que vai junto de outro pedido", () => {
  const of = (serviceID, status = "paid") => ({ status, shipping: { serviceID, serviceName: "x", company: "y" } });
  const mails = [of(1), of(2), of(33), of(17)];
  assert.equal(line([...mails, of(-1), of(-1)]), "4 para postar · 2 para retirar");
  assert.equal(line([of(-2), of(-1), of(1)]), "1 para postar · 1 para retirar · 1 para juntar");
  assert.equal(line(mails), "4 para postar");
  assert.equal(line([of(-1)]), "1 para retirar");
  assert.equal(line([]), "nenhum esperando");
});

test("contador dos pagos soma só pedido pago", () => {
  const other = ["pending", "failed", "expired", "cancelled", "oversold", "shipped", "delivered", "refunded"];
  const orders = other.flatMap((status) => [1, -1, -2].map((serviceID) => ({ status, shipping: { serviceID } })));
  assert.equal(line(orders), "nenhum esperando");
  assert.equal(line([...orders, { status: "paid", shipping: { serviceID: -1 } }]), "1 para retirar");
});

test("contador dos pagos só quebra de linha entre uma parte e outra", () => {
  const orders = [1, -1, -2].map((serviceID) => ({ status: "paid", shipping: { serviceID } }));
  assert.deepEqual(paidWaitLine(orders).split(" "), ["1\u00a0para\u00a0postar", "·", "1\u00a0para\u00a0retirar", "·", "1\u00a0para\u00a0juntar"]);
});
