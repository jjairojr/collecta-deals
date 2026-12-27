import assert from "node:assert/strict";
import { after, test } from "node:test";
import { readFileSync } from "node:fs";
import { createServer } from "vite";

const vite = await createServer({ server: { middlewareMode: true, hmr: false }, appType: "custom", logLevel: "error" });
after(() => vite.close());

const { anyTrackingUntold, trackingFailureBox, trackingToldError, trackingToldLine } = await vite.ssrLoadModule("/src/trackingFailure.ts");
const { ApiError, errorMessage, networkError, unreadableError } = await vite.ssrLoadModule("/src/errors.ts");

const failed = (reason, at = "2026-12-15T16:40:00-03:00") => ({ status: "shipped", trackingFailure: { code: "BR1", at, reason } });

test("sem falha gravada, o painel não afirma nada", () => {
  assert.equal(trackingFailureBox({ status: "shipped" }), null);
});

test("cada motivo da lista vira uma frase", () => {
  assert.match(trackingFailureBox(failed("sem_whatsapp")), /^Rastreio não avisado: o número não tem WhatsApp\. Envie o código pelo e-mail que está em Contato\. Tentativa de /);
  assert.match(trackingFailureBox(failed("numero_invalido")), /número é inválido/);
  assert.match(trackingFailureBox(failed("outro")), /a mensagem do WhatsApp falhou/);
});

test("motivo que o painel não conhece não aparece cru", () => {
  const text = trackingFailureBox(failed("motivo_novo"));
  assert.match(text, /a mensagem do WhatsApp falhou/);
  assert.doesNotMatch(text, /motivo_novo/);
});

test("sem hora, a frase sai inteira sem a tentativa", () => {
  assert.equal(
    trackingFailureBox(failed("sem_whatsapp", "0001-01-01T00:00:00Z")),
    "Rastreio não avisado: o número não tem WhatsApp. Envie o código pelo e-mail que está em Contato.",
  );
});

test("só em Enviado: depois de entregue, reembolsado ou cancelado não há o que avisar", () => {
  for (const status of ["delivered", "refunded", "cancelled", "paid"]) {
    assert.equal(trackingFailureBox({ ...failed("sem_whatsapp"), status }), null, status);
  }
});

test("os dois motivos que o servidor calcula, sem hora de tentativa (G722)", () => {
  const none = "0001-01-01T00:00:00Z";
  assert.equal(
    trackingFailureBox(failed("passou_do_prazo", none)),
    "Rastreio não avisado: a mensagem do WhatsApp não saiu em até 3 dias da postagem, e o sistema não tenta mais. Envie o código pelo e-mail que está em Contato.",
  );
  assert.equal(
    trackingFailureBox(failed("telefone_incompleto", none)),
    "Rastreio não avisado: o telefone do pedido está incompleto. Envie o código pelo e-mail que está em Contato.",
  );
});

test("o ponto da aba Enviados só aparece enquanto houver pedido enviado sem o aviso (G726)", () => {
  const untold = failed("telefone_incompleto");
  assert.equal(anyTrackingUntold([]), false);
  assert.equal(anyTrackingUntold([{ status: "shipped" }, { status: "paid" }]), false);
  assert.equal(anyTrackingUntold([{ status: "shipped" }, untold]), true);
  assert.equal(anyTrackingUntold([{ ...untold, status: "delivered" }, { ...untold, status: "refunded" }]), false);
});

test("a tela põe o ponto só na aba Enviados, com texto para o leitor de tela (G726)", () => {
  const page = readFileSync(new URL("../src/components/PedidosPage.tsx", import.meta.url), "utf8");
  assert.match(page, /const untold = useMemo\(\(\) => anyTrackingUntold\(orders\), \[orders\]\);/);
  assert.match(page, /\{f === "shipped" && untold && <UntoldDot \/>\}/);
  assert.equal(page.match(/<UntoldDot \/>/g)?.length, 1, "um ponto só");
  assert.match(page, /bg-amber-400[^"]*" aria-hidden \/>\n\s*<span className="sr-only">, tem rastreio não avisado<\/span>/);
});

test("avisado à mão: linha com dia e hora de Brasília, só em Enviado (G751)", () => {
  const told = { status: "shipped", trackingToldByHand: { code: "BR1", at: "2026-12-20T01:05:00Z" } };
  assert.equal(trackingToldLine(told), "Cliente avisado à mão em 19/12 às 22:05.");
  assert.equal(trackingToldLine({ status: "shipped" }), null);
  for (const status of ["delivered", "refunded", "cancelled", "paid"]) {
    assert.equal(trackingToldLine({ ...told, status }), null, status);
  }
  // Sem a marca na resposta do servidor, a caixa e o ponto saem.
  assert.equal(trackingFailureBox(told), null);
  assert.equal(anyTrackingUntold([told]), false);
});

test("a resposta se perdeu: a tela não diz que não salvou e manda tocar de novo (G751)", () => {
  const lost = [networkError(true), unreadableError(200, false, true), new Error("outro erro"), ...[500, 502, 503, 504].map((s) => new ApiError(s, errorMessage(s, "", true)))];
  for (const err of lost) {
    assert.equal(trackingToldError(err, false), "Não deu para confirmar que salvou. Toque de novo em instantes: repetir não muda a hora.");
    assert.equal(trackingToldError(err, true), "Não deu para confirmar que desfez. Toque de novo em instantes.");
  }
});

test("o servidor recusou: a tela diz que nada foi salvo e por quê, uma vez só (G751)", () => {
  const refused = (status, body) => trackingToldError(new ApiError(status, errorMessage(status, body, true)), false);
  const code = "O código de rastreio mudou e nada foi salvo. Atualize a página e envie o código novo ao cliente.";
  const left = "O pedido não está mais em Enviado. Nada foi salvo. Atualize a página.";
  assert.equal(refused(409, `${code}\n`), code);
  assert.equal(refused(409, `${left}\n`), left);
  assert.equal(refused(409, "Esse pedido mudou. Atualize a página."), "Não salvou: Esse pedido mudou. Atualize a página.");
  assert.equal(refused(404, "not found"), "Não salvou: Esse registro não existe mais. Atualize a página.");
  assert.equal(trackingToldError(unreadableError(200, true, true), true), "Não salvou: Essa função está desligada neste servidor.");
});

test("o erro do botão do rastreio aparece na caixa dele, não no pé do pedido (G751)", () => {
  const page = readFileSync(new URL("../src/components/PedidosPage.tsx", import.meta.url), "utf8");
  assert.match(page, /write\(async \(\) => \{\n\s*setWrote\(from\);/, "cada gravação diz de onde veio");
  assert.match(page, /\{wrote === "tell" && <WriteError className="mt-2 font-normal">\{failed\}<\/WriteError>\}/);
  assert.match(page, /\{wrote === "untell" && <WriteError>\{failed\}<\/WriteError>\}/);
  assert.match(page, /<WriteError className=\{cn\("mt-2", PHONE_WIDTH\)\}>\{wrote \|\| fromPost \? null : failed\}<\/WriteError>/, "sem repetir no pé");
  assert.match(page, /onClick=\{\(\) => sendTold\("tell"\)\}/);
  assert.match(page, /onClick=\{\(\) => sendTold\("untell"\)\}/);
  assert.match(page, /\{busy && wrote === "tell" \? "Salvando…" : "Já avisei o cliente"\}/);
  assert.match(page, /\{busy && wrote === "untell" \? "Desfazendo…" : "Desfazer"\}/);
  assert.match(page, /\n\s*\{\},\n\s*from,\n\s*\);/, "o toque não manda campo do pedido");
  assert.match(page, /new Error\(trackingToldError\(err, from === "untell"\)\)/, "o Desfazer tem a sua frase");
});
