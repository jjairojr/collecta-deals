import test from "node:test";
import assert from "node:assert/strict";
import { readdirSync, readFileSync } from "node:fs";

// Lote 210 (G231): o Safari do iPhone não pode transformar o telefone do rodapé em link
// antes de o React ligar. A etiqueta só vale se chegar antes do telefone.
const app = new URL("../app/", import.meta.url);
const ler = (p) => readFileSync(new URL(p, app), "utf8");
const semComentario = (s) => s.replace(/\{?\/\*[\s\S]*?\*\/\}?/g, "").replace(/^\s*\/\/.*$/gm, "");

test("o <head> do layout desliga o link automático de telefone", () => {
  const head = semComentario(ler("layout.tsx")).match(/<head>([\s\S]*?)<\/head>/)?.[1] ?? "";
  assert.match(head, /<meta name="format-detection" content="telephone=no" \/>/);
});

test("a etiqueta não vem do metadata, que chega depois do rodapé no checkout", () => {
  const arquivos = readdirSync(app, { recursive: true }).filter((f) => /\.tsx?$/.test(f));
  assert.deepEqual(arquivos.filter((f) => /formatDetection/.test(semComentario(ler(f)))), []);
});
