// Lote 217: no celular, o botão do checkout diz o que falta no endereço (G656), e o aviso rosa
// refaz a conta quando o CEP preenche a rua (G685).
import "./hooks.mjs";
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const { addressForCEP, cepHandler } = await import("../lib/checkout-address.ts");
const { addressProblem, missingLabel } = await import("../lib/checkout-problems.ts");
const { validateAddress } = await import("../lib/checkout.ts");

const FULL = {
  ...addressForCEP("01310-100"),
  street: "Avenida Paulista",
  number: "120",
  district: "Bela Vista",
  city: "São Paulo",
  state: "SP",
};
const label = (over) => missingLabel(validateAddress({ ...FULL, ...over }));

test("um campo só: o botão diz qual, e o leitor de tela diz para onde vai", () => {
  const cases = {
    street: ["FALTA A RUA", "Falta a rua. Ir para o campo"],
    number: ["FALTA O NUMERO", "Falta o número. Ir para o campo"],
    district: ["FALTA O BAIRRO", "Falta o bairro. Ir para o campo"],
    city: ["FALTA A CIDADE", "Falta a cidade. Ir para o campo"],
    state: ["FALTA O ESTADO", "Falta o estado. Ir para o campo"],
  };
  for (const [field, [text, spoken]] of Object.entries(cases)) {
    const found = label({ [field]: "" });
    assert.equal(found.lines.join(" "), text);
    assert.equal(found.spoken, spoken);
    assert.ok(/^[A-Z0-9 ]+$/.test(text), "a fonte pixel não leva acento");
  }
});

test("dois ou mais: o botão diz quantos", () => {
  const two = label({ number: "", district: "" });
  assert.deepEqual(two, { lines: ["FALTAM", "2 CAMPOS"], spoken: "Faltam 2 campos. Ir para o primeiro" });
  assert.deepEqual(label({ street: "", number: "", district: "" }).lines, ["FALTAM", "3 CAMPOS"]);
  assert.deepEqual(missingLabel(validateAddress(addressForCEP("01310-100"))).lines, ["FALTAM", "5 CAMPOS"]);
});

test("nada a dizer: endereço completo, casa sem número e CEP errado", () => {
  assert.equal(label({}), null);
  assert.equal(label({ number: "S/N" }), null);
  assert.equal(label({ number: "1" }), null, "some no primeiro caractere");
  assert.equal(label({ complement: "" }), null, "o complemento não é obrigatório");
  assert.equal(label({ cep: "01310", number: "" }), null, "quem fala do CEP é o aviso");
  assert.equal(label({ cep: "" }), null);
  assert.notEqual(label({ number: "  " }), null, "só espaço não é número");
});

test("o botão conta igual ao aviso do toque, em toda combinação", () => {
  const fields = ["street", "number", "district", "city", "state"];
  for (let mask = 0; mask < 32; mask++) {
    const address = { ...FULL };
    fields.forEach((f, i) => {
      if (mask & (1 << i)) {
        address[f] = "";
      }
    });
    const errors = validateAddress(address);
    const button = missingLabel(errors);
    const notice = addressProblem(address, errors)?.notice ?? null;
    const count = (text) => (text === null ? "0" : (text.match(/\d+/)?.[0] ?? "1"));
    assert.equal(count(button && button.lines.join(" ")), count(notice), `${mask}`);
    assert.equal(button === null, notice === null);
  }
});

test("rede lenta: o CEP preenche a rua e o aviso passa a contar só o que sobrou", async () => {
  const noticeOf = (a) => addressProblem(a, validateAddress(a))?.notice ?? null;
  const screen = (found) => {
    const s = { address: addressForCEP("") };
    const lookup = () => new Promise((resolve) => (s.answer = () => resolve(found)));
    s.type = cepHandler(
      lookup,
      (change) => (s.address = change(s.address)),
      () => {},
    );
    return s;
  };
  const street = { street: "Avenida Paulista", district: "Bela Vista", city: "São Paulo", state: "SP" };
  const s = screen(street);
  const done = s.type("01310-100");
  assert.equal(noticeOf(s.address), "Faltam 5 campos. Comece pela rua.");
  s.answer();
  await done;
  assert.equal(noticeOf(s.address), "Falta o número.");

  // Quem digitou o número enquanto a busca corria não deve mais nada.
  const typed = screen(street);
  const filled = typed.type("01310-100");
  typed.address = { ...typed.address, number: "120" };
  typed.answer();
  await filled;
  assert.equal(noticeOf(typed.address), null);
});

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const view = readFileSync(path.join(root, "components/checkout/CheckoutView.tsx"), "utf8");

test("só na entrega a domicílio escolhida, com o frete calculado e a busca do CEP terminada", () => {
  assert.match(
    view,
    /step === STEP_DELIVERY && mode === "ship" && chosen && !quoting && cepStatus\.state === "done"\s*\? missingLabel\(deliveryErrors\(\)\)\s*: null/,
  );
});

test("só o botão da barra do celular muda; o do computador segue CONTINUAR", () => {
  assert.equal(view.match(/missing\.lines\[0\]/g).length, 1);
  assert.equal(view.match(/aria-label=\{missing\?\.spoken\}/g).length, 1);
  const bar = view.indexOf("barra-fixa barra-checkout");
  assert.ok(bar > 0 && view.indexOf("missing.lines[0]") > bar);
  assert.match(
    view.slice(bar),
    /: missing \? \([\s\S]*?\{missing\.lines\[0\]\}[\s\S]*?\{missing\.lines\[1\]\}[\s\S]*?\) : \(\s*"CONTINUAR"\s*\)\}/,
    "com algo faltando, a barra mostra as duas linhas no lugar do CONTINUAR",
  );
  assert.equal(
    view.match(/<span className="block max-\[359px\]:inline">\{missing\.lines\[[01]\]\}<\/span>/g)?.length,
    2,
    "abaixo de 360 px as duas linhas viram uma, para caber ao lado do total",
  );
  assert.match(view, /: "CONTINUAR";/, "o texto do botão do computador");
  assert.ok(!/const actionLabel[^;]*missing/.test(view));
});

test("o campo Número dá o exemplo, com o S/N", () => {
  assert.match(view, /name="number"[^/]*placeholder="ex\. 120 ou S\/N"/);
});

test("o aviso do endereço refaz a conta com a função do toque, e só ele", () => {
  assert.match(view, /setAddressNotice\(at === STEP_DELIVERY && mode === "ship" && chosen \? p\.notice : null\);/);
  assert.match(
    view,
    /if \(notice !== null && notice === addressNotice\) \{\s*const now = deliveryProblem\(deliveryErrors\(\)\)\?\.notice \?\? null;\s*if \(now !== notice\) \{\s*setNotice\(now\);\s*setAddressNotice\(now\);/,
  );
});
