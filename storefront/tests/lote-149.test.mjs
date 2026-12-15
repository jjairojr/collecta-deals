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

const abertas = [];
globalThis.dataLayer = [];
globalThis.gtag = () => {};
process.env.NEXT_PUBLIC_GA_ID = "G-TESTE";
globalThis.window = globalThis;
globalThis.open = (...args) => void abertas.push(args);
// A volta do Mercado Pago, com o pagamento no endereço.
globalThis.location = new URL(`https://www.collectatcg.com.br/pedido/${ID}?r=success&payment_id=987`);

const React = (await import("react")).default;
const { renderToStaticMarkup } = await import("react-dom/server");
const { default: OrderStatusView } = await import("../components/checkout/OrderStatusView.tsx");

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

const CONVITE = "Sem conta, este link é o jeito de ver o pedido e o rastreio depois. Salve agora.";

test("149.1: pago e enviado mostram Guarde este pedido, entre o rastreio e os itens", () => {
  const ordem = (html, ...partes) => {
    const onde = partes.map((p) => html.indexOf(p));
    assert.ok(onde.every((n) => n > -1), `${partes} ${onde}`);
    assert.deepEqual([...onde].sort((a, b) => a - b), onde);
  };
  ordem(pagina(), "Recebemos seu pagamento", "Guarde este pedido", CONVITE, "COPIAR LINK DO PEDIDO", "SALVAR NO MEU WHATSAPP", "1× Carta");
  const enviado = pagina({ status: "shipped", trackingCode: "AA123456789BR" });
  ordem(enviado, "sm:grid-cols-2", "Código de rastreio", "Guarde este pedido", "1× Carta");
  ordem(pagina({ shipping: RETIRADA }), "Onde retirar", "COMO CHEGAR", "Guarde este pedido", "1× Carta");
  // Sem rastreio, uma caixa só: nada de meia coluna.
  assert.doesNotMatch(pagina(), /grid-cols-2/);
  assert.match(pagina({ status: "shipped" }), /Guarde este pedido/);
  for (const extra of [{ status: "delivered", trackingCode: "AA123456789BR" }, { status: "delivered", shipping: RETIRADA }, { status: "pending" }, { status: "expired" }, { status: "refunded" }, { status: "oversold" }]) {
    assert.doesNotMatch(pagina(extra), /Guarde este pedido|grid-cols-2/, JSON.stringify(extra));
  }
});

test("149.1: com a conta aberta, aponta para Meus pedidos", () => {
  globalThis.conta = { status: "ready", user: { id: "conta-1" } };
  const html = pagina();
  assert.match(texto(html), /Pedido feito com a conta aberta também fica em ¦Meus pedidos¦\./);
  assert.match(html, /href="\/conta\/pedidos"/);
  assert.ok(!html.includes(CONVITE));
});

test("149.1: copia e manda o link sem a query do Mercado Pago; nada medido leva o pedido", async () => {
  const { default: SaveOrderBox } = await import("../components/checkout/SaveOrderBox.tsx");
  const caixa = SaveOrderBox({ number: 1234 }).props.children;
  const copiar = caixa.find((c) => c?.props?.label === "COPIAR LINK DO PEDIDO").props;
  const salvar = caixa.find((c) => c?.type === "button").props;
  const link = `https://www.collectatcg.com.br/pedido/${ID}`;
  assert.equal(copiar.text, link);
  abertas.length = 0;
  dataLayer.length = 0;
  salvar.onClick();
  copiar.onCopied();
  const [[url, alvo, opcoes]] = abertas;
  assert.equal(abertas.length, 1);
  assert.equal(new URL(url).origin + new URL(url).pathname, "https://wa.me/");
  assert.equal(new URL(url).searchParams.get("text"), `Meu pedido #1234 na Collecta: ${link}`);
  assert.deepEqual([alvo, opcoes], ["_blank", "noopener,noreferrer"]);
  const medido = JSON.stringify(dataLayer);
  assert.match(medido, /pedido_salvar_link.*whatsapp.*pedido_salvar_link.*copy_link/);
  assert.doesNotMatch(medido, new RegExp(`1234|${ID}`));
  assert.match(le("components/account/CopyButton.tsx"), /writeText\(text\); .*onCopied\?\.\(\); setDone\(true\)/);
  assert.doesNotMatch(le("components/checkout/SaveOrderBox.tsx"), /localStorage|sessionStorage|cookie/);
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

test("149.5: entrar para ver Meus pedidos avisa do pedido feito sem conta", async () => {
  const { default: EntrarPage } = await import("../app/conta/entrar/page.tsx");
  const abrir = async (sp) => renderToStaticMarkup(await EntrarPage({ searchParams: Promise.resolve(sp) }));
  const AVISO = "Comprou sem conta? Esse pedido não aparece aqui. Abra pelo link do pedido ou fale com a gente no ¦WhatsApp¦.";
  const html = await abrir({ next: "/conta/pedidos" });
  assert.ok(texto(html).includes(`Entrar na sua conta¦${AVISO}¦`), texto(html));
  assert.match(html, /<a href="https:\/\/wa\.me\/\d+\?text=[^"]+"[^>]*>WhatsApp<\/a>/);
  for (const sp of [{}, { next: "/conta" }, { next: "/checkout" }, { next: "//fora.example/conta/pedidos" }]) {
    assert.ok(!(await abrir(sp)).includes("Comprou sem conta?"), JSON.stringify(sp));
  }
  assert.match(le("app/conta/entrar/page.tsx"), /origin="entrar_pedidos"/);
});
