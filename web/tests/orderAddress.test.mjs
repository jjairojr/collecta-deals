import assert from "node:assert/strict";
import { test } from "node:test";
import { addressLabel, recipientOf } from "../src/orderAddress.ts";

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

test("retirada não muda, mesmo com nome guardado", () => {
  const o = order(
    { cep: "", street: "", number: "", district: "", city: "", state: "", recipient: "Maria Exemplo" },
    { serviceName: "Retirar em mãos", company: "Goiânia" },
  );
  assert.equal(recipientOf(o), "");
  assert.equal(addressLabel(o), "Ana Exemplo\nRetirar em mãos · Goiânia\nTel (11) 99999-8888");
});
