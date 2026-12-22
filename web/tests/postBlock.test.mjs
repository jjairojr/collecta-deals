import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { after, test } from "node:test";
import { createServer } from "vite";

// postBlock.ts usa o dayLabel de postDeadline.ts: o Vite resolve o import sem extensão.
const vite = await createServer({ server: { middlewareMode: true, hmr: false }, appType: "custom", logLevel: "error" });
after(() => vite.close());

const { nextInQueue, postTitle, shippedNow, shippedText, SHIPPED_TOAST_MS, UNDO_SHIPPED } = await vite.ssrLoadModule("/src/postBlock.ts");

// Pedidos de exemplo (dados inventados), com os IDs de serviço de internal/shipping/shipping.go.
const order = (status, serviceID, serviceName) => ({ status, shipping: { serviceID, serviceName, company: "Correios" } });
const due = (by, today = false, late = false) => ({
  by,
  line: today ? "Postar hoje" : `Postar até ${by}`,
  late,
  promised: "",
});

test("o título do bloco diz por onde e até quando postar", () => {
  assert.equal(postTitle(order("paid", 4, "SEDEX"), due("2026-12-29")), "Postar por SEDEX até ter, 29/12");
  assert.equal(postTitle(order("paid", 1, "PAC"), due("2026-12-22", true)), "Postar por PAC hoje");
  assert.equal(postTitle(order("paid", 1, "PAC"), due("2026-12-21", false, true)), "Postar por PAC até seg, 21/12");
  assert.equal(postTitle(order("paid", 4, "SEDEX"), null), "Postar por SEDEX");
  assert.equal(postTitle(order("paid", 9, ""), null), "Postar");
});

test("depois de enviado, o bloco diz por onde foi", () => {
  assert.equal(postTitle(order("shipped", 4, "SEDEX"), null), "Enviado por SEDEX");
  assert.equal(postTitle(order("delivered", 1, "PAC"), null), "Enviado por PAC");
});

test("retirada, pedido que vai junto e cofre não dizem 'Postar por'", () => {
  assert.equal(postTitle(order("paid", -1, "Retirar em mãos"), null), "Retirada na loja");
  assert.equal(postTitle(order("shipped", -1, "Retirar em mãos"), null), "Retirada na loja");
  assert.equal(postTitle(order("delivered", -1, "Retirar em mãos"), null), "Retirado");
  assert.equal(postTitle(order("paid", -2, "Juntar com outro pedido"), null), "Vai junto com outro pedido");
  assert.equal(postTitle(order("shipped", -2, "Juntar com outro pedido"), null), "Foi junto com outro pedido");
  assert.equal(postTitle(order("vault", -3, "Guardar no meu cofre"), null), null);
});

const row = (id, status = "paid") => ({ id, status });

test("o próximo da fila é o pago seguinte na lista da tela", () => {
  const list = [row("a"), row("b"), row("c", "shipped"), row("d"), row("e")];
  assert.equal(nextInQueue(list, "b", ["b"]), "d", "pula o que não está pago");
  assert.equal(nextInQueue(list, "a", ["a", "b"]), "d", "pula quem foi junto");
  assert.equal(nextInQueue(list, "e", ["e"]), null, "o último não volta ao começo");
  assert.equal(nextInQueue(list, "x", ["x"]), null, "fora da lista, nenhum");
  assert.equal(nextInQueue(list, "a", []), "b", "nunca o próprio pedido");
});

test("o aviso diz o número e o rastreio", () => {
  assert.equal(shippedText([6], "AB123456789BR"), "#6 enviado · AB123456789BR");
  assert.equal(shippedText([6, 7], "AB123456789BR"), "#6 e #7 enviados · AB123456789BR");
  assert.equal(shippedText([6, 7, 8], ""), "#6, #7 e #8 enviados");
  assert.equal(SHIPPED_TOAST_MS, 6000);
});

test("o Desfazer só volta o status a Pago, como o seletor de Status", () => {
  assert.deepEqual(UNDO_SHIPPED, { status: "paid" });
});

test("só o pago que virou enviado, sem texto por salvar, abre o aviso", () => {
  const sent = { status: "shipped", trackingCode: "AB123456789BR" };
  assert.equal(shippedNow(row("a"), sent, row("a", "shipped"), false), true);
  assert.equal(shippedNow(row("a"), sent, row("a", "shipped"), true), false, "com nota por salvar, o pedido fica aberto");
  assert.equal(shippedNow(row("a", "shipped"), { trackingCode: "X" }, row("a", "shipped"), false), false, "atualizar rastreio");
  assert.equal(shippedNow(row("a", "oversold"), sent, row("a", "shipped"), false), false);
  assert.equal(shippedNow(row("a"), sent, row("a", "paid"), false), false);
  assert.equal(shippedNow(row("a"), { status: "delivered" }, row("a", "delivered"), false), false);
});

const page = readFileSync(new URL("../src/components/PedidosPage.tsx", import.meta.url), "utf8");

test("a tela põe o bloco embaixo dos itens e tira o rastreio do fim", () => {
  const items = page.indexOf("{itemsTitle(order)}");
  const block = page.indexOf("ref={postBlock}");
  const address = page.indexOf("<SectionTitle>Endereço</SectionTitle>");
  assert.ok(items > 0 && block > items && address > block, "Itens, depois Postar, depois Endereço");
  assert.equal(page.match(/\{\.\.\.trackingInputProps\}/g)?.length, 1, "um campo de rastreio só");
  assert.match(page, /xl:grid-cols-3/, "uma coluna abaixo de 1280");
  assert.doesNotMatch(page, /lg:grid-cols-3">\s*<section className="space-y-2 lg:col-span-2/);
  assert.match(page, /--box-w/, "o pedido aberto cabe na caixa da tabela");
  assert.match(page, /shippedText\(/);
  assert.match(page, /UNDO_SHIPPED/);
});
