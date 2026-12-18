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
