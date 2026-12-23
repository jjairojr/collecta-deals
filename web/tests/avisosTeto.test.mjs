import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";

// G994: os avisos do topo do pedido aberto ficam na área visível da tabela e param em 720 px.
const src = readFileSync(new URL("../src/components/PedidosPage.tsx", import.meta.url), "utf8");

// Do div fixo do G845 até o fim do primeiro "Vai junto" do pedido aberto.
const wrapper = '<div className="sticky left-4 w-[calc(100cqw-2rem)]">';
const start = src.indexOf(wrapper);
const end = src.indexOf("Vai junto: {riderLabel(r)}", start);
const top = src.slice(start, end);

test("a classe dos avisos: 309 px no celular e teto de 720 px a partir de 640", () => {
  assert.match(src, /\nconst NOTICE_WIDTH = "max-w-\[calc\(100vw-81px\)\] sm:max-w-\[720px\]";\n/);
});

test("as 8 caixas de aviso do pedido aberto usam a classe nova, dentro do div fixo do G845", () => {
  assert.ok(start > 0 && end > start, "o div fixo do G845 e o Vai junto existem");
  assert.equal(top.match(/\bNOTICE_WIDTH\b/g)?.length, 8);
  assert.equal(top.match(/\bPHONE_WIDTH\b/g), null, "nenhum aviso do topo fica sem o teto");
  for (const notice of ["{doublePaid}", "{CARD_BOX}", "{replaced.box}", "{repeatLabel(repeat)}", "{stranded}", "{box}"]) {
    assert.ok(top.includes(notice), `${notice} fica no topo do pedido aberto`);
  }
});

test("o div fixo e a caixa que rola seguem como no G845: o teto não substitui a área visível", () => {
  assert.match(src, /className="sticker sticker-sm @container overflow-x-auto [^"]*"/);
  assert.ok(src.includes(wrapper));
});

test("o resto do pedido aberto não ganha o teto de 720 px", () => {
  assert.match(src, /\nconst PHONE_WIDTH = "max-w-\[calc\(100vw-81px\)\] sm:max-w-none";\n/);
  assert.equal(src.match(/\bNOTICE_WIDTH\b/g)?.length, 9, "a constante e as 8 caixas, nada mais");
});
