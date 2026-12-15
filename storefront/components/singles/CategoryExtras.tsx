import Link from "next/link";
import { manyJapanese } from "@/lib/card-language";
import { CONDITION_CODES } from "@/lib/condition";
import { brl, pixelText } from "@/lib/format";
import { GAME_BLURB } from "@/lib/games";
import { setPath, type SetSummary } from "@/lib/sets";
import { SEM_JUROS } from "@/lib/payment";
import { collectionNamed } from "@/lib/titles";

export function CategoryIntro({ children }: { children: React.ReactNode }) {
  return <p className="mt-4 max-w-3xl text-[15px] leading-relaxed text-muted">{children}</p>;
}

// withCount={false} é a abertura da lista filtrada: ali o número da loja inteira ficaria
// embaixo de "10 RESULTADOS".
export function GameIntro({
  game,
  cards,
  withCount = true,
}: {
  game: string;
  cards: { variant?: string }[];
  withCount?: boolean;
}) {
  const count = cards.length;
  return (
    <CategoryIntro>
      {withCount && count > 0 ? `${count} cartas em estoque agora. ` : ""}
      {GAME_BLURB[game]} {manyJapanese(cards) ? "Muitas destas cartas são em japonês: elas trazem a palavra Japonês embaixo do nome. " : ""}Pague por Pix ou cartão em até 6x{SEM_JUROS}, receba em todo o Brasil ou retire na loja em Goiânia.
    </CategoryIntro>
  );
}

// O nome da coleção é o mesmo do título da página: "Reinado Delta (DLR)".
export function SetIntro({
  game,
  name,
  set,
  withCount = true,
}: {
  game: string;
  name: string;
  set: SetSummary;
  withCount?: boolean;
}) {
  const named = collectionNamed(game, set.code);
  return (
    <CategoryIntro>
      {withCount ? (
        <>
          {set.count} {set.count === 1 ? "carta avulsa" : "cartas avulsas"} da coleção {named} de {name} em
          estoque, a partir de {brl(set.minPrice)}.
        </>
      ) : (
        <>Cartas avulsas da coleção {named} de {name}.</>
      )}{" "}
      Cada carta é original, conferida uma a uma e enviada em sleeve e toploader para todo o Brasil.
    </CategoryIntro>
  );
}

/** Chips à vista no pé da página; já vêm do que tem mais cartas para o que tem menos. */
export const SHOWN_SETS = 12;

// O nome do chip é o da página que ele abre: "HEROIS EXCELSOS (ASC)" (lote 181).
function SetChips({ game, sets }: { game: string; sets: SetSummary[] }) {
  return (
    <div className="mt-5 flex flex-wrap gap-3">
      {sets.map((s) => (
        <Link
          key={s.code}
          href={setPath(game, s.code)}
          className="arcade-press sticker rounded-[10px] bg-royal px-4 py-2.5 font-pixel text-[9px] text-white [--sh:4px]"
        >
          {pixelText(collectionNamed(game, s.code))} · {s.count} · {brl(s.minPrice)}
        </Link>
      ))}
    </div>
  );
}

export function SetLinks({
  game,
  name,
  sets,
  current,
}: {
  game: string;
  name: string;
  sets: SetSummary[];
  current?: string;
}) {
  const others = sets.filter((s) => s.code !== current);
  if (others.length === 0) {
    return null;
  }
  return (
    <section className="sticker mt-10 rounded-[14px] bg-surface p-6 sm:p-8 [--sh:6px]">
      <h2 className="font-display text-3xl font-bold leading-none text-white">
        {current ? `Outras coleções de ${name}` : `Coleções de ${name}`}
      </h2>
      <p className="mt-3 text-sm text-muted">Cartas avulsas por coleção, com preço a partir de:</p>
      <SetChips game={game} sets={others.slice(0, SHOWN_SETS)} />
      {/* Lote 181: o resto fica num details. Os links seguem no HTML, e o Google lê. */}
      {others.length > SHOWN_SETS && (
        <details className="mt-4">
          <summary className="inline-flex min-h-[44px] cursor-pointer items-center font-pixel text-[9px] text-brand-soft underline-offset-4 hover:underline">
            VER AS OUTRAS {others.length - SHOWN_SETS} COLECOES ›
          </summary>
          <SetChips game={game} sets={others.slice(SHOWN_SETS)} />
        </details>
      )}
      <Link
        href={`/selado/${game}`}
        className="mt-6 inline-block font-pixel text-[9px] text-brand-soft underline-offset-4 hover:underline"
      >
        VER PRODUTO SELADO DE {pixelText(name.toUpperCase())} ›
      </Link>
    </section>
  );
}

export function GameFaq({ name }: { name: string }) {
  return (
    <section className="sticker mt-10 rounded-[14px] bg-surface p-6 sm:p-8 [--sh:6px]">
      <h2 className="font-display text-3xl font-bold leading-none text-white">Comprar cartas {name} avulsas</h2>
      <dl className="mt-5 grid gap-5 text-sm leading-relaxed text-[#c9c9d1] sm:grid-cols-2">
        <div>
          <dt className="font-bold text-white">As cartas {name} são originais?</dt>
          <dd className="mt-1">
            Sim. Só vendemos cartas oficiais, conferidas à mão quando entram no estoque e de novo antes do envio.
          </dd>
        </div>
        <div>
          <dt className="font-bold text-white">Como sei a condição da carta?</dt>
          <dd className="mt-1">
            Cada anúncio informa a condição ({CONDITION_CODES}). NM é Near Mint: sem marcas de uso visíveis.
          </dd>
        </div>
        <div>
          <dt className="font-bold text-white">Quanto custa o frete?</dt>
          <dd className="mt-1">
            O frete é calculado pelo CEP no checkout, com envio para todo o Brasil e código de rastreio. Em Goiânia dá para
            retirar na loja sem frete. As cartas avulsas comuns vão juntas, com um frete só.
          </dd>
        </div>
        <div>
          <dt className="font-bold text-white">Quais as formas de pagamento?</dt>
          <dd className="mt-1">
            Pix ou cartão em até 6x{SEM_JUROS} pelo Mercado Pago, direto no site. Devolução em até 7 dias conforme a{" "}
            <Link href="/politica-de-devolucao" className="text-brand-soft underline-offset-4 hover:underline">
              política de trocas
            </Link>
            .
          </dd>
        </div>
      </dl>
    </section>
  );
}
