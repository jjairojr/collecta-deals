import "server-only";

import { cookies } from "next/headers";
import { decodeCart, encodeCart, type CartRef } from "@/lib/inapp";

export const HANDOFF_COOKIE = "collecta_handoff";
const MAX_AGE = 5 * 60;

// Só SKU e quantidade: com nome, preço e foto, 7 itens já passavam dos 4 KB de um cookie e o
// carrinho se perdia (lote 242). O resto sai do catálogo na leitura.
export async function setHandoffCookie(lines: CartRef[]): Promise<void> {
  const jar = await cookies();
  jar.set(HANDOFF_COOKIE, encodeCart(lines), {
    httpOnly: true,
    secure: process.env.NODE_ENV === "production",
    sameSite: "lax",
    path: "/",
    maxAge: MAX_AGE,
  });
}

export async function takeHandoffCookie(): Promise<CartRef[]> {
  const jar = await cookies();
  const raw = jar.get(HANDOFF_COOKIE)?.value;
  if (!raw) {
    return [];
  }
  jar.set(HANDOFF_COOKIE, "", { path: "/", maxAge: 0 });
  return decodeCart(raw);
}
