import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

const ler = (arquivo) => readFileSync(new URL(`../${arquivo}`, import.meta.url), "utf8");
const arcade = ler("../shared/arcade.css");

test("borda rosa: cor direta, que não passa para os adesivos de dentro", () => {
  const regra = /\.sticker\.border-brand \{([^}]*)\}/.exec(arcade);
  assert.match(regra[1], /border-color: var\(--color-brand\)/);
  assert.doesNotMatch(regra[1], /--[\w-]+\s*:/, "variável seria herdada pelos botões de dentro");
  assert.match(arcade, /\.sticker \{\s*border: 4px solid var\(--color-outline\);/, "o adesivo comum fica igual");
});

test("os campos com erro pedem a borda rosa, e os cartões de borda preta não", () => {
  for (const campo of ["components/checkout/Field.tsx", "components/checkout/UFSelect.tsx", "components/account/LoginForm.tsx"]) {
    assert.match(ler(campo), /sticker[\s\S]{0,200}error \? "border-brand" : ""/, campo);
  }
  for (const cartao of [
    "components/cart/CartView.tsx",
    "components/checkout/CheckoutView.tsx",
    "components/checkout/ComplementView.tsx",
    "components/account/AccountView.tsx",
  ]) {
    assert.doesNotMatch(ler(cartao), /sticker-5[^"`]*border-brand/, cartao);
  }
});

test("aviso de campo em 13px, com acento, nunca em pixel de 7px", () => {
  assert.match(ler("components/checkout/FieldError.tsx"), /text-\[13px\] font-semibold text-brand-soft/);
  for (const tela of [
    "components/checkout/Field.tsx",
    "components/checkout/UFSelect.tsx",
    "components/account/LoginForm.tsx",
    "components/account/RegisterForm.tsx",
  ]) {
    assert.match(ler(tela), /<FieldError(?: id=(?:\{`\$\{name\}-erro`\}|"state-erro"))?>\{(error|check\.reason)\}<\/FieldError>/, tela);
    assert.doesNotMatch(ler(tela), /text-\[7px\][^\n]*(error|check\.)/, tela);
  }
});

test("o painel tem o tema dele e não carrega o CSS do site", () => {
  assert.doesNotMatch(ler("../web/src/index.css"), /@import[^;]*arcade\.css/);
});
