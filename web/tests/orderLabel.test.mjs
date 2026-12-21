import assert from "node:assert/strict";
import { readdirSync, readFileSync } from "node:fs";
import { test } from "node:test";
import { labelFields } from "../src/orderAddress.ts";

// Lote 262 (G825): o bloco Etiqueta do pedido aberto. Pedido de exemplo (dados inventados).
const CPF = "52998224725";
const order = (o = {}) => ({
  buyer: { name: "Ana Exemplo", email: "ana@example.com", phone: "62999990000", cpf: CPF },
  address: {
    cep: "74000000",
    street: "Rua Teste",
    number: "1",
    complement: "Apto 52, Bloco B",
    district: "Centro",
    city: "Anápolis",
    state: "GO",
    ...o.address,
  },
  shipping: { serviceID: 1, serviceName: "PAC", company: "Correios", priceBRL: 0, deliveryDays: 7, ...o.shipping },
});
const byKey = (o) => Object.fromEntries(labelFields(o).map((f) => [f.key, f]));
const read = (path) => readFileSync(new URL(path, import.meta.url), "utf8");
const page = read("../src/components/PedidosPage.tsx");
const list = page.slice(page.indexOf("function LabelList"), page.indexOf("function TrackingCopy"));

test("os 10 campos vêm na ordem do formulário do Melhor Envio", () => {
  assert.deepEqual(
    labelFields(order()).map((f) => f.label),
    ["CEP", "Nome", "Telefone", "E-mail", "CPF", "Rua", "Número", "Complem.", "Bairro", "Cidade"],
  );
});

// Um teste por botão: o que a linha mostra e o que o botão copia (só o valor, sem rótulo).
const buttons = [
  ["CEP", "cep", "74000-000", "74000000"],
  ["Nome", "name", "Ana Exemplo", "Ana Exemplo"],
  ["Telefone", "phone", "(62) 99999-0000", "62999990000"],
  ["CPF", "cpf", "529.982.247-25", CPF],
  ["Rua", "street", "Rua Teste", "Rua Teste"],
  ["Número", "number", "1", "1"],
  ["Complemento", "complement", "Apto 52, Bloco B", "Apto 52, Bloco B"],
  ["Bairro", "district", "Centro", "Centro"],
  ["Cidade", "city", "Anápolis", "Anápolis"],
];
for (const [name, key, shown, copied] of buttons) {
  test(`botão Copiar ${name}: copia ${JSON.stringify(key === "cpf" ? "só os dígitos" : copied)}`, () => {
    const f = byKey(order())[key];
    assert.equal(f.name, name);
    assert.equal(f.shown, shown);
    assert.equal(f.copy, copied);
  });
}

test("CEP, telefone e CPF copiam só dígitos mesmo se vierem com ponto e hífen", () => {
  const f = byKey({ ...order(), buyer: { ...order().buyer, phone: "(62) 99999-0000", cpf: "529.982.247-25" }, address: { ...order().address, cep: "74000-000" } });
  assert.equal(f.cep.copy, "74000000");
  assert.equal(f.phone.copy, "62999990000");
  assert.equal(f.cpf.copy, CPF);
});

test("Cidade copia sem a UF; a UF aparece só em cinza", () => {
  const f = byKey(order()).city;
  assert.equal(f.copy, "Anápolis");
  assert.equal(f.after, " - GO");
  assert.match(list, /\{f\.after && <span className="text-slate-500">\{f\.after\}<\/span>\}/);
});

test("Complemento vazio e E-mail ficam sem botão", () => {
  for (const complement of ["", "   ", undefined]) {
    const f = byKey(order({ address: { complement } })).complement;
    assert.equal(f.shown, "");
    assert.equal(f.copy, "", String(complement));
  }
  assert.equal(byKey(order()).email.shown, "ana@example.com");
  assert.equal(byKey(order()).email.copy, "");
  // Sem valor para copiar, a linha não tem botão; mostra "vazio".
  assert.match(list, /\{f\.copy \? \(\s*<Button/);
  assert.match(list, /\{f\.shown \|\| "vazio"\}/);
});

test("presente: nome de quem recebe e, embaixo do CPF, de quem comprou", () => {
  const f = byKey(order({ address: { recipient: "Maria Exemplo" } }));
  assert.equal(f.name.copy, "Maria Exemplo");
  assert.equal(f.cpf.copy, CPF);
  assert.equal(f.cpf.note, "de quem comprou");
  assert.equal(byKey(order()).cpf.note, undefined);
});

test("retirada e pedido juntado não têm etiqueta: a tela fica como hoje", () => {
  assert.equal(labelFields(order({ shipping: { serviceID: -1 }, address: { cep: "" } })), null);
  assert.equal(labelFields(order({ shipping: { serviceID: -1 } })), null);
  assert.equal(labelFields(order({ shipping: { serviceID: -2 } })), null);
  assert.equal(labelFields(order({ address: { cep: "" } })), null);
  // Tudo o que some ou troca depende de haver etiqueta, e só a partir de lg.
  assert.match(page, /const label = labelFields\(order\);/);
  assert.match(page, /<span className=\{cn\(label && "lg:hidden"\)\}>Endereço<\/span>/);
  assert.match(page, /\{label && <span className="hidden lg:inline">Melhor Envio<\/span>\}/);
  // Só o bloco de pacotes se chama Etiqueta: o bloco campo a campo não repete o título.
  assert.doesNotMatch(page, /lg:inline">Etiqueta</);
  assert.equal(page.match(/>Etiqueta</g).length, 1);
  assert.match(page, /"whitespace-pre-line text-sm text-slate-200", label && "lg:hidden"/);
  assert.match(page, /\{label && <LabelList fields=\{label\} \/>\}/);
  assert.match(list, /<div className="hidden space-y-2 lg:block">/);
});

test("o CPF de Contato some só a partir de 1024 e só com a etiqueta", () => {
  assert.match(page, /<div className=\{cn\("text-\[11px\] text-slate-500", label && "lg:hidden"\)\}>CPF \{cpfLabel\(order\.buyer\.cpf\)\}<\/div>/);
});

test("Copiar endereço continua igual e o visto fica só na linha copiada", () => {
  assert.match(page, /onClick=\{\(\) => copy\(addressLabel\(order\)\)\}>\s*<Copy className="h-3 w-3" \/> \{copied \? "Copiado" : "Copiar endereço"\}/);
  assert.match(list, /onClick=\{\(\) => void copy\(f\.copy, f\.key\)\}/);
  assert.match(list, /\{copiedKey === f\.key \? <Check className="h-3\.5 w-3\.5 text-emerald-400" \/> : <Copy/);
  const hook = read("../src/useCopy.ts");
  assert.match(hook, /setTimeout\(\(\) => setCopiedKey\(null\), 1500\)/);
  assert.match(hook, /copied: copiedKey === ""/);
});

test("o CPF nunca vai para log, console, título, URL, medição nem para o aviso de leitor de tela", () => {
  // O aviso diz o campo, nunca o valor.
  assert.match(list, /\{copiedField \? `\$\{copiedField\.name\} copiado` : ""\}/);
  assert.doesNotMatch(list, /aria-live[^>]*>[^<]*\{[^}]*copy\b/);
  for (const src of [list, read("../src/useCopy.ts"), read("../src/orderAddress.ts")]) {
    assert.doesNotMatch(src, /console\.|document\.title|sendBeacon|localStorage|sessionStorage|history\.|location\.|fetch\(/);
  }
  // Nenhum arquivo do painel escreve título de aba, e nenhuma URL leva o CPF.
  const dir = new URL("../src/", import.meta.url);
  const files = readdirSync(dir, { recursive: true }).filter((f) => /\.(ts|tsx)$/.test(f));
  for (const f of files) {
    const src = readFileSync(new URL(f, dir), "utf8");
    assert.doesNotMatch(src, /document\.title/, f);
    assert.doesNotMatch(src, /console\.[a-z]+\([^)]*cpf/i, f);
    assert.doesNotMatch(src, /(href|URLSearchParams|params\.set)[^\n]*cpf/i, f);
  }
});
