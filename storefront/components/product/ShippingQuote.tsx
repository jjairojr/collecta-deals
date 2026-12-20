"use client";

// Lote 249 (PR 1): "Ver frete e prazo" logo depois do COMPRAR AGORA, no selado. Fechada ao
// entrar: nenhum campo à vista e nenhuma cotação. Aberta, cota só o produto escolhido pela
// mesma conta do checkout. Nunca trava a compra: quantidade e botões não esperam nada daqui.
// Desenho: review/lotes/lote-249.md, seção Designer.

import { useEffect, useId, useLayoutEffect, useRef, useState } from "react";
import { flushSync } from "react-dom";
import { ChevronDown, Truck } from "lucide-react";
import { useChristmasClosed } from "@/components/chrome/ChristmasClosedNote";
import WhatsAppLink from "@/components/chrome/WhatsAppLink";
import Field from "@/components/checkout/Field";
import { trackProductShippingQuote } from "@/lib/analytics";
import { CHECK_CEP, USE_STREET_CEP, isCityCEP } from "@/lib/checkout-address";
import {
  cents,
  digits,
  isOutOfStock,
  maskCEP,
  quoteShipping,
  rememberCEP,
  rememberedCEP,
  serviceLabel,
} from "@/lib/checkout";
import {
  CHRISTMAS_CLOSED_NOTE,
  CHRISTMAS_NOTE,
  businessDaysLabel,
  deliveryBy,
  deliveryLabel,
  mayMissChristmas,
} from "@/lib/christmas";
import { brl, pixelText } from "@/lib/format";
import { preorderLine } from "@/lib/preorder";
import {
  QUOTE_WAIT_MS,
  cartQuotesOther,
  productQuote,
  productQuoteEvent,
  productQuoteKey,
  productQuoteLines,
  quoteTitle,
  type ProductQuote,
} from "@/lib/product-shipping";
import type { CartLine } from "@/lib/types";
import { whatsappURL } from "@/lib/whatsapp";

type Result =
  | { key: string; kind: "ok"; quote: ProductQuote }
  | { key: string; kind: "error" }
  | { key: string; kind: "stock"; available: number };

const PHONE = "(max-width: 1023px)";

export default function ShippingQuote({
  line,
  qty,
  kit,
  cart,
  preorder,
}: {
  /** O que COMPRAR AGORA põe no carrinho: a unidade ou o kit escolhido. */
  line: Omit<CartLine, "qty">;
  qty: number;
  kit: boolean;
  cart: CartLine[];
  preorder: boolean;
}) {
  const panelID = useId();
  const [open, setOpen] = useState(false);
  const [cep, setCEP] = useState("");
  const [result, setResult] = useState<Result | null>(null);
  const [tries, setTries] = useState(0);
  const input = useRef<HTMLInputElement>(null);
  const box = useRef<HTMLDivElement>(null);
  const shownHeight = useRef<number | null>(null);
  const seq = useRef(0);
  const christmasClosed = useChristmasClosed();

  const cepDigits = digits(cep);
  const hasCEP = cepDigits.length === 8;
  const key = productQuoteKey(cepDigits, line, qty);
  // Só vale a resposta desta escolha: mudou a quantidade, o kit ou o CEP, o valor velho sai no
  // mesmo toque, antes de qualquer efeito, e entra CALCULANDO FRETE...
  const current = hasCEP && result?.key === key ? result : null;
  const loading = open && hasCEP && !current;

  useEffect(() => {
    if (!open || !hasCEP || result?.key === key) {
      return;
    }
    const mine = ++seq.current;
    const wait = window.setTimeout(() => {
      quoteShipping(cepDigits, productQuoteLines(line, qty), "pix")
        .then((services) => {
          if (mine !== seq.current) {
            return;
          }
          const quote = productQuote(services);
          setResult({ key, kind: "ok", quote });
          const ev = productQuoteEvent(quote.carriers.length > 0 ? "ok" : "empty", quote.carriers);
          trackProductShippingQuote(ev.status, ev);
        })
        .catch((err: unknown) => {
          if (mine !== seq.current) {
            return;
          }
          if (isOutOfStock(err)) {
            // Não é falha do frete nem CEP errado: o servidor tem menos do que a escolha.
            setResult({ key, kind: "stock", available: err.stock[line.sku] ?? 0 });
            return;
          }
          setResult({ key, kind: "error" });
          const ev = productQuoteEvent("error", []);
          trackProductShippingQuote(ev.status, ev);
        });
    }, QUOTE_WAIT_MS);
    return () => {
      window.clearTimeout(wait);
      // Resposta de uma escolha que já mudou é descartada.
      seq.current++;
    };
    // line muda de objeto a cada render; a chave já diz tudo o que a cotação usa.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open, hasCEP, key, tries]);

  // A caixa guarda a altura do último resultado enquanto a próxima conta não chega,
  // para a página não pular sob o dedo a cada toque no "+".
  useLayoutEffect(() => {
    if (!open || !hasCEP) {
      shownHeight.current = null;
    } else if (current && box.current) {
      shownHeight.current = box.current.offsetHeight;
    }
  });

  const toggle = () => {
    if (open) {
      setOpen(false);
      return;
    }
    const saved = cep ? "" : rememberedCEP();
    if (saved) {
      // Com CEP lembrado, sem foco: o teclado taparia o resultado.
      setCEP(maskCEP(saved));
      setOpen(true);
      return;
    }
    flushSync(() => setOpen(true));
    if (!digits(cep)) {
      input.current?.focus();
    }
  };

  const onCEP = (v: string) => {
    const masked = maskCEP(v);
    setCEP(masked);
    const d = digits(masked);
    if (d.length === 8) {
      rememberCEP(d);
      // No celular o teclado desce e o resultado aparece. Sem rolar a página.
      if (window.matchMedia?.(PHONE).matches) {
        input.current?.blur();
      }
    }
  };

  const quote = current?.kind === "ok" ? current.quote : null;
  const noCarrier = quote !== null && quote.carriers.length === 0;
  const others = cartQuotesOther(cart, line, qty);

  return (
    <>
      <button
        type="button"
        onClick={toggle}
        aria-expanded={open}
        aria-controls={panelID}
        className="mt-2.5 flex min-h-[44px] w-full items-center gap-2 text-left text-[15px] text-brand-soft"
      >
        <Truck size={18} aria-hidden className="shrink-0" />
        <span className="underline underline-offset-4">Ver frete e prazo</span>
        <ChevronDown size={18} aria-hidden className={`shrink-0 ${open ? "rotate-180" : ""}`} />
      </button>
      {open && (
        <div
          id={panelID}
          ref={box}
          className="sticker mt-1 rounded-[12px] bg-surface p-4 [--sh:3px]"
          style={loading && shownHeight.current ? { minHeight: shownHeight.current } : undefined}
        >
          <Field
            label="Seu CEP"
            name="cep-produto"
            value={cep}
            onChange={onCEP}
            invalid={noCarrier}
            inputMode="numeric"
            autoComplete="postal-code"
            placeholder="00000-000"
            className="sm:max-w-xs"
            inputRef={input}
          />
          <p role="status" className="sr-only">
            {loading
              ? "Calculando frete"
              : current?.kind === "error"
                ? "Não conseguimos cotar o frete agora."
                : current?.kind === "stock"
                  ? stockText(current.available)
                  : quote
                    ? statusText(quote, qty, kit)
                    : ""}
          </p>
          {!hasCEP && <p className="mt-3 text-[13px] text-[#c9c9d1]">Digite para ver o preço e o prazo do frete.</p>}
          {loading && (
            <p className="mt-[18px] font-pixel text-[9px] text-brand-soft animate-blink">CALCULANDO FRETE...</p>
          )}
          {current?.kind === "error" && (
            <div className="mt-[18px] text-sm">
              <p className="text-white">Não conseguimos cotar o frete agora.</p>
              <button
                type="button"
                onClick={() => {
                  setResult(null);
                  setTries((t) => t + 1);
                }}
                className="arcade-press sticker mt-3 min-h-[48px] rounded-[10px] bg-royal px-5 font-pixel text-[10px] text-white [--sh:4px]"
              >
                TENTAR DE NOVO
              </button>
            </div>
          )}
          {current?.kind === "stock" && (
            <p className="mt-[18px] text-sm text-white">{stockText(current.available)}</p>
          )}
          {noCarrier && (
            <div className="mt-[18px] text-sm text-white">
              <p>
                Não achamos frete para o CEP <strong className="whitespace-nowrap">{maskCEP(cepDigits)}</strong>.{" "}
                {isCityCEP(cepDigits) ? `Parece ser o CEP geral da cidade. ${USE_STREET_CEP}` : CHECK_CEP}
              </p>
              <p className="mt-2 text-muted">
                Se o CEP estiver certo, {quote.pickup ? "retire na loja em Goiânia ou fale com a gente." : "fale com a gente."}
              </p>
              {/* Sem o CEP na mensagem. */}
              <WhatsAppLink
                href={whatsappURL(`Oi! Quero o frete de ${line.name}, mas o site não achou para o meu CEP.`)}
                origin="produto_sem_frete"
                className="inline-flex min-h-[48px] items-center text-brand-soft underline underline-offset-4"
              >
                Falar no WhatsApp
              </WhatsAppLink>
            </div>
          )}
          {quote && (quote.carriers.length > 0 || quote.pickup) && (
            <div className={noCarrier ? "mt-3" : "mt-[18px]"}>
              {!noCarrier && <h3 className="font-pixel text-[9px] text-brand-soft">{quoteTitle(qty, kit)}</h3>}
              {preorder && line.shipsFrom && !noCarrier && (
                <p className="mt-2 text-[13px] font-bold text-brand-soft">
                  {preorderLine({ ...line, shipsFrom: line.shipsFrom })}
                </p>
              )}
              {/* Lista para ler, não para escolher: o checkout pergunta de novo. */}
              <ul className="mt-1 divide-y-2 divide-white/10">
                {quote.carriers.map((s) => {
                  const free = s.priceBRL === 0;
                  const by = deliveryBy(s.deliveryDays, [line]);
                  return (
                    <Option
                      key={s.serviceID}
                      title={serviceLabel(s.company, s.name)}
                      lines={[
                        ...(by
                          ? [`Previsão: ${deliveryLabel(by)}`]
                          : s.deliveryDays > 0
                            ? [`${businessDaysLabel(s.deliveryDays)} após a postagem`]
                            : []),
                        ...(free ? ["frete grátis nesta compra"] : []),
                      ]}
                      price={free ? "GRATIS" : brl(cents(s.priceBRL))}
                      was={free && s.quotedBRL ? brl(cents(s.quotedBRL)) : undefined}
                      note={mayMissChristmas(s.deliveryDays, [line]) ? CHRISTMAS_NOTE : undefined}
                    />
                  );
                })}
                {quote.pickup && (
                  <Option
                    title="Retirar em Goiânia-GO"
                    lines={["Você busca. Dia combinado pelo WhatsApp."]}
                    price="GRATIS"
                    note={christmasClosed ? CHRISTMAS_CLOSED_NOTE : undefined}
                  />
                )}
              </ul>
              {others && (
                <p className="mt-1 border-t-2 border-white/10 pt-3 text-[13px] text-white">
                  Este frete é só deste produto. O da compra toda aparece no checkout.
                </p>
              )}
            </div>
          )}
        </div>
      )}
    </>
  );
}

function Option({
  title,
  lines,
  price,
  was,
  note,
}: {
  title: string;
  lines: string[];
  price: string;
  was?: string;
  note?: string;
}) {
  return (
    <li className="flex items-center gap-3 py-3">
      <span className="min-w-0 flex-1">
        <span className="block font-pixel text-[9px] leading-relaxed text-white">{pixelText(title)}</span>
        {lines.map((l) => (
          <span key={l} className="block text-[13px] leading-snug text-[#c9c9d1]">
            {l}
          </span>
        ))}
        {note && <span className="mt-1 block text-[13px] font-bold leading-snug text-brand-soft">{note}</span>}
      </span>
      <span className="flex shrink-0 flex-col items-end">
        <span className="font-pixel text-[12px] text-white">{price}</span>
        {was && <span className="text-xs text-faint line-through">{was}</span>}
      </span>
    </li>
  );
}

function stockText(available: number): string {
  return available > 0 ? `Só temos ${available}.` : "Acabou o estoque deste produto.";
}

/** O que o leitor de tela ouve, uma vez por cotação. */
function statusText(quote: ProductQuote, qty: number, kit: boolean): string {
  const n = quote.carriers.length;
  if (n === 0) {
    return quote.pickup ? "Sem frete para este CEP. Retirada na loja grátis." : "Sem frete para este CEP.";
  }
  const cheapest = quote.carriers[0].priceBRL;
  const from = cheapest === 0 ? "frete grátis" : `a partir de ${brl(cents(cheapest))}`;
  return `${quoteTitle(qty, kit).toLowerCase()}: ${n} ${n === 1 ? "opção" : "opções"}, ${from}.`;
}
