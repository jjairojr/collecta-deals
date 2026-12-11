import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const view = readFileSync(path.join(root, "components/checkout/CheckoutView.tsx"), "utf8");

// No iPhone, a rolagem suave pedida junto com a troca de etapa se perde quando a etapa
// nova é mais curta, e o cliente fica olhando o rodapé.
test("a troca de etapa sobe ao topo sem rolagem suave, depois que a etapa está na tela", () => {
  assert.doesNotMatch(view, /scrollTo\(\{[^}]*smooth/);
  assert.match(view, /useLayoutEffect\(\(\) => \{[^]*?window\.scrollTo\(\{ top: 0, behavior: "instant" \}\);[^]*?\}, \[stepShown\]\);/);
});
