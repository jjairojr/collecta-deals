import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { after, test } from "node:test";
import { createServer } from "vite";

// G1071: fechada a janela de cima, o foco vai ao botão seguro da janela que ficou, com o anel.
const vite = await createServer({ server: { middlewareMode: true, hmr: false }, appType: "custom", logLevel: "error" });
after(() => vite.close());
const { focusTopSafe } = await vite.ssrLoadModule("/src/components/ui/firstClick.ts");

// Uma página de mentira: as janelas abertas na ordem em que abriram e o foco. Cada janela
// guarda, ao abrir, as que já estavam embaixo, como o confirm.tsx. Fechar tira a janela da
// página e depois chama o focusTopSafe, como a limpeza do efeito.
function page() {
  const p = { open: [], focused: [], asked: [] };
  p.add = (name, items) => {
    const win = { name };
    win.items = items.map((item) => ({
      ...item,
      label: `${name}:${item.label}`,
      focus: (options) => p.focused.push({ label: `${name}:${item.label}`, options }),
    }));
    win.querySelector = (selector) => {
      p.asked.push(selector);
      return selector === "[data-safe]" ? (win.items.find((i) => i.safe) ?? null) : (win.items[0] ?? null);
    };
    win.below = p.open.filter((w) => w !== win);
    p.open.push(win);
    return win;
  };
  p.close = (win) => {
    p.open = p.open.filter((w) => w !== win);
    focusTopSafe(p.open, win.below);
  };
  return p;
}

const buttons = (...labels) => labels.map((label, i) => ({ label, safe: i === 0 }));
const RING = { preventScroll: true, focusVisible: true };

test("G1071: com 2 janelas, fechar a de cima leva o foco ao Cancelar da de baixo, com o anel", () => {
  const p = page();
  p.add("baixo", buttons("Cancelar", "Só este", "Marcar os dois"));
  const above = p.add("cima", buttons("Cancelar", "Apagar"));
  p.close(above);
  assert.deepEqual(p.focused, [{ label: "baixo:Cancelar", options: RING }]);
});

test("G1071: com 1 janela, fechar não mexe no foco, como hoje", () => {
  const p = page();
  const only = p.add("so", buttons("Cancelar", "Apagar"));
  p.close(only);
  assert.deepEqual(p.focused, []);
});

test("G1071: uma pergunta que abre no lugar da outra não ganha foco de novo nem anel", () => {
  const p = page();
  const first = p.add("primeira", buttons("Ficar", "Sair"));
  // No mesmo passo do React, a nova entra antes da limpeza da que saiu.
  const second = p.add("segunda", buttons("Ficar", "Sair mesmo"));
  p.open = p.open.filter((w) => w !== first);
  focusTopSafe(p.open, first.below);
  assert.deepEqual(p.focused, [], "a segunda já nasce no seu botão, sem anel");
  assert.equal(second.below.length, 1, "ela viu a primeira ao abrir");
  p.close(second);
  assert.deepEqual(p.focused, [], "e fechar a segunda, sozinha, também não");
});

test("G1071: com 3 janelas, cada fechamento leva o foco à que ficou em cima", () => {
  const p = page();
  const a = p.add("a", buttons("Cancelar", "Ok"));
  const b = p.add("b", buttons("Fechar"));
  const c = p.add("c", buttons("Cancelar", "Apagar"));
  p.close(c);
  p.close(b);
  p.close(a);
  assert.deepEqual(
    p.focused.map((f) => f.label),
    ["b:Fechar", "a:Cancelar"],
  );
});

test("G1071: fechar a de baixo, com a de cima aberta, deixa o foco onde está", () => {
  const p = page();
  const below = p.add("baixo", buttons("Cancelar", "Ok"));
  p.add("cima", buttons("Cancelar", "Apagar"));
  p.close(below);
  assert.deepEqual(p.focused, []);
});

test("G1071: o foco vai ao data-safe, e não ao 1º focável, quando o texto tem link antes", () => {
  const p = page();
  p.add("baixo", [{ label: "link do pedido" }, { label: "Cancelar", safe: true }, { label: "Devolver" }]);
  const above = p.add("cima", buttons("Fechar"));
  p.close(above);
  assert.deepEqual(p.asked, ["[data-safe]"]);
  assert.deepEqual(p.focused, [{ label: "baixo:Cancelar", options: RING }]);
});

test("G1071: sem botão seguro na janela que ficou, nada quebra", () => {
  const p = page();
  p.add("baixo", [{ label: "Ok" }]);
  const above = p.add("cima", buttons("Fechar"));
  assert.doesNotThrow(() => p.close(above));
  assert.deepEqual(p.focused, []);
  assert.doesNotThrow(() => focusTopSafe([], []));
});

test("G1071: o confirm.tsx marca o seguro e chama o focusTopSafe ao fechar", () => {
  const src = readFileSync(new URL("../src/components/ui/confirm.tsx", import.meta.url), "utf8");
  assert.match(src, /<Button ref=\{safe\} data-safe [^>]*onClick=\{onCancel\}>/, "o data-safe fica no Cancelar");
  assert.equal(src.match(/data-safe/g)?.length, 1, "só um botão seguro");
  const mount = src.slice(src.indexOf("useEffect(() => {"), src.indexOf("}, []);"));
  assert.match(mount, /safe\.current\?\.focus\(\{ preventScroll: true \}\);/, "a janela nasce no Cancelar, sem anel");
  assert.match(
    mount,
    /const below = Array\.from\(document\.querySelectorAll\('\[role="alertdialog"\]'\)\)\.filter\(\(d\) => d !== box\.current\);/,
    "ao abrir, guarda as que já estavam embaixo",
  );
  assert.match(
    mount,
    /return \(\) => queueMicrotask\(\(\) => focusTopSafe\(document\.querySelectorAll\('\[role="alertdialog"\]'\), below\)\);/,
    "ao fechar, depois que a janela sai da página",
  );
});
