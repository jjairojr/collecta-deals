import assert from "node:assert/strict";
import { after, test } from "node:test";
import { createServer } from "vite";

const vite = await createServer({ server: { middlewareMode: true }, appType: "custom", logLevel: "error" });
after(() => vite.close());
const { repeatLabel, repeatOf } = await vite.ssrLoadModule("/src/repeatPurchase.ts");

const T0 = Date.parse("2026-12-10T15:00:00Z");
const MIN = 60_000;
const HOUR = 60 * MIN;
const line = (sku, qty = 1) => ({ sku, qty, game: "pokemon", name: sku, unitBRL: 10 });

const order = (number, paidAfter, over = {}) => ({
  id: `p${number}`,
  number,
  status: "paid",
  lines: [line("a", 2), line("b")],
  buyer: { name: "Cliente Exemplo", email: "cliente@exemplo.test", phone: "62900000000", cpf: "11111111111" },
  shipping: { serviceID: 1, serviceName: "PAC", company: "Correios", priceBRL: 20, deliveryDays: 5 },
  paidAt: paidAfter === null ? "0001-01-01T00:00:00Z" : new Date(T0 + paidAfter).toISOString(),
  ...over,
});
const first = order(101, 0);
const numberOf = (second, ...others) => repeatOf(second, [second, ...others])?.number ?? null;

test("a mesma compra paga minutos depois avisa no segundo pedido, e só nele", () => {
  const second = order(102, 4 * MIN);
  assert.deepEqual(repeatOf(second, [second, first]), { number: 101, gapMS: 4 * MIN });
  assert.equal(repeatLabel(repeatOf(second, [second, first])), "Mesma compra do #101, paga 4 min antes");
  assert.equal(repeatOf(first, [second, first]), null);
});

test("vale até 24 horas entre os pagamentos", () => {
  assert.equal(numberOf(order(102, 24 * HOUR), first), 101);
  assert.equal(numberOf(order(102, 24 * HOUR + 1), first), null);
});

test("o tempo conta do pagamento: o pedido velho, pago depois do novo, é o que avisa", () => {
  const late = order(101, 10 * MIN);
  const early = order(102, 2 * MIN);
  assert.equal(repeatOf(late, [late, early])?.number, 102);
  assert.equal(repeatOf(early, [late, early]), null);
});

test("CPF ou e-mail igual basta; telefone igual, não", () => {
  const buyer = (over) => ({ buyer: { ...first.buyer, email: "outro@exemplo.test", cpf: "22222222222", ...over } });
  assert.equal(numberOf(order(102, MIN, buyer({ cpf: "111.111.111-11" })), first), 101);
  assert.equal(numberOf(order(102, MIN, buyer({ email: " Cliente@Exemplo.test " })), first), 101);
  assert.equal(numberOf(order(102, MIN, buyer({})), first), null);
  const blank = { buyer: { name: "", email: "", phone: "", cpf: "" } };
  assert.equal(numberOf(order(102, MIN, blank), order(101, 0, blank)), null, "dado em branco não é o mesmo comprador");
});

test("só os mesmos itens nas mesmas quantidades; ordem, preço e entrega não contam", () => {
  const bought = (...lines) => numberOf(order(102, MIN, { lines }), first);
  assert.equal(bought(line("b"), line("a", 2)), 101);
  assert.equal(bought({ ...line("a", 2), unitBRL: 99 }, line("b")), 101);
  assert.equal(bought(line("a"), line("b"), line("a")), 101, "a mesma quantidade em duas linhas");
  assert.equal(bought(line("a", 3), line("b")), null);
  assert.equal(bought(line("a", 2)), null);
  assert.equal(bought(line("a", 2), line("b"), line("c")), null);
  assert.equal(numberOf(order(102, MIN, { shipping: { ...first.shipping, serviceID: -1 } }), first), 101);
  assert.equal(numberOf(order(102, MIN, { lines: [] }), order(101, 0, { lines: [] })), null);
});

test("só avisa no que ainda vai sair, e só por compra que segue paga", () => {
  for (const status of ["shipped", "delivered", "refunded", "cancelled", "pending", "failed", "expired", "oversold"]) {
    assert.equal(numberOf(order(102, MIN, { status }), first), null, `segundo ${status}`);
  }
  for (const status of ["shipped", "delivered"]) {
    assert.equal(numberOf(order(102, MIN), order(101, 0, { status })), 101, `primeiro ${status}`);
  }
  for (const status of ["refunded", "cancelled", "pending", "failed", "expired", "oversold"]) {
    assert.equal(numberOf(order(102, MIN), order(101, 0, { status })), null, `primeiro ${status}`);
  }
  assert.equal(numberOf(order(102, MIN), order(101, null)), null, "sem hora de pagamento");
});

test("quem juntou a um pedido pago não recebe aviso", () => {
  assert.equal(numberOf(order(102, MIN, { shipping: { ...first.shipping, serviceID: -2, joinOrder: 101 } }), first), null);
});

test("três iguais: cada um aponta para o anterior; pagos juntos, avisa um só", () => {
  const second = order(102, 5 * MIN);
  const third = order(103, 9 * MIN);
  const all = [third, second, first];
  assert.equal(repeatOf(third, all).number, 102);
  assert.equal(repeatOf(second, all).number, 101);
  const tie = order(102, 0);
  assert.equal(repeatOf(tie, [tie, first]).number, 101);
  assert.equal(repeatOf(first, [tie, first]), null);
});

test("o tempo em minutos e em horas inteiras", () => {
  const label = (gapMS) => repeatLabel({ number: 101, gapMS });
  assert.equal(label(20_000), "Mesma compra do #101, paga menos de 1 min antes");
  assert.equal(label(59 * MIN), "Mesma compra do #101, paga 59 min antes");
  assert.equal(label(3 * HOUR + 50 * MIN), "Mesma compra do #101, paga 3 h antes");
  assert.equal(label(24 * HOUR), "Mesma compra do #101, paga 24 h antes");
});
