import "./hooks.mjs";
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

// G1170 (QA, ACEITE #626): o rascunho do checkout na aba (sessionStorage) guardava o CPF inteiro.
// Agora o CPF não fica na aba, nem inteiro nem os 6 primeiros dígitos. O campo volta vazio, a volta
// abre nos Dados, o rascunho antigo com CPF é lido sem erro e regravado sem ele, e o pedido continua
// indo com o CPF digitado, que só existe na tela.

const resume = await import("../lib/checkout-resume.ts");
const view = readFileSync(new URL("../components/checkout/CheckoutView.tsx", import.meta.url), "utf8");

const NOW = 1_800_000_000_000;
const MIN = 60 * 1000;

// CPF de mentira, de exemplo, com dígitos que não se repetem no resto do rascunho.
const CPF = "123.456.789-09";
const FULL = "12345678909";
const FIRST6 = "123456";

const draft = {
  v: 1,
  lines: [{ sku: "carta-a", qty: 1 }],
  buyer: { name: "Pessoa Teste", email: "teste@exemplo.invalid", phone: "(11) 90000-0000", cpf: CPF },
  mode: "ship",
  address: {
    cep: "01001000",
    street: "Rua Teste",
    number: "1",
    complement: "",
    district: "Centro",
    city: "Cidade",
    state: "SP",
    recipient: "",
  },
  serviceID: 3,
  joinOrder: "",
};

function fakeStorage({ failSet = false } = {}) {
  const data = new Map();
  const log = [];
  return {
    data,
    log,
    getItem: (k) => (data.has(k) ? data.get(k) : null),
    setItem: (k, v) => {
      if (failSet) {
        throw new Error("cheio");
      }
      log.push(["set", k]);
      data.set(k, String(v));
    },
    removeItem: (k) => {
      log.push(["remove", k]);
      data.delete(k);
    },
  };
}

// O que a aba guarda, sem pontos, traços nem espaços: pega o CPF em qualquer formato.
const onlyDigits = (s) => [...s.data.values()].join("\n").replace(/\D/g, "");
const everything = (s) => [...s.data.values()].join("\n");

test("preencheu os Dados e foi à Revisão: a aba fica sem os 11 dígitos e sem os 6 primeiros", () => {
  const s = fakeStorage();
  // O checkout grava ao mudar de passo: Dados (2), Pagamento (3) e Revisão (4).
  for (const step of [2, 3, 4]) {
    resume.saveResume(draft, step, "pix", NOW, s);
    assert.equal(s.data.size, 1);
    assert.ok(!onlyDigits(s).includes(FULL), `passo ${step}: CPF inteiro na aba`);
    assert.ok(!everything(s).includes(FIRST6), `passo ${step}: 6 primeiros dígitos na aba`);
    assert.ok(!everything(s).includes("123.456"), `passo ${step}: 6 primeiros com máscara na aba`);
  }
  // O resto dos Dados continua voltando.
  const saved = JSON.parse(s.data.get(resume.RESUME_KEY));
  assert.equal(saved.buyer.cpf, "");
  assert.equal(saved.buyer.name, "Pessoa Teste");
  assert.equal(saved.buyer.email, "teste@exemplo.invalid");
  assert.equal(saved.buyer.phone, "(11) 90000-0000");
  assert.equal(saved.reached, 4);
});

test("no cartão também: nada do CPF na aba", () => {
  const s = fakeStorage();
  resume.saveResume({ ...draft, buyer: { ...draft.buyer, cpf: FULL } }, 4, "card", NOW, s);
  assert.ok(!onlyDigits(s).includes(FULL));
  assert.ok(!everything(s).includes(FIRST6));
});

test("ao recarregar, o campo CPF volta vazio e a volta abre nos Dados", () => {
  const s = fakeStorage();
  resume.saveResume(draft, 4, "pix", NOW, s);
  const back = resume.loadResume(NOW + MIN, s);
  assert.equal(back.draft.buyer.cpf, "");
  assert.equal(back.draft.buyer.name, "Pessoa Teste");
  assert.equal(resume.resumeWorthIt(back), true);
  // Da Revisão ou do Pagamento, volta nos Dados, para digitar o CPF antes de pagar.
  assert.equal(resume.resumeOpens(back), 2);
  assert.equal(resume.resumeOpens({ ...back, reached: 3 }), 2);
  // Quem parou antes dos Dados volta onde parou.
  assert.equal(resume.resumeOpens({ ...back, reached: 1 }), 1);
  assert.equal(resume.resumeOpens({ ...back, reached: 2 }), 2);
  // O CheckoutView usa esse passo, não o resumeStep direto.
  assert.match(view, /const opens = resumeOpens\(saved\);/);
  assert.doesNotMatch(view, /resumeStep\(saved\.reached\)/);
});

test("rascunho antigo com o CPF inteiro: lido sem erro e regravado sem ele, com a mesma hora", () => {
  const s = fakeStorage();
  // O formato que a main gravava até aqui.
  const old = JSON.stringify({ ...draft, reached: 4, payment: "pix", savedAt: NOW });
  s.data.set(resume.RESUME_KEY, old);
  assert.ok(onlyDigits(s).includes(FULL));
  let back;
  assert.doesNotThrow(() => {
    back = resume.loadResume(NOW + MIN, s);
  });
  assert.equal(back.draft.buyer.cpf, "");
  assert.equal(back.reached, 4);
  assert.equal(back.savedAt, NOW);
  assert.ok(!onlyDigits(s).includes(FULL));
  assert.ok(!everything(s).includes(FIRST6));
  assert.equal(JSON.parse(s.data.get(resume.RESUME_KEY)).savedAt, NOW);
  // Lido de novo, já limpo, não regrava.
  const writes = s.log.length;
  resume.loadResume(NOW + 2 * MIN, s);
  assert.equal(s.log.length, writes);
});

test("rascunho antigo com CPF e a aba sem conseguir gravar: a chave é apagada", () => {
  const s = fakeStorage({ failSet: true });
  s.data.set(resume.RESUME_KEY, JSON.stringify({ ...draft, reached: 2, payment: "pix", savedAt: NOW }));
  assert.doesNotThrow(() => resume.loadResume(NOW + MIN, s));
  assert.equal(s.data.size, 0);
  assert.deepEqual(s.log.at(-1), ["remove", resume.RESUME_KEY]);
});

test("o pedido continua indo com o CPF digitado, que está na tela", () => {
  const submit = view.slice(view.indexOf("const submit = async () => {"), view.indexOf("const whatsapp = () => {"));
  // O corpo do pedido leva o estado `buyer` da tela, validado antes de enviar.
  assert.match(submit, /const be = validateBuyer\(buyer\);/);
  assert.match(submit, /fetch\("\/api\/pedido"/);
  assert.match(submit, /\bbuyer,/);
  // A tela guarda o CPF digitado no estado, com a máscara de sempre.
  assert.match(view, /onChange=\{\(v\) => setBuyerField\("cpf", maskCPF\(v\)\)\}/);
  // E a volta só troca o estado ao recarregar: nada apaga o CPF digitado nesta página.
  assert.equal((view.match(/cpf: ""/g) ?? []).length, 1);
});
