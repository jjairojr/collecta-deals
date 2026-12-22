import "./hooks.mjs";
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

// Lote 257 B (#338): as 2 telas que estavam fora do desenho (review/design.md, 18/12).

const read = (p) => readFileSync(new URL(`../${p}`, import.meta.url), "utf8");
const view = read("components/avaliacoes/AvaliarView.tsx");

test("loja fora do ar e 429: o link continua valendo e o texto manda tocar em TENTAR DE NOVO", () => {
  assert.ok(
    view.includes(
      'const DOWN_TEXT = "A loja não respondeu agora. Seu link continua valendo: toque em TENTAR DE NOVO em alguns minutos.";',
    ),
  );
  assert.ok(
    view.includes(
      'const BUSY_TEXT = "Muitas tentativas seguidas. Seu link continua valendo: espere 10 minutos e toque em TENTAR DE NOVO.";',
    ),
  );
  // O botão da tela é o mesmo que o texto cita.
  assert.match(view, /window\.location\.reload\(\)[^>]*>\s*TENTAR DE NOVO\s*</);
  assert.ok(!view.includes("abra o link de novo"));
});

const lib = await import("../lib/avaliacoes.ts");
const SITE = "https://www.collectatcg.com.br";
const ID = "0123456789abcdef";

test("VER MEU PEDIDO: ?pedido= válido abre o pedido, mesmo sem a página de origem", () => {
  assert.deepEqual(lib.orderLink(`?pedido=${ID}`, "", SITE), { href: `/pedido/${ID}`, label: "VER MEU PEDIDO" });
  // O ?pedido= vem antes da página de origem.
  assert.deepEqual(lib.orderLink(`?pedido=${ID}`, `${SITE}/pedido/fedcba9876543210`, SITE), {
    href: `/pedido/${ID}`,
    label: "VER MEU PEDIDO",
  });
});

test("VER MEU PEDIDO: valor fora do formato é ignorado", () => {
  for (const bad of [
    "0123456789ABCDEF",
    "0123456789abcde",
    "0123456789abcdef0",
    "../conta",
    "%2F%2Fgolpe.com",
    "https://golpe.com",
    `${ID}/x`,
    "",
  ]) {
    assert.deepEqual(lib.orderLink(`?pedido=${bad}`, "", SITE), { href: "/conta/pedidos", label: "VER MEUS PEDIDOS" }, bad);
    // Ignorado, cai na página de origem quando ela existe.
    assert.deepEqual(lib.orderLink(`?pedido=${bad}`, `${SITE}/pedido/${ID}`, SITE), {
      href: `/pedido/${ID}`,
      label: "VER MEU PEDIDO",
    });
  }
});

test("VER MEU PEDIDO: sem ?pedido=, a página de origem só se for um pedido deste site", () => {
  assert.deepEqual(lib.orderLink("", `${SITE}/pedido/${ID}`, SITE), { href: `/pedido/${ID}`, label: "VER MEU PEDIDO" });
  assert.deepEqual(lib.orderLink("", `https://golpe.com/pedido/${ID}`, SITE), {
    href: "/conta/pedidos",
    label: "VER MEUS PEDIDOS",
  });
  assert.deepEqual(lib.orderLink("", `${SITE}/carrinho`, SITE), { href: "/conta/pedidos", label: "VER MEUS PEDIDOS" });
});

test("VER MEUS PEDIDOS: sem nada, vai à lista com o rótulo no plural", () => {
  assert.deepEqual(lib.orderLink("", "", SITE), { href: "/conta/pedidos", label: "VER MEUS PEDIDOS" });
  assert.deepEqual(lib.orderLink("?x=1", "não é endereço", SITE), { href: "/conta/pedidos", label: "VER MEUS PEDIDOS" });
});

test("AVALIAR MEU PEDIDO leva o pedido no link; id estranho não vai junto", () => {
  const path = "/avaliar/0123456789abcdef0123456789abcdef";
  assert.equal(lib.reviewLink(path, ID), `${path}?pedido=${ID}`);
  assert.equal(lib.reviewLink(path, "x&y=1"), path);
  // Lote 257 C (G813): a caixa saiu de OrderStatusView.tsx para ReviewBox.tsx.
  const order = read("components/checkout/ReviewBox.tsx");
  assert.match(order, /href=\{reviewLink\(path, order\.id\)\}[\s\S]{0,400}AVALIAR MEU PEDIDO/);
  // Na tela de avaliar, o rótulo sai da regra, não fica fixo.
  assert.match(view, /<Link href=\{order\.href\}[^>]*>\s*\{order\.label\}\s*<\/Link>/);
  assert.ok(!view.includes("document.referrer);"), "a regra mora em lib/avaliacoes.ts");
});
