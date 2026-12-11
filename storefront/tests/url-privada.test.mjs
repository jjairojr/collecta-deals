import "./hooks.mjs";
import test from "node:test";
import assert from "node:assert/strict";
import vm from "node:vm";
import { cleanPrivateURL, gaPagePatch, isPrivatePath, privateURLBootScript } from "../lib/private-url.ts";

const O = "https://www.collectatcg.com.br";
const ID = "a1b2c3d4e5f6";

test("o endereço do pedido e do complemento vai ao GA sem o código e só com a origem de campanha", () => {
  assert.equal(cleanPrivateURL(`${O}/pedido/${ID}`, O), `${O}/pedido`);
  assert.equal(cleanPrivateURL(`${O}/pedido/${ID}?payment_id=123456`, O), `${O}/pedido`);
  assert.equal(
    cleanPrivateURL(`${O}/pedido/${ID}?payment_id=1&utm_source=whatsapp&utm_medium=pos&gclid=G1&fbclid=F1#x`, O),
    `${O}/pedido?utm_source=whatsapp&utm_medium=pos&gclid=G1&fbclid=F1`,
  );
  assert.equal(cleanPrivateURL(`${O}/complemento/tok_${ID}`, O), `${O}/complemento`);
  assert.equal(cleanPrivateURL(`${O}/pedido/${ID}/`, O), `${O}/pedido`);
  // outras páginas e outros sites: não é com ele
  for (const u of [`${O}/pedido`, `${O}/conta/pedidos`, `${O}/pedidos/x`, `${O}/checkout?join=12`, `https://outro.com/pedido/${ID}`, "lixo::"]) {
    assert.equal(cleanPrivateURL(u, O), null, u);
  }
  assert.equal(isPrivatePath(`/pedido/${ID}`), true);
  assert.equal(isPrivatePath("/complemento/t"), true);
  assert.equal(isPrivatePath("/conta/pedidos"), false);
  assert.equal(isPrivatePath("/pedido"), false);
});

// Roda o <script> do começo do <body> como o navegador, e devolve o que ele pôs
// para o GA e o que faz com um clique.
function boot(href, referrer = "") {
  const listeners = [];
  const assigned = [];
  const timers = [];
  const w = {
    location: Object.assign(new URL(href), { assign: (u) => assigned.push(u) }),
    addEventListener: (type, fn, capture) => listeners.push({ type, fn, capture }),
    setTimeout: (fn) => timers.push(fn),
  };
  vm.runInNewContext(privateURLBootScript(), { window: w, document: { referrer }, URL, URLSearchParams });
  // o objeto vem de outro contexto: compara pelo conteúdo
  const sets = JSON.parse(JSON.stringify((w.dataLayer ?? []).map((a) => Array.from(a))));
  const click = (to, extra = {}) => {
    let prevented = false;
    const a = { href: new URL(to, href).href, target: extra.target ?? "", hasAttribute: (n) => n === "download" && !!extra.download };
    const e = {
      defaultPrevented: false,
      button: extra.button ?? 0,
      metaKey: !!extra.metaKey,
      ctrlKey: false,
      shiftKey: false,
      altKey: false,
      target: { closest: () => a },
      preventDefault() {
        prevented = true;
        this.defaultPrevented = true;
      },
    };
    for (const l of listeners) if (l.type === "click") l.fn(e);
    timers.splice(0).forEach((f) => f());
    return { prevented, assigned: assigned.splice(0) };
  };
  return { w, sets, click, listeners };
}

test("na página do pedido o GA recebe o endereço limpo antes de ligar, com a origem de fora intacta", () => {
  // volta do Mercado Pago: origem de fora não é mexida
  const mp = boot(`${O}/pedido/${ID}?payment_id=987`, "https://www.mercadopago.com.br/checkout/v1/redirect");
  assert.deepEqual(mp.sets, [["set", { page_location: `${O}/pedido` }]]);
  // WhatsApp e anúncio: idem, e a campanha do endereço fica
  const wa = boot(`${O}/pedido/${ID}?utm_source=whatsapp`, "https://l.facebook.com/");
  assert.deepEqual(wa.sets, [["set", { page_location: `${O}/pedido?utm_source=whatsapp` }]]);
  // complemento
  const co = boot(`${O}/complemento/tk_${ID}`, "");
  assert.deepEqual(co.sets, [["set", { page_location: `${O}/complemento` }]]);
  assert.equal(co.w.__collectaGaPatched, true);
});

test("a origem que é da própria loja sai limpa; a de fora e a sem código não", () => {
  // navegador que não respeitou a regra de origem: a página seguinte limpa
  assert.deepEqual(boot(`${O}/singles`, `${O}/pedido/${ID}?payment_id=1`).sets, [["set", { page_referrer: `${O}/pedido` }]]);
  // com a regra, a origem chega só como o domínio: nada a fazer
  assert.deepEqual(boot(`${O}/singles`, `${O}/`).sets, []);
  assert.deepEqual(boot(`${O}/singles`, "https://www.google.com/").sets, []);
  assert.deepEqual(boot(`${O}/checkout?join=12`, `${O}/carrinho`).sets, []);
  assert.equal(boot(`${O}/singles`, "https://www.google.com/").w.dataLayer, undefined);
});

test("link da loja para o pedido, ou saindo dele, carrega a página inteira; o resto segue normal", () => {
  const fora = boot(`${O}/conta/pedidos`);
  assert.deepEqual(fora.click(`/pedido/${ID}`), { prevented: true, assigned: [`${O}/pedido/${ID}`] });
  assert.deepEqual(fora.click("/singles"), { prevented: false, assigned: [] });
  assert.deepEqual(fora.click("https://wa.me/5562"), { prevented: false, assigned: [] });

  const dentro = boot(`${O}/pedido/${ID}`);
  assert.deepEqual(dentro.click("/singles"), { prevented: true, assigned: [`${O}/singles`] });
  assert.deepEqual(dentro.click("/carrinho"), { prevented: true, assigned: [`${O}/carrinho`] });
  // link de fora (WhatsApp, voltar ao pagamento) e nova aba: o navegador cuida
  assert.deepEqual(dentro.click("https://wa.me/5562"), { prevented: false, assigned: [] });
  assert.deepEqual(dentro.click("https://www.mercadopago.com.br/x"), { prevented: false, assigned: [] });
  assert.deepEqual(dentro.click("/singles", { target: "_blank" }), { prevented: false, assigned: [] });
  assert.deepEqual(dentro.click("/singles", { metaKey: true }), { prevented: false, assigned: [] });
  assert.deepEqual(dentro.click("/singles", { button: 1 }), { prevented: false, assigned: [] });
  // âncora na mesma página
  assert.deepEqual(dentro.click(`/pedido/${ID}#itens`), { prevented: false, assigned: [] });
  // um só ouvinte, na fase de captura (antes do next/link)
  assert.deepEqual(dentro.listeners.map((l) => [l.type, l.capture]), [["click", true]]);
});

test("rede de segurança: troca sem recarregar não deixa o GA com o endereço velho", () => {
  // entrando no pedido sem recarregar
  assert.deepEqual(gaPagePatch(`${O}/pedido/${ID}`, `${O}/conta/pedidos`, O, false), {
    page_location: `${O}/pedido`,
    page_referrer: `${O}/conta/pedidos`,
  });
  // saindo dele: endereço de verdade, origem limpa
  assert.deepEqual(gaPagePatch(`${O}/singles`, `${O}/pedido/${ID}?payment_id=1`, O, true), {
    page_location: `${O}/singles`,
    page_referrer: `${O}/pedido`,
  });
  // depois de um "set", cada troca põe o endereço da vez
  assert.deepEqual(gaPagePatch(`${O}/acessorios`, `${O}/singles`, O, true), {
    page_location: `${O}/acessorios`,
    page_referrer: `${O}/singles`,
  });
  // nunca houve "set": não mexe
  assert.equal(gaPagePatch(`${O}/acessorios`, `${O}/singles`, O, false), null);
});
