import "./hooks.mjs";
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

const ler = (f) => readFileSync(new URL(`../${f}`, import.meta.url), "utf8");
const aviso = ler("components/cart/CartToast.tsx");

// Lote 55 (G168, G703): o aviso do carrinho sai de cima dos botões.
test("só o mouse segura o aviso aberto: o toque do iPhone não conta", () => {
  assert.match(aviso, /onPointerEnter=\{\(e\) => setHover\(e\.pointerType === "mouse"\)\}/);
  assert.match(aviso, /onPointerLeave=\{\(\) => setHover\(false\)\}/);
  assert.doesNotMatch(aviso, /onMouse(Enter|Leave)/);
});
