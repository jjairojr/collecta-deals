// Lote 289 (G886, D7 do Designer): no app, com o cartão marcado, o aviso é curto, a linha do ⋯
// vem logo depois do título no iPhone, e a página rola até o aviso ao marcar o cartão.
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

const read = (p) => readFileSync(new URL(`../${p}`, import.meta.url), "utf8");
const notice = read("components/checkout/InAppCardNotice.tsx");
const view = read("components/checkout/CheckoutView.tsx");

test("G886: título e botão curtos; o do Pix não muda", () => {
  assert.match(notice, />VOCÊ ESTÁ NO \{name\.toUpperCase\(\)\}</);
  assert.doesNotMatch(notice, /NAVEGADOR DO/);
  // QA do #403: a 320 o nowrap empurrava os dois botões para fora do quadro azul (8 a 20 px).
  // Agora o texto só fica em 1 linha a partir de 360; abaixo disso ele quebra e cabe.
  assert.match(notice, /min-\[360px\]:whitespace-nowrap[^"]*"\s*>\s*ABRIR NO NAVEGADOR\s*</);
  assert.doesNotMatch(notice, /[" ]whitespace-nowrap[^"]*"\s*>\s*ABRIR NO NAVEGADOR/);
  assert.doesNotMatch(notice, /PAGAR COM CARTÃO/);
  assert.match(notice, />\s*PAGAR NO PIX AQUI\s*</);
});

test("G886: no iPhone a linha do ⋯ vem logo depois do título; o link do carrinho fica no fim", () => {
  const title = notice.indexOf("VOCÊ ESTÁ NO");
  const iosLine = notice.indexOf("{ios && manual}");
  const text = notice.indexOf("{stepCardText(app)}");
  const buttons = notice.indexOf("ABRIR NO NAVEGADOR");
  const androidLine = notice.indexOf("{!ios && tried && manual}");
  const copy = notice.indexOf("Ou copie o link do carrinho");
  assert.ok(title < iosLine && iosLine < text && text < buttons, "iPhone: título, ⋯, texto, botões");
  assert.ok(buttons < androidLine && androidLine < copy, "Android: a linha do ⋯ só depois de tentar, embaixo dos botões");
  assert.match(notice, /const showManual = ios \|\| tried;/);
  assert.match(notice, /\{showManual && \(\s*<button\s+type="button"\s+onClick=\{onCopy\}/);
  // O texto do ⋯ não muda.
  assert.match(notice, /\{tried \? "Não abriu\? " : ""\}Toque em/);
  assert.match(notice, /“Abrir no navegador externo”<\/strong>\. O carrinho vai junto\./);
});

test("G886: ao marcar o cartão no app, a página rola até o aviso, com o topo à vista", () => {
  assert.match(view, /onSelect=\{chooseCard\}/);
  const at = view.indexOf("const chooseCard = () => {");
  assert.ok(at > 0);
  const fn = view.slice(at, view.indexOf("};", at));
  assert.match(fn, /flushSync\(\(\) => setPayment\("card"\)\)/);
  assert.match(fn, /was !== "card" && cardGoesOutside\(inApp, "card"\)/);
  assert.match(fn, /getElementById\("inapp-card-notice"\)\?\.scrollIntoView\(\{ behavior: "smooth", block: "start" \}\)/);
  assert.match(notice, /id="inapp-card-notice"[\s\S]{0,120}className="sticker mt-4 scroll-mt-3 /);
  // O rascunho que chega com o cartão marcado não usa o chooseCard: não rola sozinho.
  assert.equal(view.match(/chooseCard/g).length, 2);
});
