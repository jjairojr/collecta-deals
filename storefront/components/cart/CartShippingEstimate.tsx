"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import { trackShippingQuote } from "@/lib/analytics";
import { useCart } from "@/lib/cart";
import {
  carriersOf,
  digits,
  hasPac,
  isOutOfStock,
  isPickup,
  maskCEP,
  orderLines,
  quoteShipping,
  quoteSummary,
  rememberCEP,
  rememberedCEP,
  serviceLabel,
  type ShippingOption,
} from "@/lib/checkout";
import { CHRISTMAS_NOTE, mayMissChristmas } from "@/lib/christmas";
import { brl } from "@/lib/format";
import type { CartLine } from "@/lib/types";

// Frete estimado no carrinho, pelo CEP, antes do checkout: a mesma cotação do
// passo 2 (rota pública, sem login). O CEP segue para o checkout nesta aba.
// `onAnswer` diz ao carrinho se a cotação trouxe PAC e para quais itens; sem CEP, com
// erro ou com a lista vazia é null. Ao mudar só os itens, a resposta anterior fica até a
// nova chegar, e o carrinho vê pelos itens que ela é de antes.
export interface PacAnswer {
  pac: boolean;
  lines: CartLine[];
}

export default function CartShippingEstimate({
  lines,
  itemsCents,
  onAnswer,
}: {
  lines: CartLine[];
  itemsCents: number;
  onAnswer: (answer: PacAnswer | null) => void;
}) {
  const { cap } = useCart();
  const [cep, setCep] = useState("");
  const [options, setOptions] = useState<ShippingOption[] | null>(null);
  const [pickup, setPickup] = useState(false);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState(false);
  const [tries, setTries] = useState(0);
  const quoted = useRef("");
  const answeredCEP = useRef<string | null>(null);
  const payload = useMemo(() => orderLines(lines), [lines]);
  const cepDigits = digits(cep);

  useEffect(() => {
    const saved = rememberedCEP();
    if (saved) {
      setCep(maskCEP(saved));
    }
  }, []);

  useEffect(() => {
    if (answeredCEP.current !== cepDigits) {
      onAnswer(null);
    }
    if (cepDigits.length !== 8 || payload.length === 0) {
      setOptions(null);
      setError(false);
      return;
    }
    let cancelled = false;
    setLoading(true);
    setError(false);
    rememberCEP(cepDigits);
    // Frete grátis conta o preço do Pix seja qual for o pagamento: cotar no Pix.
    quoteShipping(cepDigits, payload, "pix")
      .then((services) => {
        if (cancelled) {
          return;
        }
        setPickup(services.some((s) => isPickup(s.serviceID)));
        const found = carriersOf(services);
        setOptions(found);
        answeredCEP.current = cepDigits;
        onAnswer(found.length > 0 ? { pac: hasPac(found), lines } : null);
        if (quoted.current !== cepDigits) {
          quoted.current = cepDigits;
          trackShippingQuote("cart", found.length > 0 ? "ok" : "empty", quoteSummary(found), itemsCents);
        }
      })
      .catch((err: unknown) => {
        if (cancelled) {
          return;
        }
        if (isOutOfStock(err)) {
          cap(err.stock);
          return;
        }
        setOptions([]);
        setError(true);
        onAnswer(null);
        if (quoted.current !== cepDigits) {
          quoted.current = cepDigits;
          trackShippingQuote("cart", "error", quoteSummary([]), itemsCents);
        }
      })
      .finally(() => {
        if (!cancelled) {
          setLoading(false);
        }
      });
    return () => {
      cancelled = true;
    };
    // itemsCents só entra na medição; a cotação muda com o CEP e os itens.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [cepDigits, payload, tries]);

  return (
    <div className="mt-4">
      <label className="flex flex-wrap items-center gap-2 text-sm text-[#c9c9d1]">
        <span>Calcular frete</span>
        <input
          type="text"
          inputMode="numeric"
          autoComplete="postal-code"
          placeholder="00000-000"
          aria-label="CEP para calcular o frete"
          value={cep}
          onChange={(e) => setCep(maskCEP(e.target.value))}
          className="w-[120px] rounded-[8px] border-[3px] border-outline bg-surface px-2 py-1.5 text-base text-white placeholder:text-faint sm:text-sm"
        />
      </label>
      {loading && <p className="mt-2 text-xs text-muted">Calculando...</p>}
      {!loading && error && (
        <p className="mt-2 text-xs text-muted">
          Não conseguimos cotar o frete agora.{" "}
          <button
            type="button"
            onClick={() => setTries((n) => n + 1)}
            className="min-h-[44px] px-1 font-semibold text-brand-soft underline underline-offset-4"
          >
            Tentar de novo
          </button>
        </p>
      )}
      {!loading && !error && options && options.length === 0 && (
        <p className="mt-2 text-xs text-white">
          Não achamos frete para o CEP <strong>{maskCEP(cepDigits)}</strong>. Confira se ele está certo. Se estiver, veja
          as outras opções no checkout.
        </p>
      )}
      {!loading && !error && options && (options.length > 0 || pickup) && (
        <ul className="mt-2 space-y-2 text-xs text-white">
          {options.map((o) => (
            <li key={o.serviceID} className="flex justify-between gap-3">
              <span>
                {serviceLabel(o.company, o.name)}
                {o.deliveryDays > 0 ? ` · até ${o.deliveryDays} ${o.deliveryDays === 1 ? "dia útil" : "dias úteis"}` : ""}
                {mayMissChristmas(o.deliveryDays, lines) && (
                  <strong className="block text-brand-soft">{CHRISTMAS_NOTE}</strong>
                )}
              </span>
              <span>{o.priceBRL === 0 ? "grátis" : brl(Math.round(o.priceBRL * 100))}</span>
            </li>
          ))}
          {/* Fica fora da medição da cotação, que só conta as transportadoras. */}
          {pickup && (
            <li className="flex justify-between gap-3">
              <span>Retirar na loja, em Goiânia</span>
              <span>grátis</span>
            </li>
          )}
        </ul>
      )}
      {!loading && options && options.length > 0 && (
        <p className="mt-1 text-[11px] text-muted">Prazo contado depois da postagem. Você escolhe o frete no checkout.</p>
      )}
    </div>
  );
}
