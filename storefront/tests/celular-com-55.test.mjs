import "./hooks.mjs";
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

const { digits, maskPhone, validateBuyer } = await import("../lib/checkout.ts");

/** Número por número, como na tela: o texto do campo mais a tecla. */
const digita = (teclas, campo = "") => [...teclas].reduce((v, t) => maskPhone(v + t, v), campo);
const apaga = (campo) => maskPhone(campo.slice(0, -1), campo);
const erro = (phone) =>
  validateBuyer({ name: "Ana Souza", email: "ana@example.com", cpf: "529.982.247-25", phone }).phone;

test("da conta ou colado: o 55 do país sai, com ou sem +", () => {
  for (const [entra, fica] of [
    ["5562999998888", "(62) 99999-8888"],
    ["+5562999998888", "(62) 99999-8888"],
    ["+55 (62) 99999-8888", "(62) 99999-8888"],
    [" +55 62 99999 8888 ", "(62) 99999-8888"],
    ["(62) 99999-8888", "(62) 99999-8888"],
    ["62999998888", "(62) 99999-8888"],
    // fixo com 55, e fixo só com DDD
    ["556233334444", "(62) 3333-4444"],
    ["+55 62 3333-4444", "(62) 3333-4444"],
    ["6233334444", "(62) 3333-4444"],
    // celular guardado sem o 9, como em contas antigas do WhatsApp
    ["556299998888", "(62) 9999-8888"],
    ["", ""],
  ]) {
    assert.equal(maskPhone(entra), fica, entra);
    assert.equal(maskPhone(entra, "(11) 9"), fica, `${entra} por cima do que estava`);
    if (fica) assert.equal(erro(fica), undefined, fica);
  }
});

test("DDD de 91 a 99 com 55: celular e fixo, colado, digitado com + e sem", () => {
  for (let ddd = 91; ddd <= 99; ddd++) {
    const cel = `(${ddd}) 99123-4567`;
    const fixo = `(${ddd}) 3345-6789`;
    assert.equal(maskPhone(`55${digits(cel)}`), cel);
    assert.equal(maskPhone(`+55 ${cel}`), cel);
    assert.equal(digita(`+55${digits(cel)}`), cel);
    assert.equal(digita(`55${digits(cel)}`), cel);
    assert.equal(maskPhone(`55${digits(fixo)}`), fixo);
    assert.equal(digita(`+55${digits(fixo)}`), fixo);
  }
});

test("digitando +55, o país fica à vista até o número terminar, e nada some no meio", () => {
  let v = "";
  const passos = [..."+5562999998888"].map((t) => (v = maskPhone(v + t, v)));
  assert.deepEqual(passos, [
    "+", "+5", "+55", "+55 6", "+55 62", "+55 (62) 9", "+55 (62) 99", "+55 (62) 999", "+55 (62) 9999",
    "+55 (62) 9999-9", "+55 (62) 9999-98", "+55 (62) 9999-988", "+55 (62) 9999-9888", "(62) 99999-8888",
  ]);
  for (const teclas of ["+5562999998888", "5562999998888", "62999998888", "+556233334444", "556233334444"]) {
    let campo = "";
    let lido = "";
    for (const t of teclas) {
      campo = maskPhone(campo + t, campo);
      lido += /\d/.test(t) ? t : "";
      assert.ok([lido, lido.slice(2)].includes(digits(campo)), `${teclas}: ${campo}`);
    }
    assert.equal(erro(campo), undefined, campo);
  }
  // apagar volta um número de cada vez
  assert.equal(apaga("+55 (62) 9"), "+55 62");
  assert.equal(apaga("+55 6"), "+55");
});

test("DDD 55 de verdade, com e sem +55, celular e fixo", () => {
  for (const [entra, fica] of [
    ["55999998888", "(55) 99999-8888"],
    ["(55) 99999-8888", "(55) 99999-8888"],
    ["+55 55 99999-8888", "(55) 99999-8888"],
    ["5555999998888", "(55) 99999-8888"],
    ["5532221111", "(55) 3222-1111"],
    ["+55 55 3222-1111", "(55) 3222-1111"],
    ["555532221111", "(55) 3222-1111"],
  ]) {
    assert.equal(maskPhone(entra), fica, entra);
    assert.equal(digita(entra.replace(/[^\d+]/g, "")), fica, `${entra} digitado`);
    assert.equal(erro(fica), undefined);
  }
});

test("DDD 55 com um número a mais: o campo mostra, pede para conferir e apagar resolve", () => {
  for (const certo of ["(55) 99999-8888", "(55) 99345-6789", "(55) 99123-4567", "(55) 98222-1111"]) {
    for (let n = 0; n <= 9; n++) {
      const amais = digita(String(n), certo);
      assert.equal(digits(amais), digits(certo) + n, "nada some nem troca");
      assert.equal(erro(amais), "Confira o celular");
      assert.equal(apaga(amais), certo);
    }
  }
  const fixo = digita("7", "(55) 3222-1111");
  assert.equal(erro(fixo), "Confira o celular");
  assert.equal(apaga(fixo), "(55) 3222-1111");
});

test("com 11 números o terceiro é 9: o cortado que o navegador guardou pede para conferir", () => {
  for (const cortado of ["(55) 62999-9988", "(55) 11988-8877", "55629999988"]) {
    assert.equal(erro(maskPhone(cortado)), "Confira o celular", cortado);
  }
  for (const certo of ["(62) 99999-8888", "(62) 3333-4444", "(62) 9999-8888"]) {
    assert.equal(erro(certo), undefined, certo);
  }
  for (const curto of ["", "+55", "(62) 9999-888"]) {
    assert.equal(erro(curto), "Celular com DDD", curto);
  }
  assert.equal(erro("+55 (62) 9999-9888"), "Confira o celular", "digitação parada no meio");
});

test("a tela usa a mesma regra na conta e no campo, com o que estava escrito antes", () => {
  const tela = readFileSync(new URL("../components/checkout/CheckoutView.tsx", import.meta.url), "utf8");
  assert.ok(tela.includes("maskPhone(user.whatsapp)"));
  assert.ok(tela.includes("maskPhone(v, buyer.phone)"));
});
