import assert from "node:assert/strict";
import { after, test } from "node:test";
import { createServer } from "vite";

const vite = await createServer({ server: { middlewareMode: true, hmr: false }, appType: "custom", logLevel: "error" });
after(() => vite.close());

const { trackingFailureBox } = await vite.ssrLoadModule("/src/trackingFailure.ts");

const failed = (reason, at = "2026-12-15T16:40:00-03:00") => ({ trackingFailure: { code: "BR1", at, reason } });

test("sem falha gravada, o painel não afirma nada", () => {
  assert.equal(trackingFailureBox({}), null);
});

test("cada motivo da lista vira uma frase", () => {
  assert.match(trackingFailureBox(failed("sem_whatsapp")), /^Rastreio não avisado: o número não tem WhatsApp\. O cliente não recebeu o código\. Tentativa de /);
  assert.match(trackingFailureBox(failed("numero_invalido")), /número é inválido/);
  assert.match(trackingFailureBox(failed("outro")), /a mensagem não foi entregue/);
});

test("motivo que o painel não conhece não aparece cru", () => {
  const text = trackingFailureBox(failed("motivo_novo"));
  assert.match(text, /a mensagem não foi entregue/);
  assert.doesNotMatch(text, /motivo_novo/);
});

test("sem hora, a frase sai inteira sem a tentativa", () => {
  assert.equal(
    trackingFailureBox(failed("sem_whatsapp", "0001-01-01T00:00:00Z")),
    "Rastreio não avisado: o número não tem WhatsApp. O cliente não recebeu o código.",
  );
});
