import "./hooks.mjs";
import { registerHooks } from "node:module";
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import ts from "typescript";

// Lote 205: sair do Instagram ou do Facebook para pagar no cartão sem perder a entrega.

// Lidos na importação da medição: antes de qualquer import de componente.
process.env.NEXT_PUBLIC_GA_ID = "G-TESTE";
process.env.NEXT_PUBLIC_META_PIXEL_ID = "123";
process.env.NODE_ENV = "production";

registerHooks({
  load(url, ctx, next) {
    if (url.startsWith("file:") && url.endsWith(".tsx")) {
      const { outputText } = ts.transpileModule(readFileSync(new URL(url), "utf8"), {
        compilerOptions: { module: ts.ModuleKind.ESNext, target: ts.ScriptTarget.ES2022, jsx: ts.JsxEmit.ReactJSX },
      });
      return { format: "module", source: outputText, shortCircuit: true };
    }
    return next(url, ctx);
  },
});

const { COPY_LINK, LINK_COPIED, showCardPath, stepCardText } = await import("../lib/inapp.ts");
const { default: InAppCardNotice } = await import("../components/checkout/InAppCardNotice.tsx");
const { renderToStaticMarkup } = await import("react-dom/server");
const { createElement } = await import("react");
const view = readFileSync(new URL("../components/checkout/CheckoutView.tsx", import.meta.url), "utf8");

const aviso = (props) =>
  renderToStaticMarkup(
    createElement(InAppCardNotice, {
      app: "instagram",
      ios: false,
      tried: false,
      copied: false,
      onOpenBrowser() {},
      onCopy() {},
      onChoosePix() {},
      ...props,
    }),
  );
const texto = (html) => html.replace(/<[^>]+>/g, "").replace(/&amp;/g, "&");
const caixa = (html) => /<p data-caixa-menu[^>]*>(.*?)<\/p>/.exec(html);
const MENU =
  "Toque em ⋯ no canto de cima da tela e escolha “Abrir no navegador externo”. Vai só o carrinho, sem a entrega e os dados.";

// Item 2 (G665): pelo botão vão o carrinho, a entrega e os dados; pelo ⋯ e pelo link, só o carrinho.
test("iPhone: a caixa do ⋯ fica entre o botão do cartão e o do Pix, antes e depois de tocar", () => {
  for (const tried of [false, true]) {
    const html = aviso({ ios: true, tried });
    const box = caixa(html);
    assert.ok(box, `tried=${tried}`);
    assert.equal(
      texto(box[1]),
      tried ? `Não abriu? ${MENU}` : `Se o botão não abrir, ${MENU[0].toLowerCase()}${MENU.slice(1)}`,
    );
    assert.ok(html.indexOf("PAGAR COM CARTÃO") < box.index && box.index < html.indexOf("PAGAR NO PIX AQUI"));
    assert.ok(html.indexOf(COPY_LINK) > html.indexOf("PAGAR NO PIX AQUI"));
    // A frase aparece uma vez só.
    assert.equal(html.split("Abrir no navegador externo").length, 2);
    // Em tela larga, embaixo dos dois botões. O ⋯ não é botão.
    assert.match(box[0], /sm:order-last sm:col-span-2/);
    assert.doesNotMatch(box[1], /<button/);
  }
});

test("Android: nada do ⋯ antes de tocar, e nunca a caixa", () => {
  const antes = aviso({});
  assert.doesNotMatch(antes, /navegador externo|data-caixa-menu/);
  assert.ok(!antes.includes(COPY_LINK));
  const depois = aviso({ tried: true });
  assert.equal(caixa(depois), null);
  assert.ok(texto(depois).includes(`Não abriu? ${MENU}`));
  assert.ok(depois.indexOf("navegador externo") > depois.indexOf("PAGAR NO PIX AQUI"));
});

test("no passo 3, nem o ⋯ nem o link prometem a entrega e os dados", () => {
  for (const app of ["instagram", "facebook"]) {
    for (const ios of [true, false]) {
      for (const copied of [false, true]) {
        const html = texto(aviso({ app, ios, copied, tried: true }));
        assert.doesNotMatch(html, /vai junto|vão junto/);
        assert.ok(html.includes(copied ? LINK_COPIED : COPY_LINK));
        assert.ok(html.includes(stepCardText(app)));
      }
    }
  }
  assert.equal(COPY_LINK, "Ou copie o link (só o carrinho)");
  assert.equal(LINK_COPIED, "Link copiado, só com o carrinho. Cole no Safari ou no Chrome.");
  assert.match(stepCardText("facebook"), /^Aqui dentro do Facebook, /);
});

// Telas de mentira: só as medidas que a conta lê.
const tela = ({ top, bottom }) => {
  const calls = [];
  return {
    calls,
    button: { getBoundingClientRect: () => ({ top }) },
    box: { style: {}, getBoundingClientRect: () => ({ bottom }), scrollIntoView: (o) => calls.push(o) },
  };
};

test("a rolagem para com a caixa 12 px acima da barra, e não mexe com tudo à vista", () => {
  const atras = tela({ top: 700, bottom: 883 });
  assert.equal(showCardPath(atras.button, atras.box, 143, 699, false), true);
  assert.deepEqual(atras.calls, [{ block: "end", behavior: "smooth" }]);
  assert.equal(atras.box.style.scrollMarginBottom, "155px");

  const acima = tela({ top: -10, bottom: 200 });
  assert.equal(showCardPath(acima.button, acima.box, 143, 699, true), true);
  // "Reduzir movimento": sem animação.
  assert.deepEqual(acima.calls, [{ block: "end", behavior: "instant" }]);

  const vista = tela({ top: 360, bottom: 543 });
  assert.equal(showCardPath(vista.button, vista.box, 143, 699, false), false);
  assert.deepEqual(vista.calls, []);
});

test("a rolagem só sai do toque em cartão e do botão que não abriu, no iPhone dentro do app", () => {
  assert.match(view, /const askCardPath = \(\) => \{\s*if \(inApp && ios\) \{/);
  // O pedido de rolagem: a definição, o toque em cartão e o ABRIR que não saiu.
  assert.equal(view.split("askCardPath").length - 1, 3);
  assert.match(view, /setPayment\("card"\);\s*askCardPath\(\);\s*\}\}/);
  assert.match(view, /if \(ios && document\.getElementById\("inapp-card-notice"\)\) \{\s*askCardPath\(\);\s*return;/);
  assert.equal(view.split("setPathShown(").length - 1, 1);
  assert.match(view, /\}, \[pathShown\]\);/);
  // Só rola: o foco continua no cartão escolhido.
  const efeito = view.slice(view.indexOf("const note = pathShown > 0"), view.indexOf("}, [pathShown]);"));
  assert.doesNotMatch(efeito, /focus\(/);
  // Android e aviso do passo 1: a rolagem de antes.
  assert.match(view, /getElementById\("inapp-early-notice"\)\)\?\.scrollIntoView\(\{\s*behavior: "smooth",\s*block: "center",/);
});

// Item 1 (G664): lá fora, os dados podem chegar antes do carrinho do link. A conferência com as
// duas ordens de chegada é no navegador: review/lotes/lote-205-teste/chegada.cjs.
test("enquanto o carrinho do link carrega, a cotação não zera a entrega do rascunho", () => {
  const at = view.indexOf("// Com a retirada marcada os fretes continuam na lista;");
  const efeito = view.slice(view.lastIndexOf("useEffect(() => {", at), view.indexOf("let cancelled = false;", at));
  // Espera antes de zerar; o CEP apagado e o "juntar" continuam zerando.
  assert.match(efeito, /^useEffect\(\(\) => \{[^{}]*if \(importing\) \{\s*return;\s*\}/);
  assert.ok(efeito.indexOf("if (importing)") < efeito.indexOf("setCarrierID(null)"));
  assert.match(efeito, /if \(joining \|\| !hasCEP \|\| payloadLines\.length === 0\) \{\s*setCarriers\(null\);\s*setCarrierID\(null\);/);
  // Refaz quando o carrinho chega, e o carregando acaba também quando ele não vem.
  assert.match(view, /\}, \[importing, joining, hasCEP, cepDigits, payloadLines, payment, quoteTries, cap\]\);/);
  assert.match(view, /\.catch\(\(\) => setLinkNote\(LINK_EXPIRED\)\)\s*\.finally\(\(\) => \{\s*setImporting\(false\);/);
});

// Item 3 (G664): medir quem chega com os dados e volta à Entrega, e por quê.
test("a volta à Entrega tem marca própria: só o app e o motivo", async () => {
  const fb = [];
  globalThis.window = {
    location: new URL("https://www.collectatcg.com.br/checkout"),
    dataLayer: [],
    gtag: () => {},
    fbq: (...a) => fb.push(a),
    __collectaMedir: true,
  };
  const { trackInAppExitBack } = await import(`../lib/analytics.ts?p=${Math.random()}`);
  trackInAppExitBack("instagram", "entrega_sumiu");
  trackInAppExitBack("facebook", "nao_cotou");
  const eventos = globalThis.window.dataLayer.filter((e) => e[0] === "event").map((e) => [e[1], e[2]]);
  delete globalThis.window;
  assert.deepEqual(eventos, [
    ["inapp_exit_back", { inapp_browser: "instagram", result: "entrega_sumiu" }],
    ["inapp_exit_back", { inapp_browser: "facebook", result: "nao_cotou" }],
  ]);
  assert.equal(fb.length, 0);
  // Um lugar só, e só quando a entrega do rascunho não está na cotação nova.
  assert.equal(view.split("trackInAppExitBack(").length - 1, 1);
  assert.match(
    view,
    /restored\.current = false;\s*if \(!chosen\) \{\s*if \(exitFrom\) \{\s*trackInAppExitBack\(exitFrom, quoteError \? "nao_cotou" : "entrega_sumiu"\);/,
  );
});

// Item 5 (G669): com o CEP recusado não há forma de envio para escolher de novo.
test("rascunho com CEP recusado: o aviso fala do CEP, não de frete que mudou", () => {
  const volta = view.slice(view.indexOf("if (!restored.current || quoting || carriers === null)"));
  const efeito = volta.slice(0, volta.indexOf("]);"));
  // Os três textos (falha, CEP recusado, opções novas) são os de cep-recusado.test.mjs.
  assert.match(efeito, /setNotice\(shippingChangedNotice\(quoteError, carriers\.length, cepDigits\)\);/);
  assert.doesNotMatch(efeito, /O valor do frete mudou/);
});
