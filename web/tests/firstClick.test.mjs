import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { after, test } from "node:test";
import { createServer } from "vite";

// G730: o clique duplo não responde a pergunta seguinte.
const vite = await createServer({ server: { middlewareMode: true, hmr: false }, appType: "custom", logLevel: "error" });
after(() => vite.close());
const { firstClickOnly } = await vite.ssrLoadModule("/src/components/ui/firstClick.ts");

const click = (detail) => {
  let stopped = false;
  firstClickOnly({ detail, stopPropagation: () => (stopped = true) });
  return stopped;
};

test("só o 1º clique vale; o 2º e o 3º do mesmo clique duplo param antes do botão", () => {
  assert.equal(click(1), false);
  assert.equal(click(2), true);
  assert.equal(click(3), true);
});

test("Enter e espaço no botão chegam com detail 0 e passam", () => {
  assert.equal(click(0), false);
});

test("a janela de pergunta trava o 2º clique antes de chegar a qualquer botão", () => {
  const src = readFileSync(new URL("../src/components/ui/confirm.tsx", import.meta.url), "utf8");
  const row = src.slice(src.indexOf("onClickCapture={(e) => firstClickOnly(e, safe.current)}"), src.indexOf("</div>\n      </div>\n    </div>,"));
  assert.match(src, /<div className="mt-5 flex flex-wrap justify-end gap-2" onClickCapture=\{\(e\) => firstClickOnly\(e, safe\.current\)\}>/);
  // Os três botões ficam dentro dessa linha: Cancelar, a segunda saída e a principal.
  assert.match(row, /<Button ref=\{safe\}[^>]*onClick=\{onCancel\}>/);
  assert.match(row, /onClick=\{other\.onClick\}/);
  assert.match(row, /onClick=\{onConfirm\}/);
  assert.doesNotMatch(row.slice(0, row.indexOf("<Button")), /<\/div>/, "nenhum botão fora da linha");
});
