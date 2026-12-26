// G1334: no celular, "Frete e prazos" (carrinho), "Entre com sua conta Collecta" (checkout,
// Pagamento) e o BUSCAR da busca do topo tinham 18, 18 e 36 px de altura de toque.
// Agora os dois links têm 18 + 2x13 = 44 px sem mudar a linha (padding que a margem negativa
// devolve), e o BUSCAR ganha um ::before que cobre a borda de 4 px: 50x44.
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

const ler = (p) => readFileSync(new URL("../" + p, import.meta.url), "utf8");
const classeDoLink = (src, texto) => {
  const fim = src.indexOf(texto);
  assert.ok(fim > 0, `achei "${texto}"`);
  const abre = src.lastIndexOf("<Link", fim);
  const m = src.slice(abre, fim).match(/className="([^"]+)"/);
  assert.ok(m, `className do link "${texto}"`);
  return m[1].split(/\s+/);
};
const toque44 = (cls, texto) => {
  for (const c of ["inline-block", "py-[13px]", "-my-[13px]"]) assert.ok(cls.includes(c), `${texto}: falta ${c}`);
};

test("carrinho: Frete e prazos com 44 px de toque", () => {
  const cls = classeDoLink(ler("components/cart/CartView.tsx"), "Frete e prazos\n");
  toque44(cls, "Frete e prazos");
  assert.ok(cls.includes("underline"), "o sublinhado continua");
});

test("checkout: Entre com sua conta Collecta com 44 px de toque", () => {
  const src = ler("components/checkout/CheckoutView.tsx");
  const cls = classeDoLink(src, "Entre com sua conta Collecta\n");
  toque44(cls, "Entre com sua conta Collecta");
  assert.match(src, /href="\/conta\/entrar\?next=\/checkout"/, "o destino não muda");
  assert.match(src, /trackLoginPrompt\("checkout"\)/, "o evento não muda");
});

test("busca do topo: BUSCAR cobre a borda no celular (50x44)", () => {
  const src = ler("components/chrome/Header.tsx");
  const form = src.match(/className="(sticker flex[^"]+)"/)[1].split(/\s+/);
  assert.ok(form.includes("max-sm:h-11"), "o form segue com 44 px");
  assert.ok(!form.includes("overflow-hidden"), "no celular o form não corta o ::before");
  assert.ok(form.includes("sm:overflow-hidden"), "do sm para cima segue cortando");
  const btn = src.match(/<button\s+type="submit"\s+className="([^"]+)"/)[1].split(/\s+/);
  for (const c of [
    "max-sm:relative",
    "max-sm:rounded-r-[6px]",
    "max-sm:before:absolute",
    "max-sm:before:-inset-y-1",
    "max-sm:before:left-0",
    "max-sm:before:-right-1",
    "max-sm:w-[46px]",
  ]) assert.ok(btn.includes(c), `BUSCAR: falta ${c}`);
});
