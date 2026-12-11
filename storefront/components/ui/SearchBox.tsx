"use client";

import { useRouter } from "next/navigation";
import { useState } from "react";
import { trackSearch } from "@/lib/analytics";

// Busca de cartas no corpo da página, com o mesmo destino e a mesma medição da
// busca do topo. Sem JavaScript, o formulário abre a mesma busca sozinho.
export default function SearchBox({ label }: { label: string }) {
  const router = useRouter();
  const [q, setQ] = useState("");

  const search = (e: React.FormEvent) => {
    e.preventDefault();
    const term = q.trim();
    if (term) {
      trackSearch(term);
    }
    router.push(term ? `/singles?q=${encodeURIComponent(term)}` : "/singles");
  };

  return (
    <form
      action="/singles"
      onSubmit={search}
      className="sticker flex w-full max-w-md items-stretch overflow-hidden rounded-[10px] bg-white [--sh:4px]"
    >
      <input
        name="q"
        value={q}
        onChange={(e) => setQ(e.target.value)}
        placeholder="Nome ou número da carta"
        aria-label={label}
        className="min-w-0 flex-1 bg-transparent px-3.5 py-2.5 text-base text-outline outline-none placeholder:text-faint sm:text-sm"
      />
      <button
        type="submit"
        className="border-l-4 border-outline bg-brand-soft px-4 font-pixel text-[10px] text-outline"
      >
        BUSCAR
      </button>
    </form>
  );
}
