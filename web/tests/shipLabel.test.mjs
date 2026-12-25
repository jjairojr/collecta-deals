import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import { twMerge } from "tailwind-merge";
import { serviceBadge, trackingInputProps } from "../src/shipLabel.ts";

// Fretes de exemplo (dados inventados), com os IDs de internal/shipping/shipping.go.
const ship = (serviceID, serviceName, company = "Correios") => ({ shipping: { serviceID, serviceName, company } });

test("o selo diz o serviço, e só o SEDEX pede pressa", () => {
  assert.deepEqual(serviceBadge(ship(4, "SEDEX")), { text: "SEDEX", rush: true });
  assert.deepEqual(serviceBadge(ship(1, "PAC")), { text: "PAC", rush: false });
  assert.deepEqual(serviceBadge(ship(3, ".Package", "Jadlog")), { text: ".Package", rush: false });
  assert.deepEqual(serviceBadge(ship(17, "Mini Envios")), { text: "Mini Envios", rush: false });
  assert.equal(serviceBadge(ship(2, "Sedex 10")).rush, true);
});

test("retirada, pedido que vai junto e cofre têm selo próprio, não o nome gravado", () => {
  assert.deepEqual(serviceBadge(ship(-1, "Retirar em mãos", "Goiânia")), { text: "Retirada", rush: false });
  assert.deepEqual(serviceBadge(ship(-2, "Juntar com outro pedido", "Collecta")), { text: "Vai junto", rush: false });
  assert.deepEqual(serviceBadge(ship(-3, "Guardar no meu cofre", "Collecta")), { text: "Cofre", rush: false });
});

test("sem nome de serviço, não há selo vazio", () => {
  assert.equal(serviceBadge(ship(9, "")), null);
  assert.equal(serviceBadge(ship(9, "   ")), null);
  assert.equal(serviceBadge({ shipping: { serviceID: 9 } }), null);
});

// O Input do painel junta as classes com tailwind-merge, como em lib/utils.ts.
const INPUT_BASE = "flex h-9 w-full rounded-[8px] border-2 border-outline bg-panel px-3 py-1.5 text-sm text-fg";

test("o rastreio tem 16 px no celular: o iPhone não amplia ao tocar", () => {
  const classes = twMerge(INPUT_BASE, trackingInputProps.className).split(" ");
  assert.ok(classes.includes("text-base"), "sem text-base, o celular fica com 14 px");
  assert.ok(!classes.includes("text-sm"), "o text-sm sem prefixo vence no celular");
  assert.ok(classes.includes("w-full"), "no celular o campo ocupa a largura");
  assert.ok(classes.includes("sm:w-48") && classes.includes("sm:text-sm"), "no computador, o tamanho de antes");
  assert.equal(trackingInputProps.autoCapitalize, "characters");
  assert.equal(trackingInputProps.autoComplete, "off");
  assert.equal(trackingInputProps.spellCheck, false);
});

const page = readFileSync(new URL("../src/components/PedidosPage.tsx", import.meta.url), "utf8");

test("a tela usa o campo e o selo", () => {
  assert.match(page, /\{\.\.\.trackingInputProps\}/);
  assert.match(page, /serviceBadge\(order\)/);
  assert.doesNotMatch(page, /className="w-48 font-mono"/);
  // G1096: os 2 mutantes de tela que a QA achou vivos na #451.
  assert.match(page, /<Field label="Rastreio" className="[^"]*\bmax-sm:basis-full\b/, "no celular o campo do rastreio ocupa a linha inteira");
  assert.match(page, /badge\.rush && "[^"]*\bborder-amber-400\b/, "o selo de SEDEX ganha a borda âmbar");
});
