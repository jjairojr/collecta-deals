export const writeCodeHeader = "X-Write-Code";
export const writeAttemptHeader = "X-Write-Attempt";

// Cada gravação sai com um código próprio: o servidor grava uma vez por código e
// responde de novo a quem repetir. Sem gerador de código, o envio segue sem ele.
export function addWriteCode(headers: Headers, method: string, newId: (() => string) | undefined = codeMaker()): void {
  if (["GET", "HEAD"].includes(method.toUpperCase()) || headers.has(writeCodeHeader) || !newId) {
    return;
  }
  headers.set(writeCodeHeader, newId());
  headers.set(writeAttemptHeader, "1");
}

// Fora de https e de localhost o navegador não oferece randomUUID.
export function codeMaker(): (() => string) | undefined {
  return typeof crypto !== "undefined" && typeof crypto.randomUUID === "function" ? () => crypto.randomUUID() : undefined;
}
