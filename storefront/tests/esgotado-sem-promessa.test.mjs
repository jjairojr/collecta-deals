import test from "node:test";
import assert from "node:assert/strict";
import { readdirSync, readFileSync } from "node:fs";

const raiz = new URL("../", import.meta.url);
const ler = (arquivo) => readFileSync(new URL(arquivo, raiz), "utf8");
const codigo = ["app", "components", "lib"].flatMap((pasta) =>
  readdirSync(new URL(pasta, raiz), { recursive: true })
    .filter((f) => /\.(ts|tsx)$/.test(f))
    .map((f) => `${pasta}/${f}`),
);

// A loja não guarda pedido de aviso: ninguém é avisado quando um produto volta. Avisar do
// pedido (rastreio, pagamento) é outra coisa, e continua.
const PROMESSA = /avise-me|a gente avisa|ser avisad|avis\w+ (assim que|quando) (\w+ )?(chega|volta|tive)/i;

test("nenhum texto do site promete avisar quando o esgotado voltar", () => {
  assert.ok(codigo.length > 100);
  for (const frase of [
    "AVISE-ME NO WHATSAPP",
    "Chama no WhatsApp que a gente avisa assim que chegar de novo",
    "Peça pelo WhatsApp e avisamos quando voltar ao estoque.",
    "Quero ser avisado quando X voltar ao estoque",
  ]) {
    assert.match(frase, PROMESSA);
  }
  assert.deepEqual(codigo.filter((f) => PROMESSA.test(ler(f))), []);
});

test("esgotado: a página, a busca e o Google mandam perguntar", () => {
  const bloco = ler("components/product/SoldOutBox.tsx");
  assert.match(bloco, />\s*Acabou o nosso estoque\. Pergunte no WhatsApp se vai chegar de novo\.\s*</);
  assert.match(bloco, />\s*PERGUNTAR NO WHATSAPP\s*</);
  assert.match(ler("components/search/SoldOutResults.tsx"), />\s*PERGUNTAR\s*</);
  assert.match(ler("components/product/SingleDetailView.tsx"), /No momento está esgotada: pergunte no WhatsApp se vai chegar de novo\./);
  for (const pagina of ["selado", "acessorio"]) {
    assert.match(ler(`app/${pagina}/[slug]/page.tsx`), /Pergunte pelo WhatsApp se vai voltar ao estoque\./, pagina);
  }
  // Lote 174: a descrição da carta mora em lib/titles.ts.
  assert.match(ler("lib/titles.ts"), /Pergunte pelo WhatsApp se vai voltar ao estoque\./, "carta");
});

test("o nome do evento não muda: dá para comparar com antes", () => {
  for (const tela of ["SoldOutBox", "SealedDetailView"]) {
    assert.match(ler(`components/product/${tela}.tsx`), /trackWhatsAppContact\("avise_me"\)/, tela);
  }
});
