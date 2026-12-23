import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import {
  LABEL_NAME_CUT_NOTICE,
  LABEL_NAME_MAX,
  addressCopy,
  addressLabel,
  labelName,
  labelNameCut,
} from "../src/orderAddress.ts";

// G916, lote 301: o nome na etiqueta vai com no máximo 50 letras (Correios, DestinatarioDTO.nome).
// Pedidos de exemplo, dados inventados.
const mail = {
  cep: "69301000",
  street: "Rua Exemplo",
  number: "100",
  complement: "",
  district: "Centro",
  city: "Boa Vista",
  state: "RR",
};
const order = (buyerName, recipient) => ({
  buyer: { name: buyerName, email: "ana@example.com", phone: "11999998888", cpf: "52998224725" },
  address: recipient === undefined ? mail : { ...mail, recipient },
  shipping: { serviceName: "PAC", company: "Correios" },
});
const pickup = (buyerName) => ({
  buyer: { name: buyerName, email: "ana@example.com", phone: "11999998888", cpf: "52998224725" },
  address: { cep: "", street: "", number: "", district: "", city: "", state: "" },
  shipping: { serviceID: -1, serviceName: "Retirar em mãos", company: "Goiânia" },
});
const letters = (s) => [...s].length;
const firstLine = (s) => s.split("\n")[0];

// 80 letras, 10 palavras. Cabem as 6 primeiras (48 letras); com a 7ª iria a 54.
const NAME_80 = "Maria Exemplo Aparecida Exemplar Silvana Pereira Teste Fictícia Sobrenome Lucena";
const NAME_80_CUT = "Maria Exemplo Aparecida Exemplar Silvana Pereira";

test("o limite é 50", () => {
  assert.equal(LABEL_NAME_MAX, 50);
});

test("nome de 80 corta na última palavra inteira que cabe", () => {
  assert.equal(letters(NAME_80), 80);
  assert.equal(labelName(NAME_80), NAME_80_CUT);
  assert.equal(letters(NAME_80_CUT), 48);
  assert.ok(NAME_80.startsWith(`${NAME_80_CUT} `));
});

test("com exatamente 50 letras o nome vai inteiro e não há aviso", () => {
  const n50 = "Ana Exemplo Aparecida da Silva Pereira Fictícia Bo";
  assert.equal(letters(n50), 50);
  assert.equal(labelName(n50), n50);
  assert.equal(labelNameCut(order("Ana Exemplo", n50)), false);
  assert.equal(firstLine(addressCopy(order("Ana Exemplo", n50))), n50);
});

test("com 51 letras corta a última palavra", () => {
  const n51 = "Ana Exemplo Aparecida da Silva Pereira Fictícia Bom";
  assert.equal(letters(n51), 51);
  assert.equal(labelName(n51), "Ana Exemplo Aparecida da Silva Pereira Fictícia");
  assert.equal(labelNameCut(order("Ana Exemplo", n51)), true);
});

test("1ª palavra sozinha com mais de 50 letras corta seco em 50", () => {
  const long = "A".repeat(60) + " Exemplo";
  assert.equal(labelName(long), "A".repeat(50));
  assert.equal(labelName("B".repeat(51)), "B".repeat(50));
});

test("acentos contam como uma letra, também quando chegam soltos (NFD)", () => {
  const accented = "Josééééééééééééééééééééééééééééééééééééééééééééééé"; // 50 letras
  assert.equal(letters(accented), 50);
  assert.equal(labelName(accented), accented);
  const nfd = accented.normalize("NFD");
  assert.ok(nfd.length > 50);
  assert.equal(labelName(nfd), accented);
  assert.equal(labelName(`${accented} Ávila`), accented);
  // Acento no corte seco: não sobra meio caractere.
  assert.equal(labelName("É".repeat(60)), "É".repeat(50));
});

test("letra fora do plano básico (emoji) conta uma, não duas", () => {
  const w1 = "😀".repeat(30);
  const w2 = "B".repeat(15);
  assert.equal(labelName(`${w1} ${w2} ${"C".repeat(10)}`), `${w1} ${w2}`);
  assert.equal(letters(labelName("😀".repeat(60))), 50);
});

test("espaços duplos viram um e não sobra espaço nas pontas", () => {
  assert.equal(labelName("  Maria   Exemplo  "), "Maria Exemplo");
  const spaced = NAME_80.replace(/ /g, "   ");
  assert.equal(labelName(spaced), NAME_80_CUT);
  const cut = labelName(`${"x".repeat(45)}    yyyyyyyy`);
  assert.equal(cut, "x".repeat(45));
  assert.ok(!cut.endsWith(" "));
  for (const name of [NAME_80, spaced, ` ${NAME_80} `, "A".repeat(49) + "  B"]) {
    const out = labelName(name);
    assert.equal(out, out.trim());
    assert.ok(!out.includes("  "));
    assert.ok(letters(out) <= 50);
  }
});

test("espaço repetido que some não conta como corte", () => {
  assert.equal(labelNameCut(order("Ana   Exemplo   ")), false);
  assert.equal(firstLine(addressCopy(order("Ana   Exemplo   "))), "Ana Exemplo");
});

test("o corte vale para quem recebe e, sem ele, para quem compra", () => {
  const withRecipient = order("Ana Exemplo", NAME_80);
  assert.equal(firstLine(addressCopy(withRecipient)), NAME_80_CUT);
  assert.equal(labelNameCut(withRecipient), true);

  const buyerOnly = order(NAME_80);
  assert.equal(firstLine(addressCopy(buyerOnly)), NAME_80_CUT);
  assert.equal(labelNameCut(buyerOnly), true);

  // Quem recebe curto: nada corta, mesmo com quem compra longo.
  const shortRecipient = order(NAME_80, "Maria Exemplo");
  assert.equal(firstLine(addressCopy(shortRecipient)), "Maria Exemplo");
  assert.equal(labelNameCut(shortRecipient), false);
});

test("só o nome muda no texto copiado; a tela mostra o nome inteiro", () => {
  const o = order("Ana Exemplo", NAME_80);
  const copied = addressCopy(o).split("\n");
  const shown = addressLabel(o).split("\n");
  assert.equal(shown[0], NAME_80);
  assert.deepEqual(copied.slice(1), shown.slice(1));
  assert.equal(addressCopy(order("Ana Exemplo")), addressLabel(order("Ana Exemplo")));
});

test("retirada não tem etiqueta: nada corta e não há aviso", () => {
  assert.equal(labelNameCut(pickup(NAME_80)), false);
  assert.equal(firstLine(addressCopy(pickup(NAME_80))), NAME_80);
});

test("o pedido aberto copia addressCopy e mostra o aviso só quando corta", () => {
  const page = readFileSync(new URL("../src/components/PedidosPage.tsx", import.meta.url), "utf8");
  assert.match(page, /onClick=\{\(\) => copy\(addressCopy\(order\)\)\}/);
  assert.doesNotMatch(page, /copy\(addressLabel\(/);
  const uses = page.match(/LABEL_NAME_CUT_NOTICE/g) ?? [];
  assert.equal(uses.length, 2); // o import e a caixa
  assert.match(page, /\{labelNameCut\(order\) && \(\s*<p className="[^"]*">\{LABEL_NAME_CUT_NOTICE\}<\/p>\s*\)\}/);
  assert.equal(LABEL_NAME_CUT_NOTICE, "Nome com mais de 50 letras: na etiqueta vai cortado.");
});
