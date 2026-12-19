import "./hooks.mjs";
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

// Lote 258 B2: a caixa "GUARDE NO SEU COFRE" no carrinho segue a mesma regra do servidor
// (internal/cofre, Config.Offer): cofre ligado, todo item com o tipo em `kinds` e o valor
// dos itens no Pix, sem frete, a partir de `minOrderBRL`.

const { cofreBoxShows, cofreRules, cofrePixCents, cofreBoxText } = await import("../lib/cofre.ts");
const { kitToCartLine, sealedToCartLine, singleToCartLine } = await import("../lib/cart-lines.ts");

const read = (p) => readFileSync(new URL(`../${p}`, import.meta.url), "utf8");

// Como o GET /cofre do #339 responde hoje com o cofre ligado (mínimo 0).
const ligado = { enabled: true, keepDays: 60, kinds: ["single", "sealed"], minOrderBRL: 0 };

const carta = { ...singleToCartLine({ slug: "c", sku: "s1", name: "Carta", price: 12000, cardPrice: 13200, qty: 3 }), qty: 1 };
const booster = { slug: "b", sku: "b1", kind: "sealed", name: "Booster", price: 7890, cardPrice: 8679 };
const sleeve = { slug: "a", sku: "a1", kind: "accessory", name: "Sleeve", price: 3000, cardPrice: 3300 };
const selado = { ...sealedToCartLine(booster, 10), qty: 1 };
const acessorio = { ...sealedToCartLine(sleeve, 10), qty: 1 };
const kitSelado = { ...kitToCartLine(booster, { units: 6, sku: "b1-k6", price: 33540, cardPrice: 36894 }, 30), qty: 1 };
const kitAcessorio = { ...kitToCartLine(sleeve, { units: 3, sku: "a1-k3", price: 8000, cardPrice: 8800 }, 30), qty: 1 };

test("caso 1: com o cofre desligado a caixa não aparece, nem com carrinho que caberia", () => {
  assert.equal(cofreBoxShows({ ...ligado, enabled: false }, [carta]), false);
  assert.equal(cofreBoxShows({ ...ligado, enabled: false }, [selado, carta]), false);
  // Sem resposta do servidor (deslogado, erro, servidor fora): sem caixa.
  assert.equal(cofreBoxShows(null, [carta]), false);
  assert.equal(cofreBoxShows(ligado, []), false);
  assert.equal(cofreBoxShows(ligado, [carta]), true);
});

test("caso 2: só aparece quando todo item tem o tipo em kinds; o kit herda o tipo do produto base", () => {
  assert.equal(kitSelado.kind, "sealed");
  assert.equal(kitAcessorio.kind, "accessory");
  // Só cartas, só selado e misto: aparece igual.
  assert.equal(cofreBoxShows(ligado, [carta]), true);
  assert.equal(cofreBoxShows(ligado, [selado]), true);
  assert.equal(cofreBoxShows(ligado, [carta, selado, kitSelado]), true);
  // Um acessório (ou kit de acessório) no carrinho: sem caixa.
  assert.equal(cofreBoxShows(ligado, [carta, acessorio]), false);
  assert.equal(cofreBoxShows(ligado, [kitAcessorio]), false);
  // Servidor sem selado (Sealed falso): selado e kit de selado ficam fora.
  const soCartas = { ...ligado, kinds: ["single"] };
  assert.equal(cofreBoxShows(soCartas, [carta]), true);
  assert.equal(cofreBoxShows(soCartas, [carta, kitSelado]), false);
  // Linha sem tipo conta como carta avulsa, como no servidor.
  assert.equal(cofreBoxShows(soCartas, [{ price: 500, qty: 1 }]), true);
});

test("caso 3: o mínimo compara com os itens a preço de Pix, sem frete, como o servidor", () => {
  const min = { ...ligado, minOrderBRL: 200 };
  // Carta R$ 120,00 no Pix (R$ 132,00 no cartão) x 1: abaixo de 200.
  assert.equal(cofrePixCents([carta]), 12000);
  assert.equal(cofreBoxShows(min, [carta]), false);
  // 2 cartas: R$ 240,00 no Pix. Aparece.
  assert.equal(cofreBoxShows(min, [{ ...carta, qty: 2 }]), true);
  // Exatamente no mínimo aparece; 1 centavo abaixo, não.
  assert.equal(cofreBoxShows(min, [{ ...carta, price: 20000 }]), true);
  assert.equal(cofreBoxShows(min, [{ ...carta, price: 19999 }]), false);
  // No cartão daria R$ 211,20, mas a base é o Pix (R$ 192,00): sem caixa.
  const quase = { ...carta, price: 19200, cardPrice: 21120 };
  assert.equal(cofreBoxShows(min, [quase]), false);
  // Mínimo 0 (hoje): qualquer valor.
  assert.equal(cofreBoxShows(ligado, [{ ...carta, price: 1 }]), true);
});

test("a resposta do servidor é lida sem quebrar; sem enabled ou kinds, sem caixa", () => {
  assert.deepEqual(cofreRules({ ...ligado, pixBRL: 0, orders: [] }), ligado);
  assert.equal(cofreRules({ error: "login_obrigatorio" }), null);
  assert.equal(cofreRules(null), null);
  assert.equal(cofreRules({ enabled: true }), null);
  assert.deepEqual(cofreRules({ enabled: true, kinds: ["single", 3] }), { enabled: true, keepDays: 0, kinds: ["single"], minOrderBRL: 0 });
});

test("texto do Designer, igual para cartas e selado", () => {
  const t = cofreBoxText(60);
  assert.equal(
    t.lead + t.choice + t.rest,
    "Vai comprar mais depois? Escolha Guardar no meu cofre na entrega: a loja guarda até 60 dias e você envia tudo junto, com um frete só.",
  );
  assert.doesNotMatch(t.lead + t.rest, /carta|selado/i);
  const box = read("components/cart/CofreBox.tsx");
  assert.match(box, />GUARDE NO SEU COFRE</);
  assert.match(box, /border-royal/);
  assert.match(box, /cofreBoxShows\(rules, lines\)/);
});

test("a caixa fica no Resumo, logo abaixo da barra do frete grátis e da faixa Complete com", () => {
  const cart = read("components/cart/CartView.tsx");
  // A faixa "Complete com" do lote 256 completa o "Faltam X" da barra, então fica colada nela.
  // Com o frete liberado ela não aparece, e a caixa do cofre fica logo abaixo da barra.
  assert.match(
    cart,
    /<FreeShippingProgress [^>]*\/>\s*\{\/\*[^*]*\*\/\}\s*<BarViewEvent [^\n]*\/>\s*<CompleteWith[^>]*\/>\s*\{\/\*[^*]*\*\/\}\s*<CofreBox lines=\{lines\} \/>\s*<dl /,
  );
});

test("a rota do cofre usa só a conta da sessão; nada do navegador chega ao servidor", () => {
  const route = read("app/api/cofre/route.ts");
  assert.match(route, /export async function GET\(\): Promise<Response>/);
  assert.match(route, /const session = await sessionUser\(\);/);
  assert.match(route, /collectaUserId=\$\{encodeURIComponent\(session\.user\.id\)\}/);
  assert.match(route, /"login_obrigatorio" \}, \{ status: 401/);
  assert.doesNotMatch(route, /searchParams|req\.json|request\.json|\.text\(\)/);
});
