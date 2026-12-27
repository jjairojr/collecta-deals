// G1288-G1323 (letra grande 26/12): as peças da tela desenhadas de verdade, com dados inventados,
// para comparar com a main a 100%. Os componentes vêm por "@/", então quem resolve "@/" decide se
// é a árvore de hoje (hooks.mjs) ou outra.
import "./hooks.mjs";
import { readFileSync } from "node:fs";
import { registerHooks } from "node:module";
import { fileURLToPath } from "node:url";
import ts from "typescript";

const faz = (fonte) => ({ url: `data:text/javascript,${encodeURIComponent(fonte)}`, shortCircuit: true });
registerHooks({
  resolve(spec, ctx, next) {
    if (spec === "next/link") {
      return faz(`import { createElement } from ${JSON.stringify(import.meta.resolve("react"))};
        export default ({ href, children, prefetch, ...p }) => createElement("a", { href, ...p }, children);`);
    }
    if (spec === "next/image") {
      return faz(`import { createElement } from ${JSON.stringify(import.meta.resolve("react"))};
        export default ({ unoptimized, ...p }) => createElement("img", p);`);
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

export async function telas() {
  const { createElement: h } = await import("react");
  const { renderToStaticMarkup: html } = await import("react-dom/server");
  const { default: BuyBar } = await import("@/components/product/BuyBar");
  const { default: CheckoutHeader } = await import("@/components/chrome/CheckoutHeader");
  const { default: Field } = await import("@/components/checkout/Field");
  const { StepIndicator, StepCard, ReviewBlock, ChoiceCard } = await import("@/components/checkout/steps");
  const n = () => {};
  const botao = h("button", null, "COMPRAR AGORA");
  const campo = (p) => html(h(Field, { label: "Seu CEP", name: "cep", value: "", onChange: n, ...p }));
  const cartao = (p) =>
    html(
      h(ChoiceCard, {
        title: "Retirar em Goiânia",
        lines: ["Linha um", "Linha dois"],
        price: "Grátis",
        note: "Uma nota",
        selected: false,
        onSelect: n,
        ...p,
      }),
    );
  return {
    barra: html(h(BuyBar, { title: "Booster inventado", price: "R$ 55,90", priceNote: "no Pix" }, botao)),
    barraSaida: html(h(BuyBar, { title: "Booster inventado", shipping: "Sai em março", price: "R$ 55,90" }, botao)),
    topo: html(h(CheckoutHeader)),
    passos: html(h(StepIndicator, { current: 2, reached: 3, onGo: n })),
    etapa: html(h(StepCard, { step: 1, title: "Para onde vai?" }, h("p", null, "Conteúdo"))),
    revisao: html(h(ReviewBlock, { title: "Seus dados", onEdit: n }, h("p", null, "Fulano"))),
    escolha: cartao({}),
    escolhaSr: cartao({ srLabel: "Retirar em Goiânia-GO, grátis" }),
    campo: campo({}),
    campoGrande: campo({ large: true, placeholder: "00000-000" }),
    campoCabe: campo({ fitLarge: true }),
    campoGrandeCabe: campo({ large: true, fitLarge: true, placeholder: "00000-000" }),
  };
}
