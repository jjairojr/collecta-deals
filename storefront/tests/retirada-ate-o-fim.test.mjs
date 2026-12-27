import "./hooks.mjs";
import test from "node:test";
import assert from "node:assert/strict";
import { registerHooks } from "node:module";
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import ts from "typescript";

// Lote 216 (G692): com a retirada marcada, o checkout diz "Goiânia-GO" até o fim. Só texto.
registerHooks({
  resolve(spec, ctx, next) {
    return next(/^next\/(link|navigation|headers|image|dynamic|script)$/.test(spec) ? `${spec}.js` : spec, ctx);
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
const { moneyLines, PickupPlace, shippingLabel } = await import("../components/checkout/CheckoutView.tsx");
const { ChoiceCard } = await import("../components/checkout/steps.tsx");
const { STORE_ADDRESS_SHORT, STORE_HOURS_PARTS } = await import("../lib/store.ts");
const StoreHoursInline = (await import("../components/chrome/StoreHoursInline.tsx")).default;
const { PICKUP_TIER, measuredTier } = await import("../lib/checkout.ts");
const tela = readFileSync(new URL("../components/checkout/CheckoutView.tsx", import.meta.url), "utf8");

const html = (no) => renderToStaticMarkup(React.createElement("p", null, no));
const frete = (...args) => html(moneyLines(18990, ...args).slice(1));
const PAC = { serviceID: 1, company: "Correios", name: "PAC", priceBRL: 28.82, deliveryDays: 8 };

test("Pagamento: a retirada diz a cidade, e só quebra entre \"em\" e \"Goiânia-GO\"", () => {
  assert.equal(
    frete(0, false, true),
    // G1313: com letra grande, "grátis" pode descer; "Goiânia-GO," fica inteiro.
    '<p><span class="whitespace-nowrap">+ retirada em</span> <span class="whitespace-nowrap">Goiânia-GO,</span> grátis</p>',
  );
  // O valor dos itens não muda com a retirada.
  assert.equal(html(moneyLines(18990, 0, false, true)[0]), html(moneyLines(18990, 0)[0]));
});

test("Pagamento: envio pago, envio grátis, juntar, cofre e sem escolha ficam como eram", () => {
  const linha = (t) => `<p><span class="whitespace-nowrap">${t}</span></p>`;
  assert.equal(frete(2882), linha("+ frete R$\u00a028,82"));
  assert.equal(frete(0), linha("+ frete grátis"));
  assert.equal(frete(0, false), linha("+ frete grátis"));
  // O cofre (lote 258) segue "+ frete depois", com ou sem a marca da retirada.
  assert.equal(frete(0, true), linha("+ frete depois"));
  assert.equal(frete(2882, true), linha("+ frete depois"));
  for (const nada of [undefined, null]) {
    assert.equal(moneyLines(18990, nada).length, 1);
    assert.equal(moneyLines(18990, nada, false, true).length, 1, "retirada ainda sem cotação não promete nada");
  }
});

test("Pix e cartão avisam a retirada, e só ela: juntar e envio passam falso", () => {
  for (const forma of ["pix", "card"]) {
    assert.ok(
      tela.includes(`moneyLines(${forma}Cents, chosen ? shippingFor("${forma}") : undefined, mode === "vault", mode === "pickup")`),
      forma,
    );
  }
  assert.equal(tela.split("...moneyLines(").length - 1, 2);
});

test("Revisão, resumo e lista da barra: \"Retirada em Goiânia-GO\"; envio e juntar iguais", () => {
  assert.equal(shippingLabel("pickup", { ...PAC, serviceID: -1 }, ""), "Retirada em Goiânia-GO");
  assert.equal(shippingLabel("ship", PAC, ""), "Frete · Correios PAC");
  assert.equal(shippingLabel("ship", null, ""), "Frete");
  assert.equal(shippingLabel("join", null, "118"), "Junto com o pedido #118");
  assert.equal(shippingLabel("join", null, ""), "Junto com outro pedido");
  assert.equal(shippingLabel("vault", null, ""), "Guardar no meu cofre");
  // No resumo, "Goiânia-GO" desce inteiro para a 2ª linha, e só com a retirada.
  assert.match(tela, /label=\{shippingLabel\(mode, chosen, joinOrder\)\}\s*city=\{mode === "pickup" \? "Goiânia-GO" : undefined\}/);
});

test("o nome da retirada no GA4 não usa a frase da tela", () => {
  assert.equal(PICKUP_TIER, "Retirada em mãos");
  assert.equal(measuredTier("pickup", shippingLabel("pickup", null, "")), PICKUP_TIER);
  assert.match(tela, /trackAddShippingInfo\(lines, totalCents, measuredTier\(mode, shippingLabel\(mode, chosen, joinOrder\)\)\)/);
});

// Commit 2 (G693): o endereço abre embaixo do cartão marcado. O horário já fica no cartão (G1043),
// então a faixa traz só o endereço, e nada aparece duas vezes.
const cartao = (mais) =>
  renderToStaticMarkup(
    React.createElement(ChoiceCard, {
      title: "Retirar em Goiânia-GO",
      lines: ["Você busca.", React.createElement(StoreHoursInline, { key: "horario", capital: true })],
      price: "GRATIS",
      onSelect() {},
      selected: false,
      ...mais,
    }),
  );
const endereco = React.createElement("p", { className: "text-muted" }, STORE_ADDRESS_SHORT);
const lugar = React.createElement(PickupPlace);
const conta = (texto, pedaco) => texto.split(pedaco).length - 1;
const umDia = STORE_HOURS_PARTS[0].split(",")[0];

test("cartão marcado mostra o endereço uma vez, fora do nome da opção, e o horário uma vez", () => {
  const aberto = cartao({ selected: true, details: endereco });
  const [botao, faixa] = aberto.split("</button>");
  assert.equal(conta(aberto, STORE_ADDRESS_SHORT), 1);
  assert.ok(faixa.includes(STORE_ADDRESS_SHORT), "o endereço fica na faixa de baixo");
  assert.ok(!botao.includes(STORE_ADDRESS_SHORT), "o leitor de tela não lê o endereço no nome do cartão");
  assert.equal(conta(aberto.toLowerCase(), umDia.toLowerCase()), 1, "o horário não repete na faixa");
  assert.match(botao, /role="radio" aria-checked="true"/);
});

test("desmarcado some; e a caixa em volta é a mesma, para o foco não se perder", () => {
  const fechado = cartao({ details: false });
  assert.ok(!fechado.includes(STORE_ADDRESS_SHORT));
  assert.match(fechado, /^<div data-escolha-caixa="true"[^>]*><button /);
  assert.equal(fechado.match(/^<div[^>]*>/)[0], cartao({ selected: true, details: endereco }).match(/^<div[^>]*>/)[0]);
});

test("os outros cartões (frete, cofre, Pix e cartão) não ganham caixa", () => {
  const comum = cartao({});
  // G1363: o @container (letra grande) entra antes do flex; a caixa segue de fora.
  assert.match(comum, /^<button [^>]*class="sticker rounded-\[12px\] \[--sh:3px\] @container flex /);
  assert.ok(!comum.includes("data-escolha-caixa"));
  assert.equal(tela.split("details={").length - 1, 1, "só o cartão da retirada abre");
});

test("a faixa traz só o endereço; a Revisão segue com o lugar inteiro", () => {
  assert.match(tela, /selected=\{mode === "pickup"\}\s*details=\{mode === "pickup" && <p className="text-muted">\{STORE_ADDRESS_SHORT\}<\/p>\}/);
  assert.match(tela, /\{mode === "pickup" && <PickupPlace \/>\}\s*\{mode === "ship" && recipient/);
  assert.equal(tela.split("<PickupPlace />").length - 1, 1);
  // Marcar pelo cartão ou pelo atalho mostra a faixa inteira.
  assert.match(tela, /leaveCEP\(\);\s*showLocal\("pickup"\);\s*requestAnimationFrame\(showPickupPlace\);/);
  assert.match(tela, /\.focus\(\{ preventScroll: true \}\);\s*showPickupPlace\(\);/);
  // Promessas que esperam o Jairo (lote 216): nada disso pode entrar junto.
  for (const parte of [endereco, lugar]) {
    assert.ok(!/no mesmo dia|24\/12|feriado/i.test(renderToStaticMarkup(parte)));
  }
});
