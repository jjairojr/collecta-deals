import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import { errorMessage } from "../src/errors.ts";
import { addWriteCode, writeAttemptHeader, writeCodeHeader } from "../src/writeCode.ts";

test("cada gravação sai com um código novo, e leitura sai sem", () => {
  const codes = ["POST", "PUT", "patch", "DELETE"].map((method) => {
    const headers = new Headers();
    addWriteCode(headers, method);
    assert.equal(headers.get(writeAttemptHeader), "1", method);
    return headers.get(writeCodeHeader);
  });
  assert.equal(new Set(codes).size, 4);
  assert.match(codes[0], /^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$/);

  const read = new Headers();
  addWriteCode(read, "GET");
  assert.equal(read.has(writeCodeHeader), false);
});

test("código que a tela já escolheu não muda, e sem gerador o envio segue sem código", () => {
  const own = new Headers({ [writeCodeHeader]: "meu", [writeAttemptHeader]: "2" });
  addWriteCode(own, "POST");
  assert.deepEqual([own.get(writeCodeHeader), own.get(writeAttemptHeader)], ["meu", "2"]);

  const plain = new Headers();
  addWriteCode(plain, "POST", null);
  assert.equal(plain.has(writeCodeHeader), false);
});

test("os avisos do servidor chegam inteiros à tela", () => {
  const go = readFileSync(new URL("../../internal/api/write_guard.go", import.meta.url), "utf8");
  const notices = [...go.matchAll(/^\twrite\w+\s+= "([A-ZÀ-Ú][^"]+\.)"$/gm)].map((m) => m[1]);
  assert.equal(notices.length, 8);
  for (const text of notices) {
    assert.equal(errorMessage(text.startsWith("Nada") ? 503 : 409, JSON.stringify({ message: text }), true), text);
  }
});
