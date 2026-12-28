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

// G1446: depois de 30 min sem nada ir ao GA, o próximo evento abre uma sessão nova. Sem um
// page_view antes, essa sessão fica sem origem ("(not set)"), e a compra cai nela (pedido 165).
// Então o primeiro evento depois da pausa vai precedido de um page_view com a utm da entrada
// DESTA aba (sessionStorage). O cookie de origem de 7 dias não entra: quem volta orgânico dias
// depois não vira anúncio. Aba que entrou sem utm manda o page_view sem utm. O Pixel não muda.
export const IDLE_MS = 30 * 60 * 1000;
export const ENTRY_UTM_KEY = "collecta.ga.entrada.v1";
const UTM_KEYS = ["utm_source", "utm_medium", "utm_campaign", "utm_content", "utm_term"] as const;
const UTM_MAX = 100;
let lastSent = 0;

function tabStorage(): Storage | null {
  try {
    return typeof sessionStorage === "undefined" ? null : sessionStorage;
  } catch {
    return null;
  }
}

/** Grava a utm da primeira página desta aba, uma vez. Página seguinte não troca. */
export function rememberEntryUTM(): void {
  const s = tabStorage();
  if (!s || typeof window === "undefined" || !window.location) {
    return;
  }
  try {
    if (s.getItem(ENTRY_UTM_KEY) !== null) {
      return;
    }
    const q = new URLSearchParams(window.location.search);
    const utm = new URLSearchParams();
    for (const k of UTM_KEYS) {
      const v = (q.get(k) ?? "").trim();
      // Valor com "@" é jogado fora (e-mail colado num utm), como em lib/visit-origin.ts.
      if (v && !v.includes("@")) {
        utm.set(k, v.slice(0, UTM_MAX));
      }
    }
    s.setItem(ENTRY_UTM_KEY, utm.toString());
  } catch {
    // Sem sessionStorage (Safari privado antigo): o page_view da volta sai sem utm.
  }
}

function entryUTM(): URLSearchParams {
  try {
    return new URLSearchParams(tabStorage()?.getItem(ENTRY_UTM_KEY) ?? "");
  } catch {
    return new URLSearchParams();
  }
}

/** O page_view da volta: o endereço de agora, com a utm da entrada da aba no lugar de qualquer outra. */
export function resumePageView(): object {
  const url = new URL(window.location.href);
  url.hash = "";
  for (const k of UTM_KEYS) {
    url.searchParams.delete(k);
  }
  for (const [k, v] of entryUTM()) {
    url.searchParams.set(k, v);
  }
  const title = typeof document === "undefined" ? undefined : document.title;
  return { page_location: url.toString(), ...(title ? { page_title: title } : {}) };
}

if (typeof window !== "undefined") {
  rememberEntryUTM();
  // O config do GA manda o page_view da página: a contagem começa aqui.
  lastSent = Date.now();
}

function push(name: string, params: object): void {
  const extra = process.env.NODE_ENV === "development" ? { debug_mode: true } : {};
  lastSent = Date.now();
  sendGAEvent("event", name, { ...params, ...extra });
}

export function gaSend(name: string, params: object): void {
  if (!GA_ID || !measuring()) {
    return;
  }
  rememberEntryUTM();
  if (typeof window.gtag !== "function") {
    if (waiting.length < MAX_WAITING) {
      waiting.push([name, params]);
    }
    return;
  }
  const idle = lastSent > 0 && Date.now() - lastSent >= IDLE_MS;
  gaFlush();
  if (idle && name !== "page_view") {
    push("page_view", resumePageView());
  }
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
