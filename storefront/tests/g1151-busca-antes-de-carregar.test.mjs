import "./hooks.mjs";
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { registerHooks } from "node:module";
import { fileURLToPath } from "node:url";
import ts from "typescript";

// G1151: quem digita na busca antes de a página carregar e aperta Enter depois tem que cair
// na busca do que digitou, nas 2 caixas (a do topo e a do corpo, na página 404).
//
// Sem navegador, o teste faz o papel do React na hidratação: a 1ª passada usa o termo do
// servidor (vazio), o campo de verdade já tem o texto digitado e os efeitos rodam na ordem
// em que o componente os declara, como no React. Depois confere o que a caixa mostra e para
// onde o Enter leva.
const REACT = import.meta.resolve("react");
const faz = (fonte) => ({ url: `data:text/javascript,${encodeURIComponent(fonte)}`, shortCircuit: true });
const COM_REACT_DE_MENTIRA = /\/(components\/chrome\/Header\.tsx|components\/ui\/SearchBox\.tsx|lib\/use-site-search\.ts)$/;

const R = (globalThis.__g1151 = { slots: [], i: 0, effects: [], field: null, searched: "", pushed: [], tracked: [] });
registerHooks({
  resolve(spec, ctx, next) {
    if (spec === "react" && COM_REACT_DE_MENTIRA.test(ctx.parentURL ?? "")) {
      return faz(
        `export * from "${REACT}";` +
          "const R = globalThis.__g1151;" +
          "export function useState(init) { const k = R.i++; if (!(k in R.slots)) R.slots[k] = init;" +
          "  return [R.slots[k], (v) => { R.slots[k] = typeof v === 'function' ? v(R.slots[k]) : v; }]; }" +
          "export function useEffect(fn) { R.effects.push(fn); }" +
          "export function useRef() { return { current: R.field }; }" +
          "export function useSyncExternalStore() { return R.searched; }",
      );
    }
    if (spec === "next/navigation") {
      return faz("export const useRouter = () => ({ push: (to) => globalThis.__g1151.pushed.push(to) });");
    }
    if (spec === "next/link") {
      return faz(`import { createElement } from "${REACT}"; export default ({ href, children, ...r }) => createElement('a', { href, ...r }, children);`);
    }
    if (spec === "next/image") {
      return faz(`import { createElement } from "${REACT}"; export default ({ src, alt }) => createElement('img', { src, alt });`);
    }
    if (spec === "@/lib/cart") {
      return faz("export const useCart = () => ({ count: 0 });");
    }
    if (spec === "@/lib/account") {
      return faz("export const useAccount = () => ({ status: 'anon', user: null });");
    }
    if (spec === "@/lib/analytics") {
      return faz("export const trackSearch = (t) => globalThis.__g1151.tracked.push(t);");
    }
    if (/^next\/[a-z-]+$/.test(spec) && spec !== "next/server") {
      return next(`${spec}.js`, ctx);
    }
    return next(spec, ctx);
  },
  load(url, ctx, next) {
    if (!url.endsWith(".tsx")) {
      return next(url, ctx);
    }
    const { outputText } = ts.transpileModule(readFileSync(fileURLToPath(url), "utf8"), {
      compilerOptions: { jsx: ts.JsxEmit.ReactJSX, module: ts.ModuleKind.ESNext, target: ts.ScriptTarget.ES2022 },
    });
    return { format: "module", source: outputText, shortCircuit: true };
  },
});

// O que o fechar teclado do celular lê; aqui não há campo com foco.
globalThis.HTMLInputElement = class {};
globalThis.document = { activeElement: null };
globalThis.window = { ...(globalThis.window ?? {}), matchMedia: () => ({ matches: false }) };

const { default: Header } = await import("../components/chrome/Header.tsx");
const { default: SearchBox } = await import("../components/ui/SearchBox.tsx");
const { typedTerm } = await import("../lib/use-site-search.ts");

function acha(no, tipo) {
  if (!no || typeof no !== "object") {
    return null;
  }
  if (Array.isArray(no)) {
    for (const filho of no) {
      const achado = acha(filho, tipo);
      if (achado) {
        return achado;
      }
    }
    return null;
  }
  if (no.type === tipo) {
    return no;
  }
  return acha(no.props?.children, tipo);
}

function passada(Componente) {
  R.i = 0;
  R.effects = [];
  const arvore = Componente();
  const efeitos = R.effects;
  return { arvore, rodaEfeitos: () => efeitos.forEach((fn) => fn()) };
}

/** Carrega a caixa com `digitado` já no campo e devolve a 1ª passada e a seguinte. */
function carrega(Componente, digitado, { searched = "" } = {}) {
  R.slots = [];
  R.pushed = [];
  R.tracked = [];
  R.searched = searched;
  R.field = { value: digitado };
  const primeira = passada(Componente);
  primeira.rodaEfeitos();
  const depois = passada(Componente);
  return { primeira: primeira.arvore, depois: depois.arvore };
}

const form = { elements: { namedItem: (nome) => (nome === "q" ? R.field : null) } };
const envia = (arvore) =>
  acha(arvore, "form").props.onSubmit({ preventDefault() {}, currentTarget: form });

for (const [nome, Caixa] of [
  ["topo (Header)", Header],
  ["corpo (SearchBox, página 404)", SearchBox],
]) {
  test(`G1151 ${nome}: o texto digitado antes de carregar fica na caixa`, () => {
    const { depois } = carrega(Caixa, "op10 045");
    assert.equal(acha(depois, "input").props.value, "op10 045");
  });

  test(`G1151 ${nome}: Enter logo ao carregar leva à busca do que foi digitado`, () => {
    const { primeira } = carrega(Caixa, "op10 045");
    envia(primeira);
    assert.deepEqual(R.pushed, ["/buscar?q=op10+045"]);
    assert.deepEqual(R.tracked, ["op10 045"]);
  });

  test(`G1151 ${nome}: Enter depois de carregar também`, () => {
    const { depois } = carrega(Caixa, "op10 045");
    envia(depois);
    assert.deepEqual(R.pushed, ["/buscar?q=op10+045"]);
  });

  test(`G1151 ${nome}: sem nada digitado, segue vazio e o Enter abre as cartas, como antes`, () => {
    const { depois } = carrega(Caixa, "");
    assert.equal(acha(depois, "input").props.value, "");
    envia(depois);
    assert.deepEqual(R.pushed, ["/singles"]);
    assert.deepEqual(R.tracked, []);
  });
}

test("G1151 topo: na página de resultado, sem nada digitado, a caixa mostra o termo buscado", () => {
  const { depois } = carrega(Header, "", { searched: "pikachu" });
  assert.equal(acha(depois, "input").props.value, "pikachu");
});

test("G1151: o termo vem do campo q do formulário", () => {
  assert.equal(typedTerm({ elements: { namedItem: (n) => (n === "q" ? { value: " zard " } : null) } }), " zard ");
  assert.equal(typedTerm({ elements: { namedItem: () => null } }), "");
});
