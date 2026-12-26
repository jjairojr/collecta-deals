import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import { FOCUS_GAP_MS, onFocusBack } from "../src/focusReload.ts";

const page = readFileSync(new URL("../src/components/LigaSalesPage.tsx", import.meta.url), "utf8");

// G1238: a Liga Vendas relia a lista duas vezes a cada volta à aba (focus e
// visibilitychange). Agora usa o mesmo onFocusBack da tela Compras (G1233).
test("Liga Vendas relê pela onFocusBack, sem escuta própria de focus e visibilitychange", () => {
  assert.match(page, /import \{ onFocusBack \} from "\.\.\/focusReload";/);
  assert.match(page, /useEffect\(\(\) => onFocusBack\(\(\) => void load\(\)\), \[load\]\);/);
  assert.doesNotMatch(page, /addEventListener\("focus"/);
  assert.doesNotMatch(page, /addEventListener\("visibilitychange"/);
});

// O que a tela ganha, contado com a janela de mentira: o código antigo lia uma vez por
// evento; o novo, uma vez por volta, e nenhuma com a aba escondida.
function contar(listen) {
  const win = new EventTarget();
  const doc = new EventTarget();
  doc.visibilityState = "visible";
  let clock = 1_000_000;
  let reads = 0;
  listen(() => (reads += 1), win, doc, () => clock);
  const back = () => {
    win.dispatchEvent(new Event("focus"));
    doc.dispatchEvent(new Event("visibilitychange"));
  };
  clock += FOCUS_GAP_MS;
  back();
  const umaVolta = reads;
  clock += 2_000;
  back();
  const voltaLogo = reads - umaVolta;
  doc.visibilityState = "hidden";
  const antes = reads;
  clock += FOCUS_GAP_MS;
  win.dispatchEvent(new Event("focus"));
  doc.dispatchEvent(new Event("visibilitychange"));
  return { umaVolta, voltaLogo, escondida: reads - antes };
}

function antigo(load, win, doc) {
  const onFocus = () => {
    if (doc.visibilityState === "visible") {
      load();
    }
  };
  win.addEventListener("focus", onFocus);
  doc.addEventListener("visibilitychange", onFocus);
}

test("uma volta à aba: de 2 leituras para 1; volta em menos de 10 s: de 2 para 0", () => {
  assert.deepEqual(contar(antigo), { umaVolta: 2, voltaLogo: 2, escondida: 0 });
  assert.deepEqual(
    contar((load, win, doc, now) => onFocusBack(load, { win, doc, now })),
    { umaVolta: 1, voltaLogo: 0, escondida: 0 },
  );
});
