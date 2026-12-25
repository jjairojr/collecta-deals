"use client";

import { useState, useSyncExternalStore } from "react";
import { keepsServerCopy } from "@/lib/layout-jsonld";

const subscribe = () => () => {};

/**
 * G1069: bloco de dados estruturados do layout, com id fixo. No servidor e na hidratação, sai
 * igual ao JsonLd. Numa montagem só do navegador, se o mesmo bloco já está na página, ele fica
 * e este não entra. A conta é feita uma vez, na montagem.
 */
export default function LayoutJsonLd({ id, text }: { id: string; text: string }) {
  const clientRender = useSyncExternalStore(
    subscribe,
    () => true,
    () => false,
  );
  const [skip] = useState(() =>
    keepsServerCopy(clientRender, typeof document === "undefined" ? null : document.getElementById(id), text),
  );
  if (skip) return null;
  return <script id={id} type="application/ld+json" dangerouslySetInnerHTML={{ __html: text }} />;
}
