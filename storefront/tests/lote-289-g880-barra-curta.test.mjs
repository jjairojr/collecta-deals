// Lote 289 (G880, D1 e D6 do Designer): no checkout do celular, com o frete grátis já
// liberado, a caixa do topo sai dos passos 1 a 3, e na barra de 2 andares o "3 itens ^"
// sobe para a linha do preço. Preço, frete, eventos e textos não mudam.
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { a100 } from "./letra-grande.mjs";

// G1288: a tela a 100%, sem as classes de letra grande.
const view = a100(readFileSync(new URL("../components/checkout/CheckoutView.tsx", import.meta.url), "utf8"));

test("G880: a caixa do topo some só com o frete grátis liberado", () => {
  assert.match(view, /const topBox = topBar\?\.kind === "free" \? null : topBar;/);
  // A caixa desenhada é a topBox; com "Faltam R$ X" (kind "short") ela continua.
  assert.match(view, /\{topBox && step !== STEP_REVIEW && \(\s*<FreeShippingNudgeBar\s+bar=\{topBox\}/);
  assert.doesNotMatch(view, /<FreeShippingNudgeBar\s+bar=\{topBar\}/);
  // O evento de vista da barra continua com a topBar: o GA4 vê o mesmo de antes.
  assert.match(view, /<BarViewEvent place="checkout" bar=\{topBar\} \/>/);
  // Sem a caixa, a frase do topo não está à vista, e a nota da barra diz "frete grátis liberado" (G789).
  assert.match(view, /\(topInView \? null : checkoutBarUnlockedNote\(/);
});

test("G880: na barra de 2 andares, itens e preço dividem a 1ª linha", () => {
  assert.match(view, /<span className="grid grid-cols-\[auto_1fr_auto\] items-center gap-x-2">/);
  // 2 andares: rótulo, preço e "N itens ^" na mesma linha; a nota embaixo.
  assert.match(view, /floors\("col-start-3 justify-self-end", "col-start-2 justify-self-start max-\[359px\]:col-start-3 max-\[359px\]:justify-self-end"\)/);
  assert.match(view, /floors\("col-start-2 row-start-1", "col-span-3 col-start-1 row-start-2 max-\[359px\]:col-span-1 max-\[359px\]:col-start-2 max-\[359px\]:row-start-1"\)/);
  assert.match(view, /floors\("row-start-2 line-clamp-2", "row-start-3 block truncate max-\[359px\]:row-start-2 max-\[359px\]:line-clamp-2 max-\[359px\]:whitespace-normal"\)/);
  // O botão continua com 44 px ou mais de toque.
  assert.match(view, /floors\("order-first basis-full min-h-11", "min-h-12 /);
  // Os textos e a conta não mudam.
  assert.match(view, /\{shownChosen \? "TOTAL" : "SEM O FRETE"\}/);
  assert.match(view, /\{unitsLabel\(units\)\}/);
  // G969: o total mostrado tira o frete só enquanto a cotação nova não chega.
  assert.match(view, /\{brl\(shownTotalCents\)\}/);
  assert.match(view, /\{shippingWaits \? SHIPPING_PENDING_TEXT\[payment\] : barNote\}/);
});
