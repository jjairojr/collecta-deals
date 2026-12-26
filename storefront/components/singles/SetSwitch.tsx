"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { ChevronDown } from "lucide-react";
import { plain } from "@/lib/card-name";
import { type SetSummary, setPath } from "@/lib/sets";

// G1160: trocar de coleção no celular sem descer até "Outras coleções" no pé. Botão ao lado do
// FILTROS e folha no mesmo padrão da folha de filtros. A ordem é a do pé (mais cartas primeiro).
// Com mais de 10 coleções, um campo filtra a lista pelo código ou pelo nome.
export const SET_SEARCH_FROM = 10;

export default function SetSwitch({
  game,
  current,
  sets,
}: {
  game: string;
  current: string;
  sets: SetSummary[];
}) {
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState("");
  useEffect(() => {
    if (!open) {
      return;
    }
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        setOpen(false);
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [open]);

  if (sets.length < 2) {
    return null;
  }
  return (
    <>
      <button
        type="button"
        aria-haspopup="dialog"
        aria-expanded={open}
        onClick={() => setOpen(true)}
        className="flex min-h-11 shrink-0 items-center gap-2 rounded-[8px] border-[3px] border-outline bg-surface px-3 font-pixel text-[10px] text-white md:hidden"
      >
        COLECOES <ChevronDown aria-hidden className="h-3.5 w-3.5" />
      </button>
      {open && (
        <SetSheet game={game} current={current} sets={sets} query={query} onQuery={setQuery} onClose={() => setOpen(false)} />
      )}
    </>
  );
}

/** Busca da folha: pelo código ou pelo nome, sem acento nem caixa. Vazio devolve todas, na ordem. */
export function matchSets(sets: SetSummary[], query: string): SetSummary[] {
  const q = plain(query);
  return q ? sets.filter((s) => plain(`${s.code} ${s.label}`).includes(q)) : sets;
}

export function SetSheet({
  game,
  current,
  sets,
  query,
  onQuery,
  onClose,
}: {
  game: string;
  current: string;
  sets: SetSummary[];
  query: string;
  onQuery: (q: string) => void;
  onClose: () => void;
}) {
  const here = sets.find((s) => s.code === current);
  const shown = matchSets(sets, query);
  return (
    <div className="fixed inset-0 z-50 flex flex-col justify-end md:hidden">
      <button
        type="button"
        aria-label="Fechar coleções"
        onClick={onClose}
        className="absolute inset-0 bg-outline/70"
      />
      <div
        role="dialog"
        aria-modal="true"
        aria-labelledby="trocar-colecao"
        className="relative max-h-[80dvh] w-full overflow-y-auto rounded-t-[20px] border-t-4 border-brand bg-surface p-5 md:mx-auto md:max-w-xl md:border-x-4"
      >
        <h2 id="trocar-colecao" className="font-display text-2xl font-bold leading-none text-white">
          Trocar coleção
        </h2>
        {here && <p className="mt-2 text-sm text-muted">Você está em {here.label}</p>}
        {sets.length > SET_SEARCH_FROM && (
          <input
            type="search"
            aria-label="Buscar coleção"
            placeholder="Buscar coleção"
            value={query}
            onChange={(e) => onQuery(e.target.value)}
            className="mt-4 min-h-11 w-full rounded-[8px] border-[3px] border-outline bg-ink px-3 text-base text-white placeholder:text-faint focus:border-brand focus:outline-none"
          />
        )}
        <ul className="mt-4 grid gap-1">
          {shown.map((s) => {
            const isHere = s.code === current;
            return (
              <li key={s.code}>
                <Link
                  href={setPath(game, s.code)}
                  aria-current={isHere ? "page" : undefined}
                  onClick={onClose}
                  className={`flex min-h-11 items-center justify-between gap-3 rounded-[8px] px-3 text-sm font-bold ${isHere ? "text-brand" : "text-white"}`}
                >
                  <span>{s.label}</span>
                  <span className="shrink-0 text-muted">
                    {s.count} {s.count === 1 ? "carta" : "cartas"}
                  </span>
                </Link>
              </li>
            );
          })}
          {shown.length === 0 && <li className="px-3 py-3 text-sm text-muted">Nenhuma coleção com esse nome.</li>}
        </ul>
      </div>
    </div>
  );
}
