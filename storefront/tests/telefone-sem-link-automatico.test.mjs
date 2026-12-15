import test from "node:test";
import assert from "node:assert/strict";
import { readdirSync, readFileSync } from "node:fs";
import ts from "typescript";

// Lote 210 (G231): o Safari do iPhone não pode transformar o telefone do rodapé em link
// antes de o React ligar. O Next escreve a etiqueta a partir do `metadata` do layout.
const app = new URL("../app/", import.meta.url);
const ler = (p) => readFileSync(new URL(p, app), "utf8");

function metadataDe(source) {
  const file = ts.createSourceFile("layout.tsx", source, ts.ScriptTarget.ES2022, true, ts.ScriptKind.TSX);
  for (const st of file.statements.filter(ts.isVariableStatement)) {
    for (const d of st.declarationList.declarations) {
      if (d.name.getText() === "metadata" && ts.isObjectLiteralExpression(d.initializer)) {
        return Object.fromEntries(
          d.initializer.properties.filter(ts.isPropertyAssignment).map((p) => [p.name.getText(), p.initializer.getText()]),
        );
      }
    }
  }
  return {};
}

test("o metadata do layout desliga o link automático de telefone", () => {
  assert.match(metadataDe(ler("layout.tsx")).formatDetection ?? "", /^\{\s*telephone:\s*false,?\s*\}$/);
});

test("nenhuma página troca essa regra", () => {
  const outras = readdirSync(app, { recursive: true })
    .filter((f) => /\.tsx?$/.test(f) && f !== "layout.tsx")
    .filter((f) => /formatDetection|format-detection/.test(ler(f)));
  assert.deepEqual(outras, []);
});
