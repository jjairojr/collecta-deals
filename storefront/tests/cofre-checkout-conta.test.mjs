import "./hooks.mjs";
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

// Lote 258 B1 (checkout e página do pedido) e B3 (/conta/cofre): os textos do Designer, a
// leitura do GET /cofre e as regras da tela. Números sempre da configuração do servidor.

const cofre = await import("../lib/cofre.ts");
const { cleanDraft } = await import("../lib/checkout-draft.ts");
const { isVault, VAULT_SERVICE_ID } = await import("../lib/checkout.ts");

const read = (p) => readFileSync(new URL(`../${p}`, import.meta.url), "utf8");
// 18/12/2026, 12h em Brasília.
const agora = new Date("2026-12-18T15:00:00Z");

test("B1: a linha do cartão leva a data de hoje + keepDays, e cai para os dias ou para nada", () => {
  assert.equal(cofre.cofreCardLine(30, agora), "Sem frete agora. A loja guarda até 17/01/2027.");
  assert.equal(cofre.cofreCardLine(60, agora), "Sem frete agora. A loja guarda até 16/02/2027.");
  assert.equal(cofre.cofreCardLine(0, agora), "Sem frete agora.");
  assert.equal(cofre.cofreAte(60, agora), "16/02/2027");
  assert.equal(cofre.cofreAteTexto("16/02/2027"), "Guardar no meu cofre até 16/02/2027");
  assert.equal(cofre.cofreAteTexto(""), "Guardar no meu cofre");
});

test("B1: a nota do cartão escolhido, com e sem o mínimo do frete grátis", () => {
  const n = cofre.cofreNota("R$ 300");
  assert.equal(n.forte, "Meu cofre");
  assert.equal(
    n.antes + n.forte + n.depois,
    "Junte esta compra com as próximas e envie tudo de uma vez pela sua conta, em Meu cofre. Você paga o frete só quando enviar, um para tudo. Nesse envio, se o cofre somar R$ 300 ou mais no Pix, o frete mais barato sai grátis.",
  );
  const sem = cofre.cofreNota("");
  assert.equal(sem.depois, ". Você paga o frete só quando enviar, um para tudo.");
  assert.equal(cofre.COFRE_SEM_ENDERECO, "Agora não precisa. Você informa o endereço quando enviar o cofre.");
});

test("B1: o serviço -3 é o cofre", () => {
  assert.equal(VAULT_SERVICE_ID, -3);
  assert.equal(isVault(-3), true);
  assert.equal(isVault(-1), false);
  assert.equal(isVault(3), false);
});

test("B1: o cofre é o último cartão da entrega, nunca marcado sozinho e sem GRATIS", () => {
  const src = read("components/checkout/CheckoutView.tsx");
  const pickup = src.indexOf('title="Retirar em Goiânia-GO"');
  const vault = src.indexOf('title="Guardar no meu cofre"');
  assert.ok(pickup > 0 && vault > pickup, "o cofre vem depois da retirada");
  const card = src.slice(vault, src.indexOf("onSelect", vault));
  assert.match(card, /price="R\$ 0,00"/);
  assert.match(card, /priceNote="frete depois"/);
  assert.doesNotMatch(card, /GRATIS/);
  assert.match(card, /selected=\{mode === "vault"\}/);
  // Só o toque no cartão (e o rascunho da própria pessoa) escolhe o cofre.
  assert.equal(src.match(/showLocal\("vault"\)/g)?.length, 1);
  assert.doesNotMatch(src, /pickMode\("vault"\)/);
  assert.doesNotMatch(src, /setMode\("vault"\)/);
  // Some quando a cotação não manda o -3. #397: o bloco ENDERECO saiu; a linha do Designer fica no título.
  assert.match(src, /isVault\(s\.serviceID\)\)\) \{\s*setMode\(\(m\) => \(m === "vault" \? "ship" : m\)\)/);
  assert.doesNotMatch(src, />ENDERECO<\/h3>|\{COFRE_SEM_ENDERECO\}/);
  assert.match(src, /vault: \["Guardar no meu cofre", "Agora não precisa de CEP\. Você informa o endereço quando enviar o cofre\."\]/);
  // Revisão, resumo, barra e cartões de pagamento: "frete depois", nunca "grátis".
  assert.match(src, /cofreAteTexto\(cofreAte\(vaultKeepDays\)\)\} · frete depois/);
  assert.match(src, /mode === "vault"\s*\?\s*"frete depois"/);
  assert.match(src, /FRETE DEPOIS<\/span>/);
  assert.match(src, /\+ frete depois/);
  assert.match(src, /if \(mode === "vault"\) \{\s*return "Guardar no meu cofre";/);
});

test("B1: o rascunho do app guarda o cofre e descarta modo desconhecido", () => {
  const base = {
    v: 1,
    lines: [{ sku: "s1", qty: 1 }],
    buyer: { name: "A B", email: "a@b.co", phone: "", cpf: "" },
    address: { cep: "74000000", recipient: "" },
    serviceID: 0,
    joinOrder: "",
  };
  assert.equal(cleanDraft({ ...base, mode: "vault" })?.mode, "vault");
  assert.equal(cleanDraft({ ...base, mode: "cofre" })?.mode, "ship");
});

test("B1: página do pedido guardado e do frete do envio", () => {
  const src = read("components/checkout/OrderStatusView.tsx");
  assert.match(src, /case "vault": \{/);
  assert.match(src, /"Guardado no seu cofre!"/);
  assert.match(src, /NO COFRE/);
  assert.match(src, /href: "\/conta\/cofre", label: "VER MEU COFRE"/);
  // O pedido guardado conta como compra; o pedido só do frete, não.
  assert.match(src, /order\.status !== "delivered" && order\.status !== "vault"\)/);
  // G1447: a compra saiu do settle para o próprio efeito; o pedido só do frete segue fora dela.
  assert.match(src, /settled\.current = true;\s*settle\(order\.id\);/);
  assert.match(src, /bought\.current = true;[\s\S]{0,200}if \(order\.vaultShip && order\.vaultShip\.length > 0\) \{\s*return;/);
  assert.match(src, /isVault\(order\.shipping\.serviceID\)\s*\?\s*cofreAteTexto\(cofreData\(order\.vaultUntil\)\)/);
});

const resposta = {
  enabled: true,
  keepDays: 60,
  warnDays: [45, 55],
  kinds: ["single", "sealed"],
  minOrderBRL: 0,
  freeShippingMinBRL: 300,
  pixBRL: 164.19,
  missingForFreeBRL: 135.81,
  orders: [
    {
      id: "o1",
      number: 1312,
      pixBRL: 52.39,
      paidAt: "2026-12-18T14:00:00Z",
      until: "2027-02-16T14:00:00Z",
      daysKept: 0,
      itemCount: 2,
      lines: [
        { name: "Wimpod", meta: "Japonês · NM", kind: "single", qty: 1, unitBRL: 27.49, imageURL: "https://x/a.jpg" },
        { name: "Applin", meta: "Japonês · NM", kind: "single", qty: 1, unitBRL: 24.9 },
      ],
    },
    {
      id: "o2",
      number: 1288,
      pixBRL: 111.8,
      paidAt: "2026-12-02T14:00:00Z",
      until: "2027-01-31T14:00:00Z",
      daysKept: 16,
      itemCount: 2,
      lines: [{ name: "Booster", meta: "Selado", kind: "sealed", qty: 2, unitBRL: 55.9 }],
    },
  ],
};

test("B3: lê o GET /cofre; sem enabled ou sem orders, nada", () => {
  const v = cofre.cofreView(resposta);
  assert.equal(v.orders.length, 2);
  assert.equal(v.keepDays, 60);
  assert.deepEqual(v.warnDays, [45, 55]);
  assert.equal(v.missingForFreeBRL, 135.81);
  assert.equal(v.pendingShip, null);
  assert.equal(v.orders[0].lines[1].imageURL, undefined);
  assert.equal(cofre.cofreView({ enabled: true }), null);
  assert.equal(cofre.cofreView(null), null);
  assert.equal(cofre.cofreView({ ...resposta, pendingShip: { id: "f1", number: 1400 } }).pendingShip.number, 1400);
});

test("B3: resumo, contagem, data limite mais próxima e linha do item", () => {
  const v = cofre.cofreView(resposta);
  assert.equal(cofre.cofreContagem(v), "4 itens em 2 pedidos");
  assert.equal(cofre.cofreContagem({ ...v, orders: [{ ...v.orders[0], itemCount: 1 }] }), "1 item em 1 pedido");
  assert.equal(cofre.cofreProxima(v), "31/01/2027");
  assert.equal(cofre.cofreDiaMes(v.orders[0].paidAt), "18/12");
  assert.equal(cofre.cofreItemMeta({ meta: "Selado", qty: 2 }), "Selado · 2 unidades");
  assert.equal(cofre.cofreItemMeta({ meta: "Japonês · NM", qty: 1 }), "Japonês · NM");
  assert.equal(cofre.cofreItemMeta({ qty: 3 }), "3 unidades");
});

test("B3: a barra do frete grátis usa o que falta do servidor", () => {
  const v = cofre.cofreView(resposta);
  assert.deepEqual(cofre.cofreBarra(v), { liberado: false, faltaBRL: 135.81, pct: 55 });
  assert.deepEqual(cofre.cofreBarra({ ...v, missingForFreeBRL: 0, pixBRL: 320 }), { liberado: true, faltaBRL: 0, pct: 100 });
  assert.equal(cofre.cofreBarra({ ...v, freeShippingMinBRL: 0 }), null);
  assert.equal(cofre.cofreBarra({ ...v, missingForFreeBRL: null }), null);
});

test("B3: avisos só na tela, com os dias da configuração", () => {
  const v = cofre.cofreView(resposta);
  assert.equal(cofre.cofreAviso(v), null);
  const primeiro = { ...v, orders: [v.orders[0], { ...v.orders[1], warning: 45 }] };
  assert.deepEqual(cofre.cofreAviso(primeiro), {
    tom: "primeiro",
    texto: "Faltam 15 dias para a data limite. Envie até 31/01/2027 o pedido #1288.",
  });
  const ultimo = { ...v, orders: [{ ...v.orders[0], warning: 45 }, { ...v.orders[1], warning: 55 }] };
  assert.deepEqual(cofre.cofreAviso(ultimo), {
    tom: "ultimo",
    texto: "Faltam 5 dias para a data limite. Envie até 31/01/2027 o pedido #1288.",
  });
  // Outra configuração: os números mudam junto.
  const outra = { ...v, keepDays: 30, warnDays: [20, 29], orders: [{ ...v.orders[1], warning: 29 }] };
  assert.equal(cofre.cofreAviso(outra).texto, "Falta 1 dia para a data limite. Envie até 31/01/2027 o pedido #1288.");
  const vencido = { ...v, orders: [{ ...v.orders[0], warning: 55 }, { ...v.orders[1], overdue: true, warning: 55 }] };
  assert.deepEqual(cofre.cofreAviso(vencido), {
    tom: "vencido",
    texto: "O pedido #1288 passou da data limite (31/01/2027). Fale com a gente no WhatsApp para combinar o envio.",
  });
});

test("B3: erros do envio e texto do botão", () => {
  assert.equal(cofre.cofreErro("cofre_mudou"), "mudou");
  assert.equal(cofre.cofreErro("shipping_changed"), "mudou");
  assert.equal(cofre.cofreErro("login_obrigatorio"), "login");
  assert.equal(cofre.cofreErro("cofre_vazio"), "vazio");
  assert.equal(cofre.cofreErro("outro"), null);
  assert.equal(cofre.cofreBotao(null, "pix", false), "ENVIAR MEU COFRE");
  assert.equal(cofre.cofreBotao(0, "pix", false), "CONFIRMAR O ENVIO");
  assert.equal(cofre.cofreBotao(25.9, "pix", false), "PAGAR O FRETE COM PIX");
  assert.equal(cofre.cofreBotao(25.9, "card", false), "PAGAR O FRETE NO CARTAO");
  assert.equal(cofre.cofreBotao(25.9, "pix", true), "GERANDO O PIX...");
  assert.equal(cofre.cofreBotao(0, "pix", true), "ENVIANDO...");
});

test("B3: /conta/cofre só com sessão, e nenhum número de prazo escrito na tela", () => {
  const page = read("app/conta/cofre/page.tsx");
  assert.match(page, /redirect\("\/conta\/entrar\?next=\/conta\/cofre"\)/);
  const view = read("components/account/CofreAccount.tsx");
  for (const n of ["60", "45", "55", "300"]) {
    assert.doesNotMatch(view, new RegExp(`\\b${n} dias|R\\$ ?${n}\\b`), `sem ${n} fixo`);
  }
  assert.match(view, /ENVIAR MEU COFRE/);
  assert.match(view, /h-\[52px\] w-full/);
  assert.match(view, /max-lg:order-first/);
  assert.match(view, /Seu cofre está vazio/);
  assert.match(view, /Seu cofre mudou\. Confira e tente de novo\./);
  // A conta e o envio vão pelas rotas da sessão; a página não manda collectaUserId.
  assert.doesNotMatch(view, /collectaUserId/);
  assert.match(view, /"\/api\/cofre\/frete"/);
  assert.match(view, /"\/api\/cofre\/enviar"/);
});
