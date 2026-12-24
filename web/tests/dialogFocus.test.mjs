import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { after, test } from "node:test";
import { createServer } from "vite";

// G981 e G982: o foco nas janelas de confirmação.
const vite = await createServer({ server: { middlewareMode: true, hmr: false }, appType: "custom", logLevel: "error" });
after(() => vite.close());
const { firstClickOnly, trapTab, FOCUSABLE } = await vite.ssrLoadModule("/src/components/ui/firstClick.ts");

// Uma janela de mentira: o foco, os botões e o que cada um faz com Enter ou clique.
function dialog(labels) {
  const page = { active: null, done: [] };
  const buttons = labels.map((label) => ({
    label,
    focus: (options) => {
      page.active = buttons.find((b) => b.label === label);
      page.options = options;
    },
  }));
  page.buttons = buttons;
  page.body = { label: "BODY" };
  page.enter = () => page.active?.label && page.active !== page.body && page.done.push(page.active.label);
  return page;
}

const press = (page, key, shiftKey = false) => {
  let prevented = false;
  trapTab({ key, shiftKey, preventDefault: () => (prevented = true) }, page.buttons, page.active);
  return prevented;
};

// A pergunta do mesmo pacote: Cancelar, a segunda saída e "Marcar os dois".
const together = () => dialog(["Cancelar", "Só este", "Marcar os dois"]);

test("G981: o 2º clique barrado devolve o foco a Cancelar, e o Enter seguinte não marca os dois", () => {
  const page = together();
  const [cancel, , both] = page.buttons;
  cancel.focus(); // a janela nasce em Cancelar
  both.focus(); // o mousedown do 2º clique leva o foco ao botão embaixo do ponteiro (Chrome 1024)
  let stopped = false;
  firstClickOnly({ detail: 2, stopPropagation: () => (stopped = true) }, cancel);
  assert.equal(stopped, true, "o 2º clique não chega ao botão");
  assert.equal(page.active, cancel, "o foco volta a Cancelar");
  page.enter();
  assert.deepEqual(page.done, ["Cancelar"], "o Enter logo depois só cancela");
});

test("G981: no Safari o 2º clique deixa o foco na página; ele também volta a Cancelar", () => {
  const page = together();
  const [cancel] = page.buttons;
  page.active = page.body;
  firstClickOnly({ detail: 2, stopPropagation: () => {} }, cancel);
  assert.equal(page.active, cancel);
  page.enter();
  assert.deepEqual(page.done, ["Cancelar"]);
});

test("G981: o 3º clique do mesmo gesto também volta a Cancelar", () => {
  const page = together();
  const [cancel, , both] = page.buttons;
  both.focus();
  firstClickOnly({ detail: 3, stopPropagation: () => {} }, cancel);
  assert.equal(page.active, cancel);
});

test("G981: o 1º clique, o Enter e o espaço não mexem no foco", () => {
  for (const detail of [0, 1]) {
    const page = together();
    const [cancel, , both] = page.buttons;
    both.focus();
    let stopped = false;
    firstClickOnly({ detail, stopPropagation: () => (stopped = true) }, cancel);
    assert.equal(stopped, false, `detail ${detail} passa`);
    assert.equal(page.active, both, `detail ${detail} deixa o foco onde está`);
  }
});

test("G981: sem botão seguro, o 2º clique continua barrado", () => {
  let stopped = false;
  firstClickOnly({ detail: 2, stopPropagation: () => (stopped = true) }, null);
  assert.equal(stopped, true);
});

test("G982: Tab gira dentro da janela e volta ao 1º depois do último", () => {
  const page = together();
  const [cancel, only, both] = page.buttons;
  cancel.focus();
  const seen = [];
  for (let i = 0; i < 4; i++) {
    assert.equal(press(page, "Tab"), true, "o navegador não move o foco sozinho");
    seen.push(page.active.label);
  }
  assert.deepEqual(seen, [only.label, both.label, cancel.label, only.label]);
});

test("G982: Shift+Tab gira para trás e vai do 1º ao último", () => {
  const page = together();
  const [cancel] = page.buttons;
  cancel.focus();
  const seen = [];
  for (let i = 0; i < 4; i++) {
    assert.equal(press(page, "Tab", true), true);
    seen.push(page.active.label);
  }
  assert.deepEqual(seen, ["Marcar os dois", "Só este", "Cancelar", "Marcar os dois"]);
});

test("G982: com o foco fora da janela (Safari), Tab entra em Cancelar e Shift+Tab no último", () => {
  const page = together();
  page.active = page.body;
  press(page, "Tab");
  assert.equal(page.active.label, "Cancelar");
  page.active = page.body;
  press(page, "Tab", true);
  assert.equal(page.active.label, "Marcar os dois");
});

test("G982: a janela que só informa tem 1 botão, e o Tab fica nele", () => {
  const page = dialog(["Fechar"]);
  page.buttons[0].focus();
  press(page, "Tab");
  assert.equal(page.active.label, "Fechar");
  press(page, "Tab", true);
  assert.equal(page.active.label, "Fechar");
});

test("G982: outras teclas não são presas", () => {
  for (const key of ["Escape", "Enter", " ", "ArrowRight"]) {
    const page = together();
    page.buttons[0].focus();
    assert.equal(press(page, key), false, key);
    assert.equal(page.active.label, "Cancelar", key);
  }
  const empty = dialog([]);
  assert.equal(press(empty, "Tab"), false, "sem botão, o Tab segue o navegador");
});

test("G981 e G982: o foco por script pede o anel no Safari e não rola a página", () => {
  const ring = { preventScroll: true, focusVisible: true };
  const page = together();
  const [cancel, , both] = page.buttons;
  both.focus();
  page.options = undefined;
  firstClickOnly({ detail: 2, stopPropagation: () => {} }, cancel);
  assert.equal(page.active, cancel);
  assert.deepEqual(page.options, ring, "a volta a Cancelar depois do 2º clique mostra o anel");
  for (const shift of [false, true]) {
    page.options = undefined;
    press(page, "Tab", shift);
    assert.deepEqual(page.options, ring, shift ? "Shift+Tab mostra o anel" : "Tab mostra o anel");
  }
  page.active = page.body;
  page.options = undefined;
  press(page, "Tab");
  assert.equal(page.active, cancel);
  assert.deepEqual(page.options, ring, "o Tab que entra na janela também mostra o anel");
});

test("G982: a lista de focáveis pega botões ligados e campos, e deixa de fora os desligados", () => {
  assert.match(FOCUSABLE, /(^|, )button:not\(\[disabled\]\)(,|$)/);
  assert.match(FOCUSABLE, /textarea:not\(\[disabled\]\)/);
  assert.match(FOCUSABLE, /input:not\(\[disabled\]\)/);
  assert.match(FOCUSABLE, /\[tabindex\]:not\(\[tabindex="-1"\]\)/);
});

test("a janela liga as duas coisas: o botão seguro no 2º clique e o Tab preso na janela de cima", () => {
  const src = readFileSync(new URL("../src/components/ui/confirm.tsx", import.meta.url), "utf8");
  assert.match(src, /onClickCapture=\{\(e\) => firstClickOnly\(e, safe\.current\)\}/);
  assert.match(src, /<Button ref=\{safe\} [^>]*onClick=\{onCancel\}>/, "o seguro é o Cancelar");
  assert.match(src, /ref=\{box\}\n\s*role="alertdialog"/);
  const key = src.slice(src.indexOf("const onKey"), src.indexOf('window.addEventListener("keydown", onKey)'));
  // G1065: o Esc e o Tab passam pelo dialogKey, que só deixa a janela de cima responder.
  assert.match(
    key,
    /dialogKey\(\n\s*e,\n\s*box\.current,\n\s*document\.querySelectorAll\('\[role="alertdialog"\]'\),\n\s*onCancel,\n\s*\(\) => Array\.from\(box\.current\?\.querySelectorAll<HTMLElement>\(FOCUSABLE\) \?\? \[\]\),\n\s*document\.activeElement,\n\s*\)/,
  );
  assert.doesNotMatch(src, /Escape|trapTab\(/, "a janela não trata Esc nem Tab por fora do dialogKey");
});
