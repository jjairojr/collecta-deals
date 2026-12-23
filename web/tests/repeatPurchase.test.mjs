import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { after, test } from "node:test";
import { createServer } from "vite";

const vite = await createServer({ server: { middlewareMode: true }, appType: "custom", logLevel: "error" });
after(() => vite.close());
const { repeatLabel, repeatOf, repeatQuestion } = await vite.ssrLoadModule("/src/repeatPurchase.ts");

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

const ask = (o, others, status = "shipped") => repeatQuestion(o, status, [o, ...others]);
const pickup = { shipping: { serviceID: -1, serviceName: "Retirada", company: "Collecta", priceBRL: 0, deliveryDays: 0 } };

test("marcar o segundo ou o primeiro da dupla pergunta se o cliente quer os dois (G730)", () => {
  const second = order(102, 3 * MIN);
  assert.deepEqual(ask(second, [first]), {
    title: "O #102 é igual ao #101. O cliente quer os dois?",
    reasons: ["O #101 foi pago 3 min antes e ainda não saiu.", "Na dúvida, pergunte no WhatsApp antes de enviar."],
    stay: "Não enviar agora",
    go: "Quer os dois, marcar enviado",
  });
  assert.equal(ask(first, [second]).title, "O #101 é igual ao #102. O cliente quer os dois?");
  assert.equal(ask(first, [second]).reasons[0], "O #102 foi pago 3 min depois e ainda não saiu.");
});

test("a pergunta diz se o outro já saiu, pelo jeito de entrega dele", () => {
  const state = (over) => ask(order(102, 3 * MIN), [order(101, 0, over)]).reasons[0];
  assert.equal(state({ status: "shipped" }), "O #101 já foi enviado.");
  assert.equal(state({ status: "delivered" }), "O #101 já foi entregue.");
  assert.equal(state({ status: "delivered", ...pickup }), "O #101 já foi retirado.");
  // QA A1: o do cofre está guardado, não entregue.
  const vault = { serviceID: -3, serviceName: "Guardar no meu cofre", company: "Collecta", priceBRL: 0, deliveryDays: 0 };
  assert.equal(state({ status: "vault", shipping: vault }), "O #101 está no Cofre.");
  assert.equal(state({ status: "delivered", shipping: vault }), "O #101 já foi entregue.", "do cofre e já entregue, diz entregue");
  // Marcando o primeiro, com o segundo já enviado.
  assert.equal(ask(first, [order(102, MIN, { status: "shipped" })]).reasons[0], "O #102 já foi enviado.");
});

test("retirada e Mudar status para Entregue têm os botões deles", () => {
  const atStore = ask(order(102, MIN, pickup), [first], "delivered");
  assert.deepEqual(
    [atStore.reasons[1], atStore.stay, atStore.go],
    [
      "Na dúvida, pergunte a quem veio retirar, ou no WhatsApp, antes de entregar.",
      "Não entregar agora",
      "Quer os dois, marcar retirado",
    ],
  );
  const sent = ask(order(102, MIN), [first], "delivered");
  assert.deepEqual([sent.stay, sent.go], ["Não marcar agora", "Quer os dois, marcar entregue"]);
});

test("o outro cancelado, devolvido, não pago ou na mesma caixa não pergunta", () => {
  const second = order(102, MIN);
  for (const status of ["cancelled", "refunded", "pending", "expired", "failed", "oversold"]) {
    assert.equal(ask(second, [order(101, 0, { status })]), null);
  }
  const joined = order(102, MIN, { shipping: { serviceID: -2, joinOrder: 101 } });
  assert.equal(ask(joined, [first]), null);
  assert.equal(ask(first, [joined]), null);
  assert.equal(ask(second, [order(101, 0, { lines: [line("a")] })]), null);
  assert.equal(ask(order(102, 25 * HOUR), [first]), null);
});

test("pedido sem estoque e pago depois de cancelado também perguntam", () => {
  assert.notEqual(ask(order(102, MIN, { status: "oversold" }), [first]), null);
  assert.notEqual(ask(order(102, MIN, { replacedBy: 101 }), [first]), null);
});

test("três iguais: uma pergunta só, sobre o que já saiu, ou o pago mais perto", () => {
  const middle = order(102, 10 * MIN);
  assert.match(ask(middle, [first, order(103, 12 * MIN)]).title, /igual ao #103/);
  assert.match(ask(middle, [order(101, 0, { status: "shipped" }), order(103, 12 * MIN)]).title, /igual ao #101/);
});

// A tela: a pergunta da compra repetida vem depois da pré-venda e antes de quem vai junto,
// com a lista relida, e mostra os motivos.
const page = readFileSync(new URL("../src/components/PedidosPage.tsx", import.meta.url), "utf8");

test("a tela pergunta a compra repetida entre a pré-venda e quem vai junto, com a lista relida", () => {
  const flow = page.slice(page.indexOf("const askLeaving = async"), page.indexOf("const patchTogether = "));
  assert.match(flow, /const list = await listOrders\(\)\.catch\(\(\) => orders\);/);
  assert.match(flow, /const twin = leaving \? repeatQuestion\(order, status, list\) : null;\n\s+if \(twin\) \{\n\s+steps\.push\(\{ about: "stop", ask: twin \}\);/);
  const early = flow.indexOf("ask: early");
  const twin = flow.indexOf("ask: twin");
  const together = flow.indexOf('about: "together"');
  assert.ok(early > 0 && early < twin && twin < together, "pré-venda, compra repetida, quem vai junto");
});

test("a janela de parar mostra os motivos, um por linha", () => {
  const stop = page.slice(page.indexOf('question.step.about === "stop"'), page.indexOf('question.step.about === "together"'));
  assert.match(stop, /\{question\.step\.ask\.reasons\?\.map\(\(reason\) => \(\n\s+<p key=\{reason\}>\{reason\}<\/p>/);
});
