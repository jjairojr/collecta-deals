import "./hooks.mjs";
import test from "node:test";
import assert from "node:assert/strict";

const { inAppBrowser, encodeCart, decodeCart, externalURL, cardGoesOutside, cartLink, checkoutCartPath, isIOS } =
  await import("../lib/inapp.ts");

const IG_IOS =
  "Mozilla/5.0 (iPhone; CPU iPhone OS 26_7 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Mobile/23H24 Instagram 456.0.0.36.62 (iPhone16,2; iOS 26_7; pt_BR; pt; scale=3.00; 1290x2796; IABMV/1; 1114925422) Safari/604.1";
const IG_ANDROID =
  "Mozilla/5.0 (Linux; Android 14; SM-A546E Build/UP1A.231005.007; wv) AppleWebKit/537.36 (KHTML, like Gecko) Version/4.0 Chrome/130.0.6723.102 Mobile Safari/537.36 Instagram 356.0.0.41.101 Android (34/14; 450dpi; 1080x2340; samsung; SM-A546E; a54x; s5e8835; pt_BR; 657382104)";
const FB_IOS =
  "Mozilla/5.0 (iPhone; CPU iPhone OS 18_1 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Mobile/22B83 [FBAN/FBIOS;FBAV/489.0.0.53.107;FBBV/668158335;FBDV/iPhone15,2;FBMD/iPhone;FBSN/iOS;FBSV/18.1;FBSS/3;FBID/phone;FBLC/pt_BR;FBOP/5;FBRV/670063377]";
const SAFARI =
  "Mozilla/5.0 (iPhone; CPU iPhone OS 18_1 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.1 Mobile/15E148 Safari/604.1";
const CHROME_ANDROID =
  "Mozilla/5.0 (Linux; Android 14; SM-A546E) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Mobile Safari/537.36";

test("acha o navegador do Instagram e do Facebook, e só eles", () => {
  assert.equal(inAppBrowser(IG_IOS), "instagram");
  assert.equal(inAppBrowser(IG_ANDROID), "instagram");
  assert.equal(inAppBrowser(FB_IOS), "facebook");
  assert.equal(inAppBrowser(SAFARI), null);
  assert.equal(inAppBrowser(CHROME_ANDROID), null);
});

test("o carrinho vai e volta pelo link, com acento, barra e kit", () => {
  const lines = [
    { sku: "sealed|pokemon|booster coleção de 30 anos japonês|||", qty: 3 },
    { sku: "single|pokemon|squirtle|170|illustration rare|nm", qty: 1 },
  ];
  const s = encodeCart(lines);
  assert.match(s, /^[A-Za-z0-9_-]+$/);
  assert.deepEqual(decodeCart(s), lines);
});

test("link estragado ou com quantidade inválida não traz lixo", () => {
  assert.deepEqual(decodeCart("%%%"), []);
  assert.deepEqual(decodeCart(""), []);
  const bad = encodeCart([{ sku: "a", qty: 0 }, { sku: "", qty: 1 }, { sku: "b", qty: 2.5 }, { sku: "c", qty: 500 }]);
  assert.deepEqual(decodeCart(bad), [{ sku: "c", qty: 99 }]);
  const many = encodeCart(Array.from({ length: 30 }, (_, i) => ({ sku: `s${i}`, qty: 1 })));
  assert.equal(decodeCart(many).length, 20);
});

test("abrir fora: intent no Android, Safari no iPhone, link puro no resto", () => {
  const url = "https://www.collectatcg.com.br/carrinho/levar?l=abc";
  assert.equal(
    externalURL(url, IG_ANDROID),
    "intent://www.collectatcg.com.br/carrinho/levar?l=abc#Intent;scheme=https;S.browser_fallback_url=https%3A%2F%2Fwww.collectatcg.com.br%2Fcarrinho%2Flevar%3Fl%3Dabc;end",
  );
  assert.equal(externalURL(url, IG_IOS), "x-safari-https://www.collectatcg.com.br/carrinho/levar?l=abc");
  assert.equal(externalURL(url, "Mozilla/5.0 (Windows NT 10.0)"), url);
});

test("no app, cartão vai para o navegador; Pix e navegador comum seguem aqui", () => {
  assert.equal(cardGoesOutside(inAppBrowser(IG_IOS), "card"), true);
  assert.equal(cardGoesOutside(inAppBrowser(IG_ANDROID), "card"), true);
  assert.equal(cardGoesOutside(inAppBrowser(FB_IOS), "card"), true);
  assert.equal(cardGoesOutside(inAppBrowser(IG_IOS), "pix"), false);
  assert.equal(cardGoesOutside(inAppBrowser(SAFARI), "card"), false);
  assert.equal(cardGoesOutside(inAppBrowser(CHROME_ANDROID), "card"), false);
});

test("o endereço do checkout e o link levam o mesmo carrinho", () => {
  const lines = [{ sku: "sealed|pokemon|booster coleção de 30 anos japonês|||", qty: 2 }];
  const path = checkoutCartPath(lines);
  assert.match(path, /^\/checkout\?l=[A-Za-z0-9_-]+$/);
  assert.deepEqual(decodeCart(path.split("l=")[1]), lines);
  assert.equal(checkoutCartPath([]), "/checkout");
  const link = cartLink("https://www.collectatcg.com.br", lines);
  assert.equal(link, `https://www.collectatcg.com.br/carrinho/levar?l=${encodeCart(lines)}`);
});

test("iPhone mostra o caminho pelo ⋯ de saída; Android não", () => {
  assert.equal(isIOS(IG_IOS), true);
  assert.equal(isIOS(FB_IOS), true);
  assert.equal(isIOS(IG_ANDROID), false);
});
