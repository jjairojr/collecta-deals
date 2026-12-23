import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { after, test } from "node:test";
import { createServer } from "vite";

// postBlock.ts usa o dayLabel de postDeadline.ts: o Vite resolve o import sem extensão.
const vite = await createServer({ server: { middlewareMode: true, hmr: false }, appType: "custom", logLevel: "error" });
after(() => vite.close());

const {
  codeOnWay,
  newCodeWarning,
  nextInQueue,
  notifiedLine,
  postTitle,
  sameTracking,
  markedNow,
  markedText,
  shippedNow,
  SHIPPED_TOAST_MS,
  UNDO_SHIPPED,
  undoneText,
} = await vite.ssrLoadModule("/src/postBlock.ts");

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

// Lote 90, item 5: o aviso diz qual pedido saiu, de quem e como. Nomes inventados.
const out = (number, serviceID, serviceName, more = {}) => ({
  number,
  buyer: { name: "Ana Souza" },
  shipping: { serviceID, serviceName, company: "Correios" },
  trackingCode: "AB123456789BR",
  ...more,
});

test("o aviso diz o número, o cliente, o frete e o rastreio", () => {
  assert.equal(markedText([out(6, 4, "SEDEX")], "shipped"), "#6 enviado, Ana Souza. SEDEX · AB123456789BR");
  assert.equal(
    markedText([out(6, 4, "SEDEX"), out(7, -2, "Juntar com outro pedido")], "shipped"),
    "#6 e #7 enviados, Ana Souza. SEDEX · AB123456789BR",
  );
  assert.equal(
    markedText([out(6, 1, "PAC", { trackingCode: "" }), out(7, -2, ""), out(8, -2, "")], "shipped"),
    "#6, #7 e #8 enviados, Ana Souza. PAC · sem rastreio",
  );
  assert.equal(SHIPPED_TOAST_MS, 6000);
});

test("entregue, retirado, o que vai junto e o pedido sem nome", () => {
  assert.equal(markedText([out(5, 1, "PAC")], "delivered"), "#5 entregue, Ana Souza. PAC · AB123456789BR");
  assert.equal(markedText([out(2, -1, "Retirar em mãos", { trackingCode: "" })], "delivered"), "#2 retirado, Ana Souza.");
  assert.equal(markedText([out(2, -1, "Retirar em mãos")], "shipped"), "#2 enviado, Ana Souza.");
  const rider = { serviceID: -2, serviceName: "Juntar com outro pedido", company: "Collecta", joinOrder: 213 };
  assert.equal(markedText([out(217, 0, "", { shipping: rider, trackingCode: "" })], "shipped"), "#217 enviado, Ana Souza. Junto com o #213.");
  assert.equal(
    markedText([out(217, 0, "", { shipping: { ...rider, joinOrder: undefined } })], "shipped"),
    "#217 enviado, Ana Souza. Junto com outro pedido.",
  );
  assert.equal(markedText([out(9, 4, "SEDEX", { buyer: { name: "  " } })], "shipped"), "#9 enviado. SEDEX · AB123456789BR");
  assert.equal(markedText([out(9, 4, "", { trackingCode: " AB123456789BR " })], "shipped"), "#9 enviado, Ana Souza. AB123456789BR");
});

test("o Jadlog leva a empresa, o nome com ponto não dobra o ponto e o cofre diz Cofre", () => {
  const jadlog = { serviceID: 3, serviceName: ".Package", company: "Jadlog" };
  assert.equal(markedText([out(208, 0, "", { shipping: jadlog })], "shipped"), "#208 enviado, Ana Souza. Jadlog .Package · AB123456789BR");
  assert.equal(
    markedText([out(208, 0, "", { shipping: { ...jadlog, company: " " } })], "shipped"),
    "#208 enviado, Ana Souza. Package · AB123456789BR",
    "sem a empresa, fica só o serviço, sem o ponto da frente",
  );
  assert.equal(markedText([out(208, 1, " PAC ")], "shipped"), "#208 enviado, Ana Souza. PAC · AB123456789BR");
  assert.equal(markedText([out(208, 4, "SEDEX", { buyer: { name: "Ana S." } })], "shipped"), "#208 enviado, Ana S. SEDEX · AB123456789BR");
  assert.equal(markedText([out(208, -1, "", { buyer: { name: " Ana S.. " } })], "delivered"), "#208 retirado, Ana S.");
  assert.equal(markedText([out(208, 4, "SEDEX", { buyer: { name: "." } })], "shipped"), "#208 enviado. SEDEX · AB123456789BR");
  assert.equal(markedText([out(208, -1, "", { buyer: { name: "Ana ." } })], "delivered"), "#208 retirado, Ana.");
  assert.equal(markedText([out(208, 4, "SEDEX", { buyer: { name: "Dr. Ana" } })], "shipped"), "#208 enviado, Dr. Ana. SEDEX · AB123456789BR");
  const vault = { serviceID: -3, serviceName: "Guardar no meu cofre", company: "Collecta" };
  assert.equal(markedText([out(208, 0, "", { shipping: vault, trackingCode: "" })], "shipped"), "#208 enviado, Ana Souza. Cofre.");
  assert.equal(markedText([out(208, 0, "", { shipping: vault })], "delivered"), "#208 entregue, Ana Souza. Cofre.");
});

test("sem o nome do serviço, o Sem rastreio abre a frase; sem a empresa, o .Package perde o ponto (QA A2)", () => {
  const blank = (more) => out(6, 3, "", { buyer: { name: "Ana" }, trackingCode: "", ...more });
  assert.equal(markedText([blank()], "shipped"), "#6 enviado, Ana. Sem rastreio");
  assert.equal(markedText([blank({ shipping: { serviceID: 3, serviceName: "  ", company: "Correios" } })], "shipped"), "#6 enviado, Ana. Sem rastreio");
  assert.equal(markedText([blank({ trackingCode: "AB123456789BR" })], "delivered"), "#6 entregue, Ana. AB123456789BR");
  const pkg = { serviceID: 3, serviceName: ".Package", company: "" };
  assert.equal(markedText([blank({ shipping: pkg })], "shipped"), "#6 enviado, Ana. Package · sem rastreio");
  assert.equal(markedText([blank({ shipping: { ...pkg, company: undefined }, buyer: { name: "" } })], "shipped"), "#6 enviado. Package · sem rastreio");
  assert.equal(markedText([blank({ shipping: { ...pkg, serviceName: " . " } })], "shipped"), "#6 enviado, Ana. Sem rastreio", "só o ponto vira nada");
  assert.equal(markedText([blank({ shipping: { ...pkg, serviceName: "..Package" } })], "shipped"), "#6 enviado, Ana. Package · sem rastreio", "todos os pontos da frente saem");
  assert.equal(markedText([out(6, 1, "PAC", { trackingCode: "" })], "shipped"), "#6 enviado, Ana Souza. PAC · sem rastreio", "com serviço, segue minúsculo");
});

test("do cofre, o pedido sai como entregue sem abrir aviso", () => {
  const vault = (status) => ({ status, shipping: { serviceID: -3 } });
  assert.equal(markedNow(vault("vault"), { status: "delivered" }, vault("delivered"), false), null);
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

test("o aviso vale para o que sai da loja: enviado com Desfazer, entregue e retirado sem", () => {
  const at = (status, serviceID = 4) => ({ status, shipping: { serviceID } });
  const ship = { status: "shipped", trackingCode: "AB123456789BR" };
  const give = { status: "delivered" };
  assert.equal(markedNow(at("paid"), ship, at("shipped"), false), "shipped");
  assert.equal(markedNow(at("paid"), give, at("delivered"), false), "delivered", "pago entregue em mãos");
  assert.equal(markedNow(at("paid", -1), give, at("delivered", -1), false), "delivered", "retirada paga");
  assert.equal(markedNow(at("shipped", -1), give, at("delivered", -1), false), "delivered", "retirada que estava enviada");
  assert.equal(markedNow(at("shipped"), give, at("delivered"), false), null, "o correio já tinha levado");
  assert.equal(markedNow(at("delivered", -1), give, at("delivered", -1), false), null, "já retirado");
  assert.equal(markedNow(at("paid"), give, at("delivered"), true), null, "com nota por salvar");
  assert.equal(markedNow(at("paid"), give, at("paid"), false), null, "o servidor não gravou");
  assert.equal(markedNow(at("oversold"), give, at("delivered"), false), null, "como no enviado, o vendido sem estoque fica de fora");
  assert.equal(markedNow(at("paid"), { trackingCode: "X" }, at("paid"), false), null);
  assert.equal(markedNow(at("paid"), ship, at("paid"), false), null, "enviado que o servidor não gravou");
  assert.equal(markedNow(at("paid"), ship, at("shipped"), true), null, "enviado com nota por salvar");
  assert.equal(markedNow(at("paid"), { trackingCode: "X" }, at("delivered"), false), null, "só o pedido de entregue abre o aviso");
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
  assert.match(page, /text: markedText\(marked, status\)/);
  assert.match(page, /const out = markedNow\(order, sent, updated, unsaved\);\n\s+if \(out\) \{\n\s+onShipped\(\[updated, \.\.\.marked\.current\], out\);/);
  // Só o enviado tem Desfazer e pula para o próximo da fila.
  assert.match(page, /const next = shipped \? nextInQueue\(/);
  assert.match(page, /left: shipped \? marked : \[\],/);
  assert.match(page, /UNDO_SHIPPED/);
});

// Aviso do rastreio ao cliente: o painel lê trackingNotified e trackingNotifiedAt, como o
// servidor manda (internal/orders/orders.go:396-397). Hora zero do Go: "0001-01-01T00:00:00Z".
const NEVER = "0001-01-01T00:00:00Z";
const AT = "2026-12-26T11:31:00Z";
const tracked = (code, notified = "", at = NEVER) => ({ trackingCode: code, trackingNotified: notified, trackingNotifiedAt: at });
const NEW_CODE = "Com um código novo, o cliente recebe outra mensagem.";

test("o código do cliente é o mesmo com espaço ou minúscula, como no servidor", () => {
  assert.equal(sameTracking("AB123456789BR", " ab 123456789br "), true);
  assert.equal(sameTracking("AB123456789BR", "AB123456780BR"), false);
});

test("caso a: o mesmo rastreio depois do Desfazer não pede outra mensagem", () => {
  // Aviso já saiu: o pedido volta a Pago com o código avisado, e é marcado de novo igual.
  const sent = tracked("AB123456789BR", "AB123456789BR", AT);
  assert.equal(newCodeWarning(sent, "AB123456789BR"), null);
  assert.equal(newCodeWarning(sent, "ab123456789br"), null, "maiúscula não é código novo");
  assert.equal(notifiedLine(sent), "O cliente já recebeu o rastreio AB123456789BR.");
  // Aviso ainda não saiu: nada a dizer.
  const fresh = tracked("AB123456789BR");
  assert.equal(newCodeWarning(fresh, "AB123456789BR"), null);
  assert.equal(notifiedLine(fresh), null);
  assert.equal(codeOnWay(fresh), "");
});

test("caso b: código corrigido depois do aviso avisa que sai outra mensagem", () => {
  // Já recebido: outro código manda outra mensagem.
  const sent = tracked("AB123456789BR", "AB123456789BR", AT);
  assert.equal(newCodeWarning(sent, "AB987654321BR"), NEW_CODE);
  // Pego pelo pós-venda e ainda sem confirmação: o código do pedido já está saindo.
  const going = tracked("AB123456789BR", "", AT);
  assert.equal(codeOnWay(going), "AB123456789BR");
  assert.equal(newCodeWarning(going, "AB987654321BR"), NEW_CODE);
  assert.equal(newCodeWarning(going, "AB123456789BR"), null);
  // Corrigido antes do aviso sair: só sai o certo, sem alerta.
  assert.equal(newCodeWarning(tracked("AB123456789BR"), "AB987654321BR"), null);
  // Campo vazio não é código novo.
  assert.equal(newCodeWarning(sent, "  "), null);
  // Já corrigido e gravado: a linha mostra o código que o cliente recebeu, não o novo.
  const fixed = tracked("AB987654321BR", "AB123456789BR", AT);
  assert.equal(notifiedLine(fixed), "O cliente já recebeu o rastreio AB123456789BR.");
  assert.equal(newCodeWarning(fixed, "AB987654321BR"), NEW_CODE, "o certo ainda vai sair como outra mensagem");
});

test("caso c: o Desfazer diz quando o cliente já recebeu ou está recebendo o rastreio", () => {
  assert.equal(undoneText(tracked("AB123456789BR", "AB123456789BR", AT)), "Voltou para Pago. O cliente já recebeu o rastreio AB123456789BR.");
  assert.equal(undoneText(tracked("AB123456789BR", "", AT)), "Voltou para Pago. O rastreio AB123456789BR já está indo para o cliente.");
  assert.equal(undoneText(tracked(" AB123456789BR ", "", AT)), "Voltou para Pago. O rastreio AB123456789BR já está indo para o cliente.", "o código sai sem espaço em volta");
  assert.equal(undoneText(tracked("", "", AT)), null, "sem código não há o que dizer");
  assert.equal(undoneText(tracked("AB123456789BR")), null, "nada saiu: o aviso some como antes");
  assert.equal(undoneText({ trackingCode: "AB123456789BR" }), null, "campos ausentes");
});

// QA6 (ACEITE-452): o código do pedido mudou depois do aviso. O Desfazer diz o código que o cliente recebeu.
test("caso c com código trocado: o Desfazer diz o código avisado, não o atual", () => {
  const text = undoneText(tracked("AB987654321BR", "AB123456789BR", AT));
  assert.equal(text, "Voltou para Pago. O cliente já recebeu o rastreio AB123456789BR.");
  assert.doesNotMatch(text, /AB987654321BR/, "o código atual não aparece");
  assert.equal(undoneText(tracked(" AB987654321BR ", " AB123456789BR ", AT)), "Voltou para Pago. O cliente já recebeu o rastreio AB123456789BR.", "com espaço em volta, o avisado sai limpo");
});

test("a tela mostra as linhas do rastreio no bloco e no aviso do Desfazer", () => {
  const block = page.slice(page.indexOf("ref={postBlock}"), page.indexOf("<SectionTitle>Endereço</SectionTitle>"));
  assert.match(block, /\{notified && </, "linha do cliente avisado no bloco Postar");
  assert.match(block, /\{codeWarning && </, "alerta de código novo no bloco Postar");
  assert.match(page, /newCodeWarning\(order, cleanTracking\(tracking\)\)/, "o alerta lê o que está no campo");
  assert.match(page, /notice = undoneText\(updated\)/, "o aviso do Desfazer vem do pedido devolvido");
  assert.match(page, /shippedToast\.left\.length > 0 &&/, "depois do Desfazer não há outro Desfazer");
  assert.match(page, /shippedToast\.failed \|\| shippedToast\.notice\) \{\s*return;/, "o aviso do cliente fica até Fechar");
  // Regras da Designer (12872): nota, não erro; linha no estilo secundário do bloco; sem hora.
  const note = block.match(/\{codeWarning && (<p[^>]*>)/)[1];
  assert.doesNotMatch(note, /rose|red|amber|font-semibold|role=/, "o código novo é nota: sem vermelho, âmbar nem destaque");
  assert.doesNotMatch(block.slice(block.indexOf("{codeWarning &&"), block.indexOf("{codeWarning &&") + 160), /<[A-Z][A-Za-z]*Icon|<AlertTriangle|<TriangleAlert|<CircleAlert/, "sem ícone de alerta");
  assert.match(block, /\{notified && <p className="text-\[11px\] text-slate-400">/, "a linha do cliente avisado usa o texto secundário do bloco");
  assert.doesNotMatch(page, /trackingNotifiedAt/, "a hora da tentativa não aparece na tela");
});

test("os textos do aviso do rastreio não têm travessão e terminam com ponto", () => {
  const sent = tracked("AB123456789BR", "AB123456789BR", AT);
  const going = tracked("AB123456789BR", "", AT);
  for (const text of [notifiedLine(sent), newCodeWarning(sent, "AB987654321BR"), undoneText(sent), undoneText(going)]) {
    assert.ok(text, "o texto aparece");
    assert.doesNotMatch(text, /[—–]/);
    assert.match(text, /\.$/);
  }
});
