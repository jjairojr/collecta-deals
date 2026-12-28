import "./hooks.mjs";
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

// Lote 201: a tela do CEP recusado, quando a cotação volta sem nenhuma transportadora.
const { addressForCEP, CHECK_CEP, cepHandler, cepRefused, isCityCEP, noCarrierNotice, shippingChangedNotice } = await import("../lib/checkout-address.ts");
const view = readFileSync(new URL("../components/checkout/CheckoutView.tsx", import.meta.url), "utf8");
const help = readFileSync(new URL("../components/checkout/NoCarrierHelp.tsx", import.meta.url), "utf8");

test("G652: a mensagem e o aviso do CONTINUAR dizem a mesma ação", () => {
  assert.equal(CHECK_CEP, "Confira os 8 números e digite de novo.");
  assert.equal(noCarrierNotice("00000123"), "Não achamos frete para esse CEP. Confira os 8 números e digite de novo.");
  assert.match(view, /Não achamos frete para o CEP <strong className="whitespace-nowrap">\{address\.cep\}<\/strong>\./);
  assert.match(view, /\{ field: "cep", notice: noCarrierNotice\(cepDigits\) \}/);
  // G1204: a frase cinza mora no NoCarrierHelp; no CEP com erro ela é a mesma de antes.
  assert.match(view, /<NoCarrierHelp cep=\{cepDigits\} hasPickup=\{Boolean\(pickupOption\)\} \/>/);
  assert.match(
    help,
    /Se o CEP estiver certo,\{" "\}\s*\{hasPickup \? "retire na loja em Goiânia ou fale com a gente\." : "fale com a gente\."\}/,
  );
  assert.ok(!/Confira se ele está certo|Se estiver,|CEP não existe/.test(view + help));
});

test("G651: só a cotação terminada, sem erro e sem transportadora é recusa", () => {
  const q = (over) => cepRefused({ hasCEP: true, quoting: false, failed: false, carriers: [], ...over });
  assert.equal(q(), true, "recusado");
  assert.equal(q({ failed: true }), false, "transportadora fora do ar");
  assert.equal(q({ failed: false, quoting: true }), false, "TENTAR DE NOVO, cotando");
  assert.equal(q({ hasCEP: false, carriers: null }), false, "sem CEP");
  assert.equal(q({ hasCEP: false }), false, "CEP pela metade");
  assert.equal(q({ quoting: true, carriers: null }), false, "cotando");
  assert.equal(q({ carriers: [{ serviceID: 1 }] }), false, "com opções");
});

test("G651: recusado, o endereço some e o CONTINUAR só fala do CEP", () => {
  assert.match(view, /const noCarrier = cepRefused\(\{ hasCEP, quoting, failed: quoteError, carriers \}\);/);
  const block = view.indexOf('{hasCEP && mode === "ship" && !noCarrier && (');
  const title = view.indexOf("ENDERECO DE ENTREGA");
  assert.ok(block > 0 && title - block < 200, "o bloco do endereço é o que some");
  // Sem frete escolhido só o CEP é cobrado, e a recusa vem antes de qualquer outro aviso.
  assert.match(view, /return chosen \? errors : \{\};/);
  assert.match(view, /const deliveryProblem = [^\n]+\n\s+if \(!errors\.cep && noCarrier\) \{\s+return \{ field: "cep"/);
});

const BASE = {
  "01310100": { street: "Avenida Paulista", district: "Bela Vista", city: "São Paulo", state: "SP" },
  "76150000": { street: "", district: "", city: "Mossâmedes", state: "GO" },
};
function screen() {
  const s = { address: addressForCEP("") };
  s.type = cepHandler(
    async (cep) => BASE[cep] ?? null,
    (change) => {
      // O React pode rodar a mudança duas vezes: o resultado tem de ser o mesmo.
      change(s.address);
      s.address = change(s.address);
    },
    () => {},
  );
  return s;
}

test("G651: recusado e de volta ao CEP certo, a rua e o número digitados voltam", async () => {
  const s = screen();
  await s.type("01310-100");
  const written = { ...s.address, street: "Av. Paulista, fundos", number: "1000", complement: "apto 12" };
  s.address = written;
  await s.type("01310-10");
  await s.type("00000-123");
  assert.deepEqual(s.address, addressForCEP("00000-123"), "nada do endereço vai com o CEP recusado");
  await s.type("00000-124");
  await s.type("01310-100");
  assert.deepEqual(s.address, written);
});

test("G651: errar duas vezes o mesmo CEP também devolve a rua e o número", async () => {
  const s = screen();
  await s.type("00000-123");
  await s.type("01310-100");
  const written = { ...s.address, street: "Av. Paulista, fundos", number: "1000" };
  s.address = written;
  await s.type("00000-123");
  assert.equal(s.address.number, "");
  await s.type("01310-100");
  assert.deepEqual(s.address, written);
});

test("G651: rua escrita à mão, sem número, também volta; número apagado não ressuscita", async () => {
  const s = screen();
  await s.type("76150-000");
  s.address = { ...s.address, street: "Rua das Flores", number: "7" };
  await s.type("00000-123");
  await s.type("76150-000");
  assert.equal(s.address.street, "Rua das Flores");
  s.address = { ...s.address, number: "" };
  await s.type("00000-123");
  await s.type("76150-000");
  assert.equal(s.address.street, "Rua das Flores");
  assert.equal(s.address.number, "");
});

test("G651: corrigido para um CEP diferente, o endereço do antigo não vai junto", async () => {
  const s = screen();
  await s.type("01310-100");
  s.address = { ...s.address, number: "1000", complement: "apto 12" };
  await s.type("00000-123");
  await s.type("76150-000");
  assert.deepEqual(s.address, { ...addressForCEP("76150-000"), city: "Mossâmedes", state: "GO" });
});

test("G654: recusado só ao fechar o pedido, o aviso é o do CEP", () => {
  assert.equal(shippingChangedNotice(false, 0, "00000123"), noCarrierNotice("00000123"));
  assert.equal(shippingChangedNotice(false, 3, "00000123"), "O valor do frete mudou. Escolha de novo a forma de envio.");
  assert.equal(shippingChangedNotice(true, 0, "00000123"), "Não conseguimos cotar o frete agora. Tente de novo em instantes.");
  const block = view.match(/data\.error === "shipping_changed"[\s\S]*?\} else if/)[0];
  assert.match(block, /const found = cheapestFirst\(carriersOf\(data\.services\)\);\s+setCarriers\(failed \? \[\] : found\);/);
  assert.match(block, /setNotice\(shippingChangedNotice\(failed, found\.length, cepDigits\)\);/);
});

test("G658: CEP recusado terminado em 000 pede o CEP da rua", () => {
  assert.ok(isCityCEP("13560-000") && isCityCEP("13560000"));
  for (const cep of ["13560-001", "00000-123", "13560-00", "1356000", ""]) {
    assert.equal(isCityCEP(cep), false, cep);
  }
  const street = "Não achamos frete para esse CEP. Use o CEP da sua rua.";
  assert.equal(noCarrierNotice("13560-000"), street);
  assert.equal(shippingChangedNotice(false, 0, "13560000"), street);
  assert.equal(shippingChangedNotice(false, 2, "98700000"), "O valor do frete mudou. Escolha de novo a forma de envio.");
  assert.equal(shippingChangedNotice(true, 0, "13560000"), "Não conseguimos cotar o frete agora. Tente de novo em instantes.");
  assert.match(
    view,
    /\{isCityCEP\(cepDigits\) \? `Parece ser o CEP geral da cidade\. \$\{USE_STREET_CEP\}` : CHECK_CEP\}/,
  );
  // Quem cota nunca vê isto: o final 000 só é olhado depois da recusa, e não barra a cotação.
  assert.equal(view.split("isCityCEP(").length - 1, 1);
  assert.ok(view.indexOf("isCityCEP(") > view.indexOf(") : quoteError ? ("), "dentro do ramo da recusa");
});
