import { Check } from "lucide-react";
import { brl2 } from "../format";
import { knownDetail, knownTitle, moreKnown, type FormKind, type Known } from "../sameProduct";
import CardArt from "./CardArt";
import { Button } from "./ui/button";
import { Checkbox } from "./ui/checkbox";

const ROWS = 3;

// "Já temos": o produto do estoque igual ao que a pessoa está cadastrando. chosen é o que ela
// confirmou no "É este"; o preço dele só vai junto se ela marcar a caixa.
export default function KnownProducts({
  kind,
  found,
  chosen,
  onChoose,
  samePrice,
  onSamePrice,
  paidBRL,
}: {
  kind: FormKind;
  found: Known[];
  chosen: Known | null;
  onChoose: (known: Known) => void;
  samePrice: boolean;
  onSamePrice: (on: boolean) => void;
  paidBRL: number;
}) {
  const rows = chosen ? [chosen] : found.slice(0, ROWS);
  if (rows.length === 0) {
    return null;
  }
  const hidden = chosen ? 0 : found.length - rows.length;
  return (
    <div
      role="group"
      aria-label="Produto que já temos"
      className="col-span-full space-y-2 rounded-[10px] border-2 border-outline bg-raised/60 p-3 text-sm"
    >
      {rows.map((k) => (
        <div key={k.id} className="flex flex-wrap items-center gap-x-3 gap-y-2">
          <CardArt
            set={k.ref.set}
            number={k.ref.number}
            name={k.ref.name}
            game={k.ref.game}
            imageURL={k.ref.imageURL}
            className="h-12 w-[34px] shrink-0 rounded"
          />
          <div className={`min-w-0 flex-1 sm:max-w-[70%] sm:flex-none sm:basis-auto ${chosen ? "basis-40" : "basis-32"}`}>
            <div className="font-semibold text-fg">
              {knownTitle(k)}
              {k.units > 0 && k.askBRL > 0 && !k.onSite && <span className="font-normal text-amber-300"> · fora do site</span>}
            </div>
            <div className="line-clamp-2 text-xs text-slate-400">{knownDetail(k, chosen ? [] : found)}</div>
          </div>
          {chosen ? (
            <span role="status" className="inline-flex items-center gap-1 text-xs font-bold text-emerald-300">
              <Check className="h-4 w-4" /> Mesmo produto
            </span>
          ) : (
            <Button variant="outline" size="sm" className="max-sm:h-11" onClick={() => onChoose(k)} whileStale>
              É este
            </Button>
          )}
        </div>
      ))}
      {hidden > 0 && <p className="text-xs text-slate-400">{moreKnown(hidden, kind)}</p>}
      {chosen && chosen.askBRL > 0 && (
        <label className="flex min-h-9 cursor-pointer items-start gap-2 border-t-2 border-outline pt-3 max-sm:min-h-11">
          <Checkbox checked={samePrice} onChange={(e) => onSamePrice(e.target.checked)} className="mt-0.5 shrink-0" />
          <span>
            Usar o mesmo preço neste lote: {brl2(chosen.askBRL)} no Pix
            {chosen.cardBRL > 0 ? ` e ${brl2(chosen.cardBRL)} no cartão` : ""}
            {samePrice && paidBRL > chosen.askBRL && (
              <span className="block text-xs text-amber-300">É menos do que você pagou agora: {brl2(paidBRL)}.</span>
            )}
          </span>
        </label>
      )}
    </div>
  );
}
