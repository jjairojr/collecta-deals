import "./hooks.mjs";
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

// G1319: a linha de pagamento e devolução abaixo do COMPRAR AGORA, com o texto do CEO (26/12).
const { RETURN_LINE_CARD, RETURN_LINE_SEALED, RETURN_LINK_LABEL, RETURN_POLICY_PATH, returnLine } = await import(
  "../lib/return-line.ts"
);
const ler = (f) => readFileSync(new URL(`../${f}`, import.meta.url), "utf8");

test("G1319: os dois textos aprovados, palavra por palavra", () => {
  assert.equal(
    `${RETURN_LINE_CARD} · ${RETURN_LINK_LABEL}`,
    "Pagamento pelo Mercado Pago · Devolução em até 7 dias corridos do recebimento, com frete de retorno por nossa conta · Ver a política",
  );
  assert.equal(
    `${RETURN_LINE_SEALED} · ${RETURN_LINK_LABEL}`,
    "Pagamento pelo Mercado Pago · Devolução em até 7 dias corridos do recebimento, com o lacre original intacto e frete de retorno por nossa conta · Ver a política",
  );
  assert.equal(RETURN_POLICY_PATH, "/politica-de-devolucao");
  assert.equal(returnLine(true), RETURN_LINE_SEALED);
  assert.equal(returnLine(false), RETURN_LINE_CARD);
});

test("G1319: cada trecho está na política e nos termos", () => {
  const politica = ler("app/politica-de-devolucao/page.tsx").replace(/\s+/g, " ");
  const termos = ler("app/termos/page.tsx");
  assert.match(termos, /processados pelo Mercado Pago/);
  assert.match(politica, /7 dias corridos/);
  assert.match(politica, /a partir do recebimento/);
  assert.match(politica, /O custo do frete de retorno é por nossa conta\./);
  assert.match(politica, /Produto selado só pode ser devolvido com o lacre original intacto\./);
});

test("G1319: o selado usa o texto com o lacre; o acessório (sealed falso) e a carta, o da carta", () => {
  const selado = ler("components/product/SealedDetailView.tsx");
  const carta = ler("components/product/SingleDetailView.tsx");
  assert.match(selado, /<ReturnLine sealed=\{sealed\} className="mt-2\.5" \/>/);
  assert.match(carta, /<ReturnLine sealed=\{false\} className="order-5 -mt-0\.5 basis-full" \/>/);
  // Logo depois do COMPRAR AGORA, e sem max-lg:order-1 no selado.
  for (const f of [selado, carta]) {
    const i = f.lastIndexOf("COMPRAR AGORA\n", f.indexOf("<ReturnLine"));
    const trecho = f.slice(i, f.indexOf("<ReturnLine"));
    assert.ok(i > 0 && !/<(button|div|p)\b/.test(trecho), trecho);
  }
  assert.ok(!/<ReturnLine[^>]*max-lg:order-1/.test(selado));
});

test("G1319: a linha cresce com a letra (leading-[1.5], não leading-5) e o link vai à política", () => {
  const linha = ler("components/product/ReturnLine.tsx");
  assert.match(linha, /text-\[13px\] leading-\[1\.5\] text-muted/);
  assert.ok(!/className=[^\n]*leading-5/.test(linha));
  assert.match(linha, /<Link href=\{RETURN_POLICY_PATH\}/);
  assert.match(linha, /underline underline-offset-2/);
});
