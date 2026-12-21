import "./hooks.mjs";
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

// G916: o servidor (#421) recusa nome, e-mail e endereço com mais de 200 letras, um
// erro por campo. O site avisa no próprio campo antes de enviar e traduz os 7 erros.
const { MAX_TEXT_LEN, orderErrorText, textTooLong, validateAddress, validateBuyer } = await import("../lib/checkout.ts");
const { addressProblem, buyerProblem } = await import("../lib/checkout-problems.ts");

const raiz = path.join(path.dirname(fileURLToPath(import.meta.url)), "..");
const ler = (f) => readFileSync(path.join(raiz, f), "utf8");

const GENERICO = "Não foi possível criar o pedido. Tente de novo em instantes.";
const BUYER = { name: "Ana Souza", email: "ana@exemplo.com", phone: "62999998888", cpf: "52998224725" };
const ADDRESS = {
  cep: "74000000",
  street: "Rua 1",
  number: "10",
  complement: "",
  district: "Centro",
  city: "Goiânia",
  state: "GO",
};
const letras = (n, c = "a") => c.repeat(n);

// Os 7 textos exatos do servidor (internal/api/g916_test.go na #421), na ordem da tela.
const SERVIDOR = [
  ["nome muito longo", "Encurte o nome em Seus dados: até 200 letras."],
  ["e-mail muito longo", "Encurte o e-mail em Seus dados: até 200 letras."],
  ["rua muito longa", "Encurte a rua da entrega: até 200 letras."],
  ["número muito longo", "Encurte o número da entrega: até 200 letras."],
  ["complemento muito longo", "Encurte o complemento da entrega: até 200 letras."],
  ["bairro muito longo", "Encurte o bairro da entrega: até 200 letras."],
  ["cidade muito longa", "Encurte a cidade da entrega: até 200 letras."],
];

test("os 7 erros do servidor viram texto de tela, nunca o 'Tente de novo em instantes'", () => {
  assert.equal(MAX_TEXT_LEN, 200);
  for (const [cru, tela] of SERVIDOR) {
    assert.equal(orderErrorText(cru), tela, cru);
    assert.notEqual(orderErrorText(cru), GENERICO, cru);
  }
  // Só o texto exato: outra grafia segue como recado de sistema.
  assert.equal(orderErrorText("Nome muito longo"), GENERICO);
  assert.equal(orderErrorText("nome muito longo (até 200 letras)"), GENERICO);
});

test("conta letras, não bytes nem unidades do JavaScript", () => {
  assert.equal(textTooLong(letras(200)), false);
  assert.equal(textTooLong(letras(201)), true);
  // 200 "ã" são 400 bytes e seguem valendo, como no servidor.
  assert.equal(textTooLong(letras(200, "ã")), false);
  assert.equal(textTooLong(letras(201, "ã")), true);
  // Emoji conta 1, como utf8.RuneCountInString; no .length do JavaScript seriam 400.
  assert.equal(textTooLong(letras(200, "😀")), false);
  assert.equal(textTooLong(letras(201, "😀")), true);
});

test("nome: 200 letras passa, 201 recebe o aviso no campo, medido como o servidor limpa", () => {
  const nome = (n) => `Ana ${letras(n - 4)}`;
  assert.equal(validateBuyer({ ...BUYER, name: nome(200) }).name, undefined);
  assert.equal(validateBuyer({ ...BUYER, name: nome(201) }).name, "Encurte o nome: até 200 letras");
  // Espaço nas pontas e repetido entre as palavras não conta: o servidor junta com um só.
  assert.equal(validateBuyer({ ...BUYER, name: `   Ana     ${letras(196)}   ` }).name, undefined);
  // Sem sobrenome, o aviso de sempre vem primeiro.
  assert.equal(validateBuyer({ ...BUYER, name: letras(300) }).name, "Digite nome e sobrenome");
});

test("e-mail: o tamanho vem antes do formato, como no servidor", () => {
  const email = (n) => `${letras(n - 12)}@exemplo.com`;
  assert.equal(email(200).length, 200);
  assert.equal(validateBuyer({ ...BUYER, email: email(200) }).email, undefined);
  assert.equal(validateBuyer({ ...BUYER, email: ` ${email(200)} ` }).email, undefined);
  assert.equal(validateBuyer({ ...BUYER, email: email(201) }).email, "Encurte o e-mail: até 200 letras");
  assert.equal(validateBuyer({ ...BUYER, email: letras(201) }).email, "Encurte o e-mail: até 200 letras");
  assert.equal(validateBuyer({ ...BUYER, email: "ana@" }).email, "E-mail incompleto");
});

test("endereço: cada campo tem o seu aviso, e vazio segue 'Falta'", () => {
  const campos = [
    ["street", "Encurte a rua: até 200 letras"],
    ["number", "Encurte o número: até 200 letras"],
    ["complement", "Encurte o complemento: até 200 letras"],
    ["district", "Encurte o bairro: até 200 letras"],
    ["city", "Encurte a cidade: até 200 letras"],
  ];
  assert.deepEqual(validateAddress(ADDRESS), {});
  for (const [campo, aviso] of campos) {
    assert.equal(validateAddress({ ...ADDRESS, [campo]: letras(200) })[campo], undefined, campo);
    assert.equal(validateAddress({ ...ADDRESS, [campo]: `  ${letras(200)}  ` })[campo], undefined, campo);
    assert.deepEqual(validateAddress({ ...ADDRESS, [campo]: letras(201) }), { [campo]: aviso }, campo);
  }
  assert.equal(validateAddress({ ...ADDRESS, street: " " }).street, "Falta a rua");
  assert.equal(validateAddress({ ...ADDRESS, complement: "" }).complement, undefined);
});

test("o aviso de cima leva ao campo, na ordem da tela, complemento entre número e bairro", () => {
  const longo = { ...ADDRESS, complement: letras(201), district: letras(201) };
  assert.deepEqual(addressProblem(longo, validateAddress(longo)), {
    field: "complement",
    notice: "Confira 2 campos. Comece pelo complemento.",
  });
  const so = { ...ADDRESS, complement: letras(201) };
  assert.deepEqual(addressProblem(so, validateAddress(so)), {
    field: "complement",
    notice: "Encurte o complemento: até 200 letras.",
  });
  const nome = { ...BUYER, name: `Ana ${letras(300)}` };
  assert.deepEqual(buyerProblem(nome, validateBuyer(nome)), {
    field: "name",
    notice: "Encurte o nome: até 200 letras.",
  });
});

test("o complemento mostra o aviso no checkout e no Cofre; nenhum campo corta o texto", () => {
  for (const f of ["components/checkout/CheckoutView.tsx", "components/account/CofreAccount.tsx"]) {
    const tela = ler(f);
    assert.match(
      tela,
      /name="complement"\s+value=\{address\.complement\}\s+onChange=\{\(v\) => setAddressField\("complement", v\)\}\s+error=\{addressErrors\.complement\}/,
      f,
    );
    assert.doesNotMatch(tela, /maxLength=\{200\}/, f);
  }
});
