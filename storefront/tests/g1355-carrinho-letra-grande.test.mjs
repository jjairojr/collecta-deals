import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

// G1355 (review/design.md, "G1355, nome do carrinho com letra grande"). Com letra 200% o nome do
// carrinho cortava em 3 linhas e, no modo html, a foto cobria o nome. Com a linha abaixo de 12em
// (@container), a foto sobe, foto e nome ocupam as 2 colunas e o nome sai sem clamp. A 100% a linha
// passa de 12em: sem as classes de letra grande, a linha é a da #704 (4fa4e24f7ed3).

const ler = (f) => readFileSync(new URL(`../${f}`, import.meta.url), "utf8");

/** A linha do item: do div com key={lineKey(l)} até o aviso do booster. */
const linhaDoItem = (s) => {
  const ini = s.indexOf("<div\n              key={lineKey(l)}");
  const fim = s.indexOf("<BoosterLineNote", ini);
  assert.ok(ini > 0 && fim > ini, "achei a linha do item");
  return s.slice(ini, fim);
};
/** O que vale a 100%: sem o @container, sem as classes @max-[…] e sem o comentário da G1355. */
const a100 = (s) =>
  s
    .replace(/\{\/\* G1355:[\s\S]*?\*\/\}\s*/g, "")
    .replace(/ ?@container(?![\w-])| ?@max-\[[^\]]+\]:[^\s"'`]+/g, "");

const tela = ler("components/cart/CartView.tsx");
const linha = linhaDoItem(tela);

// As 4 classes da #704 (4fa4e24f7ed3), como estavam antes da G1355.
const DA_704 = [
  "sticker grid grid-cols-[64px_1fr] items-center gap-4 rounded-[14px] bg-surface p-4 sm:grid-cols-[78px_1fr_auto_auto] sm:gap-[18px]",
  "relative block aspect-[5/7] w-16 overflow-hidden rounded-[6px] border-[3px] border-outline sm:w-[78px]",
  "min-w-0",
  "font-display line-clamp-3 break-words text-lg font-bold leading-tight text-white underline-offset-4 hover:text-brand-soft hover:underline sm:line-clamp-2 sm:text-[21px]",
];

test("G1355: sem as classes de letra grande, a linha do carrinho é a da #704", () => {
  const classes = [...a100(linha).matchAll(/className="([^"]*)"/g)].map((m) => m[1]);
  // As 4 primeiras classes da linha (linha, foto, div do nome, link do nome) voltam às da #704.
  assert.deepEqual(classes.slice(0, 4), DA_704);
  // As linhas pequenas (meta e vendedor) e o bloco de quantidade e preço não são da G1355.
  assert.ok(classes.includes("truncate text-xs text-muted"));
  assert.ok(
    classes.includes(
      "col-span-2 flex flex-wrap items-center gap-x-3 gap-y-2 sm:col-span-1 sm:flex-col sm:items-end",
    ),
  );
  // A 100% o resto da tela não leva classe de container. Lote 2: a barra de pagar do celular é
  // da G1288 (já na main), com o @container dela, e fica fora desta conta.
  const ini = tela.indexOf("{/* G1288:");
  const barra = tela.slice(ini, tela.indexOf("    </Container>", ini));
  assert.match(barra, /ref=\{payBar\}[^\n]*@container"/, "achei a barra da G1288");
  const fora = tela.replace(linha, "").replace(barra, "");
  assert.doesNotMatch(fora, /@container(?![\w-])|@max-\[/);
});

test("G1355: a linha é o container e as 4 classes estão no lugar certo", () => {
  // Linha do item: o container que mede a largura em em.
  assert.match(
    linha,
    /className="sticker grid grid-cols-\[64px_1fr\] [^"]*sm:grid-cols-\[78px_1fr_auto_auto\][^"]* @container"/,
  );
  // Foto: com letra grande ocupa as 2 colunas e fica em cima do nome.
  assert.match(
    linha,
    /tabIndex=\{-1\}\s+aria-hidden="true"\s+className="relative block aspect-\[5\/7\] w-16 [^"]* @max-\[12em\]:col-span-2"/,
  );
  // Nome: o div também ocupa as 2 colunas, e o link perde o clamp.
  assert.match(linha, /<div className="min-w-0 @max-\[12em\]:col-span-2">\s*<Link/);
  assert.match(
    linha,
    /className="font-display line-clamp-3 break-words [^"]*sm:line-clamp-2 sm:text-\[21px\] @max-\[12em\]:line-clamp-none"\s*>\s*\{lineTitle\(l\)\}/,
  );
  // Só estas 4: nenhuma outra classe de container na linha, e o limite é sempre 12em.
  assert.equal((linha.match(/@container(?![\w-])/g) ?? []).length, 1);
  assert.deepEqual(
    [...linha.matchAll(/@max-\[[^\]]+\]:[^\s"'`]+/g)].map((m) => m[0]),
    [
      "@max-[12em]:col-span-2",
      "@max-[12em]:col-span-2",
      "@max-[12em]:line-clamp-none",
      // G1356: o meta e o vendedor quebram no mesmo container (tests/g1356-carrinho-linhas-pequenas.test.mjs).
      "@max-[12em]:whitespace-normal",
      "@max-[12em]:break-words",
      "@max-[12em]:whitespace-normal",
      "@max-[12em]:break-words",
    ],
  );
});

test("G1355: 12em fica entre a letra 200% e a letra 100% (medidas do Designer)", () => {
  const limite = Number(linha.match(/@max-\[(\d+(?:\.\d+)?)em\]/)[1]);
  // Largura útil da linha a 100%: 15em (320 Chrome), 14,25em (320 WebKit), 16,75em ou mais a 360.
  for (const a100em of [15, 14.25, 16.75]) assert.ok(limite < a100em, `100%: ${a100em}em não dispara`);
  // A 200%: de 5,3em a 9,7em (pior: 390 no modo texto, 310 px / 32 px).
  for (const a200em of [5.3, 9.7, 310 / 32]) assert.ok(limite > a200em, `200%: ${a200em}em dispara`);
  // 16em e 17em empilhavam a 320 com letra 100%: reprovados.
  assert.equal(limite, 12);
});
