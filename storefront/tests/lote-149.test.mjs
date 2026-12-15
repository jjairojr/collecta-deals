import "./hooks.mjs";
import test, { beforeEach } from "node:test";
import assert from "node:assert/strict";
import { registerHooks } from "node:module";
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import ts from "typescript";

// Lote 149: a página do pedido não promete o que a loja não faz, e ajuda a guardar o link.
// Textos do Designer (design.md, "Rodada (12/12): pós-compra"). As telas rodam de verdade,
// com o pedido, a conta e o carrinho de exemplo.
const le = (f) => readFileSync(new URL(`../${f}`, import.meta.url), "utf8").replace(/\s+/g, " ");
const falso = (code) => ({ url: `data:text/javascript,${encodeURIComponent(code)}`, shortCircuit: true });

registerHooks({
  resolve(spec, ctx, next) {
    if (spec === "@/lib/cart") {
      return falso("export const useCart = () => ({ settle() {} })");
    }
    if (spec === "@/lib/account") {
      return falso("export const useAccount = () => globalThis.conta");
    }
    if (spec === "next/navigation") {
      return falso("export const useRouter = () => ({ push() {} })");
    }
    if (spec === "next/link") {
      return next("next/link.js", ctx);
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

const React = (await import("react")).default;
const { renderToStaticMarkup } = await import("react-dom/server");
const { default: OrderStatusView } = await import("../components/checkout/OrderStatusView.tsx");

const ID = "0123456789abcdef";
const CORREIOS = { serviceID: 1, serviceName: "PAC", company: "Correios", priceBRL: 20, deliveryDays: 5 };
const JADLOG = { ...CORREIOS, serviceID: 3, serviceName: ".Package", company: "Jadlog" };
const RETIRADA = { ...CORREIOS, serviceID: -1, serviceName: "Retirar em mãos", company: "Goiânia" };
const JUNTAR = { ...CORREIOS, serviceID: -2, serviceName: "Junto", company: "pedido #12" };
const PEDIDO = {
  id: ID,
  number: 1234,
  status: "paid",
  firstName: "Ana",
  createdAt: "2026-12-14T15:00:00Z",
  expiresAt: "2026-12-14T17:00:00Z",
  lines: [{ name: "Carta", kind: "single", qty: 1, unitBRL: 10 }],
  totals: { itemsBRL: 10, shippingBRL: 20, discountBRL: 0, totalBRL: 30 },
  shipping: CORREIOS,
};

beforeEach(() => {
  globalThis.conta = { status: "anon", user: null };
});

/** A página com este pedido já aberto: o primeiro estado vazio é o pedido, e a fase é "ready". */
function pagina(extra = {}) {
  const interno = React.__CLIENT_INTERNALS_DO_NOT_USE_OR_WARN_USERS_THEY_CANNOT_UPGRADE;
  const antes = interno.H;
  let n = 0;
  interno.H = {
    useState: (inicial) => [n++ === 0 ? { ...PEDIDO, ...extra } : inicial === "loading" ? "ready" : typeof inicial === "function" ? inicial() : inicial, () => {}],
    useRef: (inicial) => ({ current: inicial }),
    useEffect: () => {},
    useCallback: (f) => f,
    useMemo: (f) => f(),
  };
  let arvore;
  try {
    arvore = OrderStatusView({ id: ID });
  } finally {
    interno.H = antes;
  }
  return renderToStaticMarkup(arvore);
}
const texto = (html) => html.replace(/<[^>]+>/g, "¦").replace(/¦+/g, "¦").replace(/&amp;/g, "&");

test("149.2: pendente que demora: não pague de novo, e nenhuma promessa de e-mail", () => {
  const tela = le("components/checkout/OrderStatusView.tsx");
  assert.ok(
    tela.includes(
      "Está demorando mais que o normal. Se você já pagou, não pague de novo: o pagamento ainda pode cair, e esta página muda sozinha.",
    ),
  );
  for (const f of ["components/checkout/OrderStatusView.tsx", "lib/order-waiting.ts", "lib/order-situation.ts", "lib/refused-text.ts"]) {
    assert.doesNotMatch(le(f), /e-mail|avisamos por/i, f);
  }
});

test("149.6: rastreio fora dos Correios diz em que site consultar, sem link para fora", () => {
  const consulte = (extra) => /Copie o código e consulte no site da [^¦]*/.exec(texto(pagina({ status: "shipped", ...extra })))?.[0];
  const fora = pagina({ status: "shipped", shipping: JADLOG, trackingCode: "10000000000001" });
  assert.equal(consulte({ shipping: JADLOG, trackingCode: "10000000000001" }), "Copie o código e consulte no site da Jadlog.");
  assert.ok(fora.indexOf("COPIAR CODIGO") < fora.indexOf("Copie o código"));
  assert.doesNotMatch(fora, /href="https?:\/\/(?!wa\.me)/);
  // Correios: igual a antes. O código manda, mesmo com outra transportadora no pedido.
  assert.equal(consulte({ trackingCode: "AA123456789BR" }), undefined);
  assert.equal(consulte({ shipping: JADLOG, trackingCode: "AA123456789BR" }), undefined);
  assert.match(pagina({ status: "shipped", trackingCode: "AA123456789BR" }), /RASTREAR ENTREGA/);
  // Sem nome de transportadora que sirva, sem frase: nunca "no site da pedido #12".
  assert.equal(consulte({ shipping: JUNTAR, trackingCode: "10000000000001" }), undefined);
  assert.equal(consulte({ trackingCode: "10000000000001" }), undefined);
  assert.equal(consulte({ shipping: { ...JADLOG, company: " " }, trackingCode: "10000000000001" }), undefined);
});
