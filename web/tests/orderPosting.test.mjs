import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { after, test } from "node:test";
import { createServer } from "vite";

// G727: o bloco Postar diz de quem é o pedido junto do campo e do botão, e o Enter grava.
const vite = await createServer({ server: { middlewareMode: true, hmr: false }, appType: "custom", logLevel: "error" });
after(() => vite.close());

const { postButton, postSent, postTitle, trackingLabel } = await vite.ssrLoadModule("/src/postBlock.ts");

// Pedido de exemplo, com dados inventados.
const order = (number, more = {}) => ({
  id: `o${number}`,
  number,
  status: "paid",
  buyer: { name: "Cliente Exemplo", email: "cliente@exemplo.test", phone: "62900000000", cpf: "11111111111" },
  address: { cep: "01001000", city: "São Paulo", state: "SP" },
  shipping: { serviceID: 1, serviceName: "PAC", company: "Correios" },
  ...more,
});

test("o campo e o botão dizem o número e o nome do pedido (G727)", () => {
  assert.equal(trackingLabel(order(208)), "Rastreio do #208, Cliente Exemplo");
  assert.equal(postButton(order(208)), "Marcar #208 enviado");
  assert.equal(postButton(order(208, { status: "shipped" })), "Atualizar rastreio");
  assert.equal(postButton(order(208, { status: "delivered" })), "Atualizar rastreio");
});

test("com outra pessoa recebendo, o campo tem o nome de quem recebe", () => {
  const gift = order(209, { address: { cep: "01001000", city: "São Paulo", state: "SP", recipient: " Quem Recebe " } });
  assert.equal(trackingLabel(gift), "Rastreio do #209, Quem Recebe");
  const blank = order(210, { address: { cep: "01001000", city: "São Paulo", state: "SP", recipient: "  " } });
  assert.equal(trackingLabel(blank), "Rastreio do #210, Cliente Exemplo");
});

test("sem nome do comprador e sem quem recebe, o campo fica só com o número", () => {
  const nobody = order(210, {
    buyer: { name: "  ", email: "", phone: "", cpf: "" },
    address: { cep: "01001000", city: "São Paulo", state: "SP", recipient: "" },
  });
  assert.equal(trackingLabel(nobody), "Rastreio do #210");
});

test("o pedido que vai na caixa de outro diz em qual", () => {
  const joined = (status, joinOrder) =>
    order(217, { status, shipping: { serviceID: -2, serviceName: "Juntar com outro pedido", company: "Collecta", joinOrder } });
  assert.equal(postTitle(joined("paid", 213), null), "Vai junto com o pedido #213");
  assert.equal(postTitle(joined("shipped", 213), null), "Foi junto com o pedido #213");
  assert.equal(postTitle(joined("delivered", 213), null), "Foi junto com o pedido #213");
  assert.equal(postTitle(joined("paid", undefined), null), "Vai junto com outro pedido");
  assert.equal(postTitle(joined("paid", 0), null), "Vai junto com outro pedido");
});

test("o Enter e o botão gravam o mesmo, e só em pedido pago, enviado ou entregue", () => {
  assert.deepEqual(postSent(order(1), "aa 123 456 789 br"), { status: "shipped", trackingCode: "AA123456789BR" });
  assert.deepEqual(postSent(order(1), ""), { status: "shipped", trackingCode: "" });
  assert.deepEqual(postSent(order(1, { status: "shipped" }), " ab 987 654 321 br "), { trackingCode: "AB987654321BR" });
  assert.deepEqual(postSent(order(1, { status: "shipped" }), " jt-55 "), { trackingCode: "jt-55" }, "outra transportadora fica como foi digitado");
  assert.deepEqual(postSent(order(1, { status: "delivered" }), "X"), { trackingCode: "X" });
  for (const status of ["pending", "cancelled", "oversold", "refunded", "expired", "failed", "vault"]) {
    assert.equal(postSent(order(1, { status }), "X"), null, status);
  }
});

const page = readFileSync(new URL("../src/components/PedidosPage.tsx", import.meta.url), "utf8");
const block = page.slice(page.indexOf("ref={postBlock}"), page.indexOf("<SectionTitle>Endereço</SectionTitle>"));

test("a tela põe campo e botão num formulário: o Enter grava com as mesmas perguntas", () => {
  const form = block.slice(block.indexOf("<form"), block.indexOf("</form>"));
  assert.ok(form.length > 0, "formulário dentro do bloco Postar");
  assert.match(form, /aria-label=\{`Postar o #\$\{order\.number\}`\}/);
  assert.match(form, /onSubmit=\{\(e\) => \{\s*e\.preventDefault\(\);\s*const sent = postSent\(order, tracking\);/);
  assert.match(form, /if \(!busy && sent\) \{\s*setFromPost\(true\);\s*ask\(sent\);/, "passa pelas perguntas e o erro fica no bloco");
  assert.match(form, /\{\.\.\.trackingInputProps\}/, "o campo de rastreio está no formulário");
  assert.match(form, /<Button\s+type="submit"/, "o botão envia o formulário");
  assert.doesNotMatch(form, /onClick=/, "o botão não grava por fora do formulário");
  assert.match(form, /label=\{trackingLabel\(order\)\}/);
  assert.match(form, /\{postButton\(order\)\}/);
  assert.doesNotMatch(block, /"Marcar enviado"/, "sem o texto antigo, sem número");
});

test("a 1024 a caixa tem 320 px e o botão encosta nela (Designer, lab 312c189f)", async () => {
  const form = block.slice(block.indexOf("<form"), block.indexOf("</form>"));
  const field = form.slice(form.indexOf("<Field"), form.indexOf("</Field>"));
  assert.match(field, /<Field label=\{trackingLabel\(order\)\} className="[^"]*\bsm:w-\[320px\][^"]*\bsm:flex-none\b/, "o campo tem largura fixa, não só um teto");
  assert.doesNotMatch(field, /sm:max-w-\[320px\]/, "sem o teto antigo, que deixava a caixa em 192 px");
  assert.match(
    field,
    /\{\.\.\.trackingInputProps\}\s*className=\{cn\(trackingInputProps\.className, "sm:w-full"\)\}/,
    "a classe vem depois do spread, para valer",
  );
  const { cn } = await vite.ssrLoadModule("/src/lib/utils.ts");
  const { trackingInputProps } = await vite.ssrLoadModule("/src/shipLabel.ts");
  const classes = cn(trackingInputProps.className, "sm:w-full").split(" ");
  assert.ok(classes.includes("sm:w-full") && !classes.includes("sm:w-48"), "a caixa enche o campo a partir de sm");
  assert.ok(classes.includes("font-mono"), "mantém a fonte do rastreio");
});
