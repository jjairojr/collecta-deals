import "./hooks.mjs";
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync, statSync } from "node:fs";

// G968: /loja mais leve. O mapa do Google só carrega ao aparecer na tela ou no toque, e a
// grade usa fotos WebP de 480 px. Textos, horários, endereço e o og:image não mudam.
const { STORE_PHOTOS, STORE_MAPS_EMBED_URL } = await import("../lib/store.ts");

const le = (arquivo) => readFileSync(new URL(`../${arquivo}`, import.meta.url), "utf8");
const code = (s) => s.replace(/\/\*[\s\S]*?\*\//g, "").replace(/(^|[^:])\/\/.*$/gm, "$1").replace(/\{\s*\}/g, "");
const loja = code(le("app/loja/page.tsx"));
const mapa = code(le("components/loja/LazyStoreMap.tsx"));

test("a página não tem iframe; o mapa vem do LazyStoreMap com a URL e o título de antes", () => {
  assert.doesNotMatch(loja, /<iframe/);
  assert.ok(loja.includes('import LazyStoreMap from "@/components/loja/LazyStoreMap";'));
  assert.equal(loja.split("<LazyStoreMap").length - 1, 1);
  assert.ok(loja.includes('<LazyStoreMap src={STORE_MAPS_EMBED_URL} title="Mapa da Collecta TCG na Galeria Badra, Goiânia" />'));
  assert.match(decodeURIComponent(STORE_MAPS_EMBED_URL), /q=Rua 10, 163, Setor Oeste, Goiânia - GO, 74120-020&output=embed$/);
});

test("o iframe só aparece depois de ligar, com os mesmos atributos", () => {
  assert.ok(mapa.startsWith('"use client";'));
  assert.match(mapa, /const \[on, setOn\] = useState\(false\);/);
  assert.match(mapa, /\{on \? \(\s*<iframe/);
  assert.equal(mapa.split("<iframe").length - 1, 1);
  for (const attr of ["title={title}", "src={src}", 'loading="lazy"', 'referrerPolicy="no-referrer-when-downgrade"', 'className="block aspect-[4/3] w-full border-0"']) {
    assert.ok(mapa.includes(attr), attr);
  }
});

test("liga quando aparece na tela", () => {
  assert.match(mapa, /new IntersectionObserver\(\(entries\) => \{\s*if \(entries\.some\(\(e\) => e\.isIntersecting\)\) setOn\(true\);\s*\}\);/);
  assert.match(mapa, /io\.observe\(el\);\s*return \(\) => io\.disconnect\(\);/);
  assert.match(mapa, /<div ref=\{box\} className="block aspect-\[4\/3\] w-full">/);
  // Sem rootMargin: não liga antes de entrar na tela.
  assert.doesNotMatch(mapa, /rootMargin/);
});

test("liga no toque e sem IntersectionObserver", () => {
  assert.match(mapa, /<button\s+type="button"\s+aria-label=\{openLabel\}\s+onClick=\{\(\) => setOn\(true\)\}/);
  assert.match(mapa, /if \(!el \|\| typeof IntersectionObserver === "undefined"\) \{\s*setOn\(true\);\s*return;\s*\}/);
});

test("o quadro de espera mostra o alfinete e VER MAPA embaixo, com cursor de mão", () => {
  const espera = mapa.slice(mapa.indexOf("<button"), mapa.indexOf("</button>"));
  const semTags = espera.replace(/\{[^}]*\}/g, "").replace(/<[^>]*>/g, "").trim();
  // O único texto visível é VER MAPA; o nome do mapa segue no aria-label.
  assert.equal(semTags, "VER MAPA");
  assert.match(espera, /aria-label=\{openLabel\}/);
  // O alfinete vem antes, e o texto embaixo dele, na fonte pixel pequena e apagada.
  assert.ok(espera.indexOf("<svg aria-hidden=\"true\"") < espera.indexOf("VER MAPA"));
  assert.match(espera, /<\/svg>\s*<span className="font-pixel text-xs text-muted">VER MAPA<\/span>/);
  assert.match(espera, /className="flex h-full w-full cursor-pointer flex-col items-center justify-center gap-2"/);
});

test("o nome acessível do botão começa com o texto da tela (Ver mapa)", () => {
  const line = "  const openLabel = `Ver ${title.charAt(0).toLowerCase()}${title.slice(1)}`;\n";
  assert.equal(mapa.split(line).length - 1, 1);
  const title = loja.match(/<LazyStoreMap src=\{STORE_MAPS_EMBED_URL\} title="([^"]+)" \/>/)[1];
  const openLabel = `Ver ${title.charAt(0).toLowerCase()}${title.slice(1)}`;
  assert.equal(openLabel, "Ver mapa da Collecta TCG na Galeria Badra, Goiânia");
  assert.ok(openLabel.toLowerCase().startsWith("ver mapa"));
  // O iframe segue com o nome do mapa, sem o "Ver".
  assert.match(mapa, /<iframe\s+title=\{title\}/);
  assert.equal(mapa.split("aria-label=").length - 1, 1);
});

test("a grade usa as fotos WebP de 480 px; o og:image segue a original", () => {
  assert.ok(loja.includes("src={photo.thumb}"));
  assert.doesNotMatch(loja, /src=\{photo\.src\}/);
  assert.equal(loja.split("images: [STORE_PHOTOS[0].src]").length - 1, 2);
  assert.equal(STORE_PHOTOS.length, 3);
  for (const p of STORE_PHOTOS) {
    assert.match(p.src, /^\/loja\/(fachada|interior|balcao)\.jpg$/);
    assert.equal(p.thumb, p.src.replace(".jpg", "-480.webp"));
    const bytes = statSync(new URL(`../public${p.thumb}`, import.meta.url)).size;
    assert.ok(bytes > 5_000 && bytes < 40_000, `${p.thumb}: ${bytes}`);
    const head = readFileSync(new URL(`../public${p.thumb}`, import.meta.url)).subarray(0, 12).toString("latin1");
    assert.ok(head.startsWith("RIFF") && head.endsWith("WEBP"), p.thumb);
  }
});
