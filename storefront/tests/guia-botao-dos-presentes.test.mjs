import "./hooks.mjs";
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

const { GUIDES, guideBySlug, SHELF_ID } = await import("../lib/guides.ts");

const { GIFT_GUIDE_SLUG } = await import("../lib/gift-pickup.ts");
const guia = guideBySlug(GIFT_GUIDE_SLUG);

test("o botão do alto e o link da faixa levam à prateleira, e somem com ela", () => {
  assert.equal(guia.shelf.jump, "Ver os presentes");
  const links = guia.sections.flatMap((s) => s.body).filter((p) => typeof p !== "string" && p.link?.href.startsWith("#"));
  assert.deepEqual(
    links.map((p) => [p.lead, p.link.label, p.link.href]),
    [["Até R$ 100.", "Ver os presentes até R$ 100", `#${SHELF_ID}`]],
  );
  // Só este guia tem o botão; os outros ficam como eram.
  assert.deepEqual(GUIDES.filter((g) => g.shelf?.jump).map((g) => g.slug), [GIFT_GUIDE_SLUG]);
  const pagina = readFileSync(new URL("../app/guia/[slug]/page.tsx", import.meta.url), "utf8");
  assert.match(pagina, /const hasShelf = products\.length > 0;\s+const jump = hasShelf \? guide\.shelf\?\.jump : undefined;/);
  assert.match(pagina, /\{p\.link && \(hasShelf \|\| !p\.link\.href\.startsWith\("#"\)\)/);
  assert.match(pagina, /\{guide\.shelf && hasShelf && \(\s+<section id=\{jump \? SHELF_ID : undefined\}/);
});
