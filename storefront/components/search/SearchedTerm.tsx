"use client";

import { usePublishTerm } from "@/lib/use-site-search";

/** Deixa o termo buscado escrito na caixa do topo. */
export default function SearchedTerm({ term }: { term: string }) {
  usePublishTerm(term);
  return null;
}
