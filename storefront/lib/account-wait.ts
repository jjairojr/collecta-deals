"use client";

import { useEffect, useState } from "react";

/**
 * G1447, ajuste do Lead (26023): o begin_checkout e a compra esperam a conta responder para
 * levar `conta` (sim ou não), mas no máximo este tempo. A /api/conta/me não tem limite de
 * tempo; sem o teto, uma resposta lenta ou a aba fechada cedo segura o Purchase do Pixel.
 */
export const ACCOUNT_WAIT_MS = 1500;

/**
 * Diz se o evento já pode sair: a conta respondeu, ou passou `ACCOUNT_WAIT_MS` desde que a
 * tela abriu com a conta carregando. Passado o teto, o evento sai sem `conta`, porque
 * `accountParam("loading")` não devolve nada.
 */
export function useAccountWait(status: "loading" | "anon" | "ready"): boolean {
  const [timedOut, setTimedOut] = useState(false);
  const loading = status === "loading";
  useEffect(() => {
    if (!loading || timedOut) {
      return;
    }
    const t = setTimeout(() => setTimedOut(true), ACCOUNT_WAIT_MS);
    return () => clearTimeout(t);
  }, [loading, timedOut]);
  return !loading || timedOut;
}
