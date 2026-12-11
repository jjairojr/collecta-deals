import "./hooks.mjs";
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const { addressForCEP, cepHandler, manualAddressNote } = await import("../lib/checkout-address.ts");
const { addressProblem, buyerProblem } = await import("../lib/checkout-problems.ts");
const { validateAddress, validateBuyer } = await import("../lib/checkout.ts");

const SP = { street: "Avenida Paulista", district: "Bela Vista", city: "São Paulo", state: "SP" };
const MOSSAMEDES = { street: "", district: "", city: "Mossâmedes", state: "GO" };
const BASE = { "01310100": SP, "76150000": MOSSAMEDES };
const EMPTY = addressForCEP("");

/** A tela em miniatura: o endereço, o aviso e a busca, que responde quando o teste manda. */
function screen({ hold = false } = {}) {
  const s = { address: { ...EMPTY }, status: null, waiting: [] };
  const lookup = (cep) =>
    hold
      ? new Promise((resolve) => s.waiting.push({ cep, answer: () => resolve(BASE[cep] ?? null) }))
      : Promise.resolve(BASE[cep] ?? null);
  s.type = cepHandler(
    lookup,
    (change) => {
      s.address = change(s.address);
    },
    (status) => {
      s.status = status;
    },
  );
  return s;
}

test("CEP novo não deixa nada do endereço anterior", async () => {
  const s = screen();
  await s.type("01310-100");
  s.address = { ...s.address, number: "1000", complement: "apto 12" };
  assert.equal(s.address.street, "Avenida Paulista");
  await s.type("76150-000");
  assert.deepEqual(s.address, { ...EMPTY, cep: "76150-000", city: "Mossâmedes", state: "GO" });
});

test("CEP que a busca não conhece deixa o endereço vazio", async () => {
  const s = screen();
  await s.type("01310-100");
  await s.type("74000-000");
  assert.deepEqual(s.address, { ...EMPTY, cep: "74000-000" });
});

test("endereço antigo sai já na troca, antes de a busca responder", async () => {
  const s = screen({ hold: true });
  const first = s.type("01310-100");
  s.waiting[0].answer();
  await first;
  void s.type("76150-000");
  assert.deepEqual(s.address, { ...EMPTY, cep: "76150-000" });
});

test("respostas fora de ordem: vale o último CEP", async () => {
  const s = screen({ hold: true });
  const old = s.type("01310-100");
  const now = s.type("76150-000");
  s.waiting[1].answer();
  await now;
  s.waiting[0].answer();
  await old;
  assert.deepEqual(s.address, { ...EMPTY, cep: "76150-000", city: "Mossâmedes", state: "GO" });
  assert.equal(s.status.state, "done");
});

test("resposta que chega com o CEP pela metade não volta o CEP antigo", async () => {
  const s = screen({ hold: true });
  const old = s.type("01310-100");
  void s.type("01310-1");
  s.waiting[0].answer();
  await old;
  assert.deepEqual(s.address, { ...EMPTY, cep: "01310-1" });
  assert.equal(s.status.state, "idle");
});

test("o mesmo CEP digitado de novo não apaga o que a pessoa escreveu", async () => {
  const s = screen();
  await s.type("01310-100");
  const written = { ...s.address, street: "Av. Paulista, fundos", number: "1000", complement: "apto 12" };
  s.address = written;
  await s.type("01310-10");
  await s.type("01310-100");
  assert.deepEqual(s.address, written);
});

test("no primeiro CEP, o que já estava escrito fica", async () => {
  const s = screen();
  s.address = { ...EMPTY, street: "Rua das Flores", number: "7" };
  await s.type("76150-000");
  assert.equal(s.address.street, "Rua das Flores");
  assert.equal(s.address.number, "7");
  assert.equal(s.address.city, "Mossâmedes");
});

test("aviso para preencher à mão diz só o que a busca não trouxe", async () => {
  const s = screen();
  await s.type("40020-000");
  assert.equal(
    manualAddressNote(s.status),
    "Não achamos o endereço desse CEP. Preencha rua, bairro, cidade e estado à mão.",
  );
  await s.type("76150-000");
  assert.equal(manualAddressNote(s.status), "Esse CEP não informa rua e bairro. Preencha à mão.");
  await s.type("01310-100");
  assert.equal(manualAddressNote(s.status), null);
});

const address = (over = {}) => ({ ...EMPTY, cep: "01310-100", ...SP, number: "10", ...over });
const delivery = (a, shipping) => addressProblem(a, validateAddress(a), shipping);

test("entrega: o aviso diz o que falta e aponta o primeiro campo da tela", () => {
  assert.equal(delivery(address()), null);
  assert.deepEqual(delivery(address({ number: "" })), { field: "number", notice: "Falta o número." });
  assert.deepEqual(delivery(EMPTY, "Escolha uma opção de frete"), {
    field: "cep",
    notice: "Faltam 6 campos. Comece pelo CEP.",
  });
  assert.deepEqual(delivery(address({ number: "" }), "Escolha uma opção de frete"), {
    field: "shipping",
    notice: "Faltam 2 campos. Comece pelo frete.",
  });
  assert.deepEqual(delivery(address(), "Escolha uma opção de frete"), {
    field: "shipping",
    notice: "Escolha uma opção de frete.",
  });
});

test("seus dados: campo errado é para conferir, campo vazio é que falta", () => {
  const ok = { name: "Ana Souza", email: "ana@example.com", phone: "(62) 99999-0001", cpf: "529.982.247-25" };
  const check = (b) => buyerProblem(b, validateBuyer(b));
  assert.equal(check(ok), null);
  assert.deepEqual(check({ ...ok, cpf: "111.111.111-11" }), { field: "cpf", notice: "CPF não confere." });
  assert.deepEqual(check({ ...ok, email: "", cpf: "" }), { field: "email", notice: "Faltam 2 campos. Comece pelo e-mail." });
  assert.deepEqual(check({ ...ok, email: "ana", cpf: "" }), {
    field: "email",
    notice: "Confira 2 campos. Comece pelo e-mail.",
  });
});

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const view = readFileSync(path.join(root, "components/checkout/CheckoutView.tsx"), "utf8");

test("revisão: cada Alterar abre a sua etapa", () => {
  assert.match(view, /title="Seus dados" onEdit=\{\(\) => goTo\(STEP_BUYER\)\}/);
  assert.match(view, /title="Entrega" onEdit=\{\(\) => goTo\(STEP_DELIVERY\)\}/);
  assert.match(view, /title="Pagamento" onEdit=\{\(\) => goTo\(STEP_PAYMENT\)\}/);
  assert.ok(!/goTo\(\d\)/.test(view), "sem número de etapa solto");
});

test("todo campo apontado existe na tela", () => {
  for (const name of ["cep", "street", "number", "district", "city", "name", "email", "phone", "cpf", "joinOrder"]) {
    assert.ok(view.includes(`name="${name}"`), name);
  }
  assert.ok(view.includes('data-field="shipping"'));
  assert.match(readFileSync(path.join(root, "components/checkout/UFSelect.tsx"), "utf8"), /name="state"/);
});
