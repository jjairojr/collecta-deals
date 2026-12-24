import assert from "node:assert/strict";
import { after, test } from "node:test";
import { createServer } from "vite";

// G1065: com duas janelas de confirmação abertas, só a de cima responde ao teclado.
const vite = await createServer({ server: { middlewareMode: true, hmr: false }, appType: "custom", logLevel: "error" });
after(() => vite.close());
const { dialogKey } = await vite.ssrLoadModule("/src/components/ui/firstClick.ts");

// Uma página de mentira: as janelas abertas na ordem em que abriram, o foco e o que fechou.
// Cada janela escuta a tecla na página, como o confirm.tsx. O onCancel só anota: no React a
// janela some depois, então durante a mesma tecla as duas seguem abertas.
function page() {
  const p = { open: [], wins: [], active: null, cancelled: [] };
  p.add = (name, labels) => {
    const win = { name, box: { name } };
    win.buttons = labels.map((label) => ({
      label: `${name}:${label}`,
      focus: () => (p.active = win.buttons.find((b) => b.label === `${name}:${label}`)),
    }));
    win.onKey = (e) =>
      dialogKey(e, win.box, p.open, () => p.cancelled.push(name), () => win.buttons, p.active);
    p.open.push(win.box);
    p.wins.push(win);
    win.buttons[0].focus(); // a janela nasce em Cancelar
    return win;
  };
  p.close = (win) => {
    p.open = p.open.filter((b) => b !== win.box);
    p.wins = p.wins.filter((w) => w !== win);
  };
  // Manda a tecla a todas as janelas, na ordem em que escutam. Devolve quantas a seguraram.
  p.key = (key, shiftKey = false, order = p.wins) => {
    let held = 0;
    const e = { key, shiftKey, preventDefault: () => held++ };
    for (const w of order) {
      w.onKey(e);
    }
    return held;
  };
  return p;
}

const twoOpen = () => {
  const p = page();
  const below = p.add("baixo", ["Cancelar", "Só este", "Marcar os dois"]);
  const above = p.add("cima", ["Cancelar", "Apagar"]);
  return { p, below, above };
};

test("G1065: com 2 janelas, o Esc fecha só a de cima", () => {
  const { p, below, above } = twoOpen();
  p.key("Escape");
  assert.deepEqual(p.cancelled, ["cima"], "a de baixo não fecha junto");
  // A de baixo pode voltar a escutar depois da de cima, quando o React troca o onCancel.
  p.cancelled = [];
  p.key("Escape", false, [above, below]);
  assert.deepEqual(p.cancelled, ["cima"], "a ordem de escuta não muda nada");
});

test("G1065: com 2 janelas, o Tab fica preso só na de cima", () => {
  const { p } = twoOpen();
  const seen = [];
  for (let i = 0; i < 3; i++) {
    assert.equal(p.key("Tab"), 1, "só uma janela segura o Tab");
    seen.push(p.active.label);
  }
  assert.deepEqual(seen, ["cima:Apagar", "cima:Cancelar", "cima:Apagar"]);
});

test("G1065: fechada a de cima, a de baixo segue com o foco preso e volta a ouvir o Esc", () => {
  const { p, below, above } = twoOpen();
  p.key("Escape");
  p.close(above);
  below.buttons[0].focus(); // o foco volta para a janela que ficou
  const seen = [];
  for (let i = 0; i < 4; i++) {
    assert.equal(p.key("Tab"), 1);
    seen.push(p.active.label);
  }
  assert.deepEqual(seen, ["baixo:Só este", "baixo:Marcar os dois", "baixo:Cancelar", "baixo:Só este"]);
  assert.equal(p.key("Tab", true), 1);
  assert.equal(p.active.label, "baixo:Cancelar", "Shift+Tab também fica nela");
  p.active = null; // foco fora da janela (Safari): o Tab entra nela de novo
  p.key("Tab");
  assert.equal(p.active.label, "baixo:Cancelar");
  p.key("Escape");
  assert.deepEqual(p.cancelled, ["cima", "baixo"], "o 2º Esc fecha a de baixo");
});

test("G1065: com 1 janela, nada muda: Esc fecha, Tab gira e as outras teclas passam", () => {
  const p = page();
  p.add("so", ["Cancelar", "Só este", "Marcar os dois"]);
  const seen = [];
  for (let i = 0; i < 4; i++) {
    assert.equal(p.key("Tab"), 1);
    seen.push(p.active.label);
  }
  assert.deepEqual(seen, ["so:Só este", "so:Marcar os dois", "so:Cancelar", "so:Só este"]);
  for (const key of ["Enter", " ", "ArrowRight", "a"]) {
    assert.equal(p.key(key), 0, key);
  }
  assert.deepEqual(p.cancelled, [], "só o Esc fecha");
  assert.equal(p.key("Escape"), 0, "o Esc não segura a tecla, como antes");
  assert.deepEqual(p.cancelled, ["so"], "1 Esc, 1 fechamento");
});

test("G1065: a janela que já saiu da página não responde", () => {
  const p = page();
  const win = p.add("so", ["Fechar"]);
  const held = { n: 0 };
  const e = { key: "Escape", shiftKey: false, preventDefault: () => held.n++ };
  dialogKey(e, win.box, [], () => p.cancelled.push("fora"), () => win.buttons, p.active);
  dialogKey(e, null, [], () => p.cancelled.push("sem caixa"), () => [], null);
  assert.deepEqual(p.cancelled, []);
});
