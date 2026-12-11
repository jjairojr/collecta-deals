import { useCallback, useEffect, useState } from "react";
import EmptyState from "./EmptyState";
import { ExternalLink, LayoutGrid, List } from "lucide-react";
import { getBuyout, getGame, type BuyoutCandidate, type BuyoutMode, type BuyoutSort } from "../api";
import { brl, usd, stampLabel } from "../format";
import { useSets } from "../useSets";
import { ligaLanguage } from "../pickedCards";
import { useSelection, type PickedCard } from "../selection";
import BuyoutGrid from "./BuyoutGrid";
import SetSelect, { ALL_SETS } from "./SetSelect";
import { Badge } from "./ui/badge";
import { Card } from "./ui/card";
import { Checkbox } from "./ui/checkbox";
import { Input } from "./ui/input";
import { FilterPriceInput, moneyRow } from "./ui/money-input";
import { Select } from "./ui/select";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "./ui/table";
import { ToggleGroup } from "./ui/toggle-group";

function isBuyoutSort(v: string): v is BuyoutSort {
  return v === "best" || v === "score" || v === "lift" || v === "profit" || v === "copies";
}

const mainCharHints: Record<string, string> = {
  onepiece: "(bando do Chapéu de Palha + Hancock + Law)",
  pokemon: "(Pikachu, Charizard, evoluções do Eevee…)",
  riftbound: "(Jinx, Ahri, Yasuo, Viktor…)",
  lorcana: "(Mickey, Elsa, Stitch, Maleficent…)",
  gundam: "(RX-78, Char, Unicorn, Barbatos…)",
};

export default function BuyoutPage() {
  const source = useSets();
  const { sets } = source;
  const [set, setSet] = useState(ALL_SETS);
  const [mode, setMode] = useState<BuyoutMode>("buyout");
  const [budget, setBudget] = useState(500);
  const [minFloor, setMinFloor] = useState(20);
  const [minGap, setMinGap] = useState(50);
  const [shipping, setShipping] = useState(15);
  const [sort, setSort] = useState<BuyoutSort>("best");
  const [mainChars, setMainChars] = useState(false);
  const [spOnly, setSpOnly] = useState(false);
  const snipe = mode === "snipe";
  const isOnePiece = getGame() === "onepiece";
  const [layout, setLayout] = useState<"grid" | "table">("grid");
  const [rows, setRows] = useState<BuyoutCandidate[]>([]);
  const [date, setDate] = useState("");
  const [fxRate, setFxRate] = useState(0);
  const [ready, setReady] = useState(true);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const { has, toggle, backfill } = useSelection();
  // Trocar de jogo abre a tela de novo: o jogo é o das cartas que estão nela.
  const [game] = useState(getGame);
  const pickOf = useCallback(
    (c: BuyoutCandidate): PickedCard => ({
      set: c.set ?? set,
      number: c.number,
      name: c.name,
      priceBRL: c.floor,
      game,
      lang: ligaLanguage(game),
    }),
    [set, game],
  );

  useEffect(() => {
    if (sets.length > 0 && set !== ALL_SETS && !sets.includes(set)) {
      setSet(sets[0]);
    }
  }, [sets, set]);

  useEffect(() => {
    backfill(rows.map(pickOf));
  }, [rows, pickOf, backfill]);

  useEffect(() => {
    const id = window.setTimeout(() => {
      let current = true;
      setLoading(true);
      setError(null);
      getBuyout(set, budget, minFloor, shipping, sort, mainChars, mode, minGap, spOnly)
        .then((r) => {
          if (current) {
            setRows(r.candidates);
            setDate(r.date);
            setFxRate(r.fxRate);
            setReady(r.ready);
          }
        })
        .catch((err: unknown) =>
          setError(err instanceof Error ? err.message : "Não deu para carregar o buyout. Tente de novo."),
        )
        .finally(() => current && setLoading(false));
      return () => {
        current = false;
      };
    }, 250);
    return () => window.clearTimeout(id);
  }, [set, budget, minFloor, shipping, sort, mainChars, mode, minGap, spOnly]);

  function switchMode(next: BuyoutMode) {
    setMode(next);
    setSort(next === "snipe" ? "lift" : "best");
  }

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <p className="mt-1 max-w-2xl text-sm text-slate-400">
            {snipe ? (
              <>
                Cartas em que o anúncio NM mais barato está pelo menos{" "}
                <span className="text-slate-200">a sua diferença mínima</span> abaixo do próximo preço: alguém
                anunciou barato demais. Compre as unidades desse piso e revenda perto do próximo anúncio. Em
                ordem de maior diferença; o frete sai do lucro.
              </>
            ) : (
              <>
                Cartas em que comprar os anúncios NM mais baratos sobe mais o piso, dentro do seu orçamento.
                Muitas unidades baratas juntas dão nota baixa: gastam o orçamento e o piso quase não sobe.
                Cada loja diferente soma um frete, descontado do lucro.
              </>
            )}
          </p>
        </div>
        <ToggleGroup
          value={mode}
          onChange={(v) => switchMode(v === "snipe" ? "snipe" : "buyout")}
          options={[
            { value: "buyout", label: "Buyout" },
            { value: "snipe", label: "Preço errado" },
          ]}
        />
      </div>

      <Card className={`flex flex-wrap gap-4 p-4 ${moneyRow}`}>
        <SetSelect source={source} sets={sets} value={set} onChange={setSet} allowAll />
        {snipe ? (
          <ControlField label="Diferença mínima (%)">
            <Input
              type="number"
              value={minGap}
              min={0}
              step={10}
              onChange={(e) => setMinGap(Math.max(0, Number(e.target.value)))}
              className="w-28"
            />
          </ControlField>
        ) : (
          <ControlField label="Orçamento (R$)">
            <FilterPriceInput
              value={budget}
              onChange={setBudget}
              className="w-32"
            />
          </ControlField>
        )}
        <ControlField label="Piso mínimo (R$)">
          <FilterPriceInput
            value={minFloor}
            onChange={setMinFloor}
            className="w-28"
          />
        </ControlField>
        <ControlField label="Frete por loja (R$)">
          <FilterPriceInput
            value={shipping}
            onChange={setShipping}
            className="w-32"
          />
        </ControlField>
        <ControlField label="Ordenar por">
          <Select
            value={sort}
            onChange={(e) => {
              if (isBuyoutSort(e.target.value)) {
                setSort(e.target.value);
              }
            }}
            className="w-[350px] max-w-full"
          >
            <option value="best">Melhor (poucas unidades, alta e lucro altos)</option>
            <option value="score">Nota de domínio do piso</option>
            <option value="lift">Maior alta %</option>
            <option value="profit">Maior lucro</option>
            <option value="copies">Menos unidades</option>
          </Select>
        </ControlField>
        <label className="no-label flex cursor-pointer items-center gap-2 pb-1.5 text-xs text-slate-300">
          <Checkbox
            accent="emerald"
            checked={mainChars}
            onChange={(e) => setMainChars(e.target.checked)}
          />
          Só personagens principais
          <span className="text-slate-500">{mainCharHints[getGame()] ?? mainCharHints.onepiece}</span>
        </label>
        {isOnePiece && (
          <label className="no-label flex cursor-pointer items-center gap-2 pb-1.5 text-xs text-slate-300">
            <Checkbox accent="emerald" checked={spOnly} onChange={(e) => setSpOnly(e.target.checked)} />
            Só SP
            <span className="text-slate-500">(arte paralela especial)</span>
          </label>
        )}
      </Card>

      {error ? (
        <Panel>Não deu para carregar. {error}</Panel>
      ) : !ready ? (
        <Panel>Ainda sem leitura com preços. Precisa de uma leitura com a escada de preços.</Panel>
      ) : rows.length === 0 ? (
        <Panel>
          {snipe
            ? "Nenhum preço errado com essa diferença e esse piso. Baixe a diferença mínima."
            : "Nenhuma carta para esse orçamento e esse piso. Suba o orçamento."}
        </Panel>
      ) : (
        <>
          <div className="flex items-center justify-between text-sm text-slate-400">
            <span>
              <span className="font-medium text-slate-200">{rows.length}</span> carta
              {rows.length === 1 ? "" : "s"}
              {date && <span className="ml-2 text-xs text-slate-500">· leitura de {stampLabel(date)}</span>}
              {loading && <span className="ml-2 text-xs text-slate-500">· atualizando…</span>}
            </span>
            <div className="inline-flex rounded-[8px] border-2 border-outline bg-panel p-0.5">
              <button
                onClick={() => setLayout("grid")}
                aria-label="Ver em cartões"
                className={`rounded-[6px] p-1.5 transition-colors ${
                  layout === "grid"
                    ? "bg-brand/20 text-brand-label"
                    : "text-slate-400 hover:text-slate-200"
                }`}
              >
                <LayoutGrid className="h-4 w-4" />
              </button>
              <button
                onClick={() => setLayout("table")}
                aria-label="Ver em tabela"
                className={`rounded-[6px] p-1.5 transition-colors ${
                  layout === "table"
                    ? "bg-brand/20 text-brand-label"
                    : "text-slate-400 hover:text-slate-200"
                }`}
              >
                <List className="h-4 w-4" />
              </button>
            </div>
          </div>

          {layout === "grid" ? (
            <BuyoutGrid rows={rows} set={set} mode={mode} fxRate={fxRate} pickOf={pickOf} has={has} toggle={toggle} />
          ) : (
            <BuyoutTable rows={rows} set={set} fxRate={fxRate} pickOf={pickOf} has={has} toggle={toggle} />
          )}
        </>
      )}
      <p className="text-xs text-slate-500">
        {snipe ? (
          <>
            "Próximo preço" é o segundo NM mais barato: o teto que outro anúncio já mostra. Alguém pode
            anunciar mais barato depois, então é uma meta, não um preço garantido. O lucro supõe comprar
            todas as unidades do piso e revender perto do próximo preço, menos um frete por loja. "Venda
            TCG" é o anúncio NM mais barato dos EUA agora.
          </>
        ) : (
          <>
            "Novo piso" é o próximo anúncio NM depois de comprar os baratos. Alguém pode anunciar mais
            barato depois, então é um teto provável, não um preço garantido. O lucro supõe revender todas
            as unidades compradas no novo piso. "Venda TCG" é o anúncio NM mais barato dos EUA agora;
            "Folga" compara esse valor com o piso dominado, em dólar. A procura ainda não entra direito na
            conta (usa o número de vendedores no lugar); com 2 dias ou mais de leituras, a velocidade de
            venda melhora a nota.
          </>
        )}
      </p>
    </div>
  );
}

function ControlField({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <label className="flex max-w-full flex-col gap-1.5 text-[10px] font-medium uppercase tracking-wide text-slate-500">
      {label}
      {children}
    </label>
  );
}

function BuyoutTable({
  rows,
  set,
  fxRate,
  pickOf,
  has,
  toggle,
}: {
  rows: BuyoutCandidate[];
  set: string;
  fxRate: number;
  pickOf: (c: BuyoutCandidate) => PickedCard;
  has: (card: PickedCard) => boolean;
  toggle: (item: PickedCard) => void;
}) {
  return (
    <div className="sticker sticker-sm overflow-x-auto rounded-[12px] bg-panel">
      <Table className="min-w-[1040px]">
        <TableHeader>
          <TableRow className="hover:bg-transparent">
            <TableHead className="px-3"></TableHead>
            {set === ALL_SETS && <TableHead className="px-3">Coleção</TableHead>}
            <TableHead className="px-3">Número</TableHead>
            <TableHead className="px-3">Nome</TableHead>
            <TableHead className="px-3 text-right">Piso → próximo</TableHead>
            <TableHead className="px-3 text-right">Alta</TableHead>
            {fxRate > 0 && <TableHead className="px-3 text-right">Venda TCG</TableHead>}
            <TableHead className="px-3 text-right">Compra</TableHead>
            <TableHead className="px-3 text-right">Frete</TableHead>
            <TableHead className="px-3 text-right">Unidades</TableHead>
            <TableHead className="px-3 text-right">Lojas</TableHead>
            <TableHead className="px-3 text-right">Lucro líquido</TableHead>
            <TableHead className="px-3 text-right">NM à venda</TableHead>
            <TableHead className="px-3 text-right">Vendedores</TableHead>
            <TableHead className="px-3 text-right">Link</TableHead>
          </TableRow>
        </TableHeader>
        <TableBody>
          {rows.map((c) => (
            <TableRow key={`${c.set ?? ""}${c.number}`}>
              <TableCell className="px-3 py-2.5">
                <Checkbox
                  accent="emerald"
                  checked={has(pickOf(c))}
                  onChange={() => toggle(pickOf(c))}
                />
              </TableCell>
              {set === ALL_SETS && (
                <TableCell className="whitespace-nowrap px-3 py-2.5 font-mono text-xs text-slate-400">
                  {c.set}
                </TableCell>
              )}
              <TableCell className="whitespace-nowrap px-3 py-2.5 font-mono text-xs text-slate-300">
                {c.number}
              </TableCell>
              <TableCell className="px-3 py-2.5 text-slate-100">{c.name}</TableCell>
              <TableCell className="whitespace-nowrap px-3 py-2.5 text-right tabular-nums text-slate-300">
                {brl(c.floor)} <span className="text-slate-500">→</span> {brl(c.nextFloor)}
              </TableCell>
              <TableCell className="whitespace-nowrap px-3 py-2.5 text-right">
                <Badge variant="emerald">+{Math.round(c.liftPct)}%</Badge>
              </TableCell>
              {fxRate > 0 && (
                <TableCell className="whitespace-nowrap px-3 py-2.5 text-right tabular-nums text-sky-200">
                  {c.tcgUrl && c.sellUSD ? (
                    <a
                      href={c.tcgUrl}
                      target="_blank"
                      rel="noreferrer"
                      className="inline-flex items-center gap-1 hover:underline"
                    >
                      {usd(c.sellUSD)} <ExternalLink className="h-3 w-3" />
                    </a>
                  ) : (
                    <span className="text-slate-600">—</span>
                  )}
                </TableCell>
              )}
              <TableCell className="whitespace-nowrap px-3 py-2.5 text-right tabular-nums text-slate-300">
                {brl(c.buyoutCost)}
              </TableCell>
              <TableCell className="whitespace-nowrap px-3 py-2.5 text-right tabular-nums text-slate-400">
                {brl(c.shippingCost)}
              </TableCell>
              <TableCell className="whitespace-nowrap px-3 py-2.5 text-right tabular-nums text-slate-400">
                {c.copiesToClear}
              </TableCell>
              <TableCell className="whitespace-nowrap px-3 py-2.5 text-right tabular-nums text-slate-400">
                {c.storeCount}
              </TableCell>
              <TableCell
                className={`whitespace-nowrap px-3 py-2.5 text-right tabular-nums ${c.profitBRL >= 0 ? "text-emerald-200" : "text-rose-300"}`}
              >
                {brl(c.profitBRL)}
              </TableCell>
              <TableCell className="whitespace-nowrap px-3 py-2.5 text-right tabular-nums text-slate-400">
                {c.nmSupply}
              </TableCell>
              <TableCell className="whitespace-nowrap px-3 py-2.5 text-right tabular-nums text-slate-400">
                {c.sellers}
              </TableCell>
              <TableCell className="whitespace-nowrap px-3 py-2.5 text-right">
                <a
                  href={c.url}
                  target="_blank"
                  rel="noreferrer"
                  className="rounded-[8px] border-2 border-outline bg-emerald-500/15 px-2 py-1 text-xs font-bold text-emerald-300 hover:bg-emerald-500/25"
                >
                  Liga
                </a>
              </TableCell>
            </TableRow>
          ))}
        </TableBody>
      </Table>
    </div>
  );
}

function Panel({ children }: { children: React.ReactNode }) {
  return (
    <EmptyState>
      {children}
    </EmptyState>
  );
}
