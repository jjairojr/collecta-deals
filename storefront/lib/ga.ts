"use client";

import { sendGAEvent } from "@next/third-parties/google";
import { measuring } from "@/lib/measure";

export const GA_ID = process.env.NEXT_PUBLIC_GA_ID;

declare global {
  interface Window {
    gtag?: (...args: unknown[]) => void;
  }
}

// Quem entra direto numa página (anúncio, Google, ChatGPT) roda os efeitos da
// página antes de o GA existir. O gtag descarta evento posto na fila antes do
// "config", então o view_item da entrada se perdia. Aqui o evento espera o GA.
const MAX_WAITING = 50;
let waiting: [string, object][] = [];

function push(name: string, params: object): void {
  const extra = process.env.NODE_ENV === "development" ? { debug_mode: true } : {};
  sendGAEvent("event", name, { ...params, ...extra });
}

export function gaSend(name: string, params: object): void {
  if (!GA_ID || !measuring()) {
    return;
  }
  if (typeof window.gtag !== "function") {
    if (waiting.length < MAX_WAITING) {
      waiting.push([name, params]);
    }
    return;
  }
  gaFlush();
  push(name, params);
}

/** Manda o que esperava, na ordem. Devolve false se o GA ainda não existe. */
export function gaFlush(): boolean {
  if (typeof window === "undefined" || typeof window.gtag !== "function") {
    return false;
  }
  const held = waiting;
  waiting = [];
  for (const [name, params] of held) {
    push(name, params);
  }
  return true;
}
