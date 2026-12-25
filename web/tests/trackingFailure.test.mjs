import assert from "node:assert/strict";
import { after, test } from "node:test";
import { readFileSync } from "node:fs";
import { createServer } from "vite";

const vite = await createServer({ server: { middlewareMode: true, hmr: false }, appType: "custom", logLevel: "error" });
after(() => vite.close());

const { anyTrackingUntold, trackingFailureBox } = await vite.ssrLoadModule("/src/trackingFailure.ts");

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
