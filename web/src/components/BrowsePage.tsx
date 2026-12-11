import { useCallback, useEffect, useMemo, useState } from "react";
import { Check } from "lucide-react";
import { cardImageURL, getCards, getGame, type TrackCard } from "../api";
import { searchHints } from "../brand";
import { brl } from "../format";
import { useLoad } from "../useLoad";
import { useSets } from "../useSets";
import { ligaLanguage } from "../pickedCards";
import { useSelection, type PickedCard } from "../selection";
import LoadError from "./LoadError";
import SetSelect from "./SetSelect";
import { Card } from "./ui/card";
import { Input } from "./ui/input";

export default function BrowsePage() {
  const source = useSets();
  const { sets } = source;
  const [set, setSet] = useState("");
  const [q, setQ] = useState("");
  const { data, error, loading, load } = useLoad(useMemo(() => (set ? () => getCards(set) : null), [set]));
  const cards = useMemo(() => (data && !loading ? data.cards : []), [data, loading]);
  const { has, toggle, backfill } = useSelection();
  // Trocar de jogo abre a tela de novo: o jogo é o das cartas que estão nela.
  const [game] = useState(getGame);
  const pickOf = useCallback(
    (c: TrackCard): PickedCard => ({
      set,
      number: c.number,
      name: c.name,
      priceBRL: c.lowBRL,
      game,
      lang: ligaLanguage(game),
    }),
    [set, game],
  );

  useEffect(() => {
    if (sets.length > 0 && !sets.includes(set)) {
      setSet(sets[0]);
    }
  }, [sets, set]);

  useEffect(() => {
    backfill(cards.map(pickOf));
  }, [cards, pickOf, backfill]);

  const filtered = useMemo(() => {
    const t = q.trim().toLowerCase();
    if (!t) {
      return cards;
    }
    return cards.filter(
      (c) => c.name.toLowerCase().includes(t) || c.number.toLowerCase().includes(t),
    );
  }, [cards, q]);

  return (
    <div className="space-y-4 pb-24">
      <div>
        <p className="mt-1 max-w-2xl text-sm text-slate-400">
          Marque as cartas que a loja quer comprar. Depois, na barra de baixo, baixe a imagem e copie a
          mensagem para o grupo do WhatsApp.
        </p>
      </div>

      <Card className="flex flex-wrap items-end gap-4 p-4">
        <SetSelect source={source} sets={sets} value={set} onChange={setSet} />
        <label className="flex min-w-[200px] flex-1 flex-col gap-1 text-xs text-slate-400">
          Buscar
          <Input
            value={q}
            onChange={(e) => setQ(e.target.value)}
            placeholder={`nome ou número. Ex.: ${searchHints[game] ?? searchHints.onepiece}`}
          />
        </label>
        <div className="text-xs text-slate-500">
          {data && !loading
            ? `${filtered.length} carta${filtered.length === 1 ? "" : "s"}`
            : !error && !source.failed && "carregando…"}
        </div>
      </Card>

      {error && <LoadError onRetry={load}>{`Não carregou as cartas. ${error}`}</LoadError>}

      <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 md:grid-cols-4 lg:grid-cols-6">
        {filtered.map((c) => {
          const pick = pickOf(c);
          const picked = has(pick);
          return (
            <button
              key={c.number}
              onClick={() => toggle(pick)}
              title={c.name}
              className={`group relative overflow-hidden rounded-[12px] border-2 bg-panel text-left transition ${
                picked
                  ? "border-emerald-400 ring-2 ring-emerald-400/40"
                  : "border-outline hover:border-brand"
              }`}
            >
              <img
                src={cardImageURL(set, c.number)}
                alt={c.name}
                loading="lazy"
                className="aspect-[350/489] w-full bg-panel object-cover"
              />
              <span
                className={`absolute right-1.5 top-1.5 flex h-5 w-5 items-center justify-center rounded-[6px] border-2 ${
                  picked
                    ? "border-emerald-400 bg-emerald-400 text-slate-950"
                    : "border-outline bg-page text-transparent group-hover:text-slate-500"
                }`}
              >
                <Check className="h-3 w-3" strokeWidth={3} />
              </span>
              <span className="block truncate px-2 py-1 font-mono text-[11px] text-slate-300">
                {c.number} · {brl(c.lowBRL)}
              </span>
            </button>
          );
        })}
      </div>
    </div>
  );
}
