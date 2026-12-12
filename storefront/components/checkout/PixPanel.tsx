"use client";

import { useEffect, useRef, useState } from "react";
import { brl } from "@/lib/format";
import { copyCode, pixValidUntil, timeLeft, type PixToPay } from "@/lib/pix-in-site";

const COPIED_MS = 4000;

export default function PixPanel({
  pix,
  totalCents,
  deadline,
  expiresAt,
  onTimeUp,
}: {
  pix: PixToPay;
  totalCents: number;
  deadline: number;
  /** Prazo do pedido, que é o do Pix: a hora de "Vale até". */
  expiresAt?: string;
  onTimeUp: () => void;
}) {
  const [left, setLeft] = useState(() => deadline - Date.now());
  const [copied, setCopied] = useState<boolean | null>(null);
  const field = useRef<HTMLTextAreaElement>(null);
  const over = left <= 0;
  const validUntil = pixValidUntil(expiresAt);

  useEffect(() => {
    document.body.classList.add("no-scanlines");
    return () => document.body.classList.remove("no-scanlines");
  }, []);

  useEffect(() => {
    const tick = () => setLeft(deadline - Date.now());
    tick();
    const t = setInterval(tick, 1000);
    return () => clearInterval(t);
  }, [deadline]);

  useEffect(() => {
    if (!over) {
      return;
    }
    const t = setTimeout(onTimeUp, 1500);
    return () => clearTimeout(t);
  }, [over, onTimeUp]);

  useEffect(() => {
    if (copied !== true) {
      return;
    }
    const t = setTimeout(() => setCopied(null), COPIED_MS);
    return () => clearTimeout(t);
  }, [copied]);

  if (over) {
    return <p className="text-sm text-[#c9c9d1]">O prazo deste Pix acabou. Conferindo o pedido…</p>;
  }

  return (
    <div className="grid gap-5 sm:grid-cols-[minmax(0,1fr)_auto] sm:items-start sm:gap-7">
      <div className="min-w-0">
        <div className="flex flex-wrap items-end justify-between gap-x-6 gap-y-2">
          <div>
            <div className="text-[13px] text-muted">Valor do Pix</div>
            <div className="font-display text-3xl font-bold leading-tight text-white">{brl(totalCents)}</div>
          </div>
          <div>
            <div className="text-[13px] text-muted">Vence em</div>
            <div className="font-pixel text-[14px] leading-9 text-brand">{timeLeft(left)}</div>
          </div>
        </div>
        {validUntil && <p className="mt-2 text-[13px] text-muted">{validUntil}</p>}

        <button
          type="button"
          onClick={() => void copyCode(pix.code, field.current).then(setCopied)}
          className="arcade-press sticker mt-4 flex min-h-[52px] w-full items-center justify-center rounded-[10px] bg-brand px-4 font-pixel text-[11px] text-white [--sh:4px]"
        >
          {copied ? "CODIGO COPIADO!" : "COPIAR CODIGO PIX"}
        </button>
        <p role="status" className="mt-3 text-sm text-[#c9c9d1]">
          {copied === true && "Código copiado. Agora abra o app do seu banco."}
          {copied === false && "Não deu para copiar sozinho. Segure o dedo no código abaixo e toque em Copiar."}
          {copied === null && "Ou selecione o código abaixo e copie."}
        </p>
        <textarea
          ref={field}
          readOnly
          rows={3}
          value={pix.code}
          onFocus={(e) => e.currentTarget.select()}
          aria-label="Código Pix copia e cola"
          className="mt-2 block w-full resize-none rounded-[10px] border-[3px] border-outline bg-royal px-3 py-2 font-body text-base leading-snug text-white select-all [overflow-wrap:anywhere]"
        />
      </div>

      <div className="order-last w-full max-w-[250px] justify-self-center sm:order-none sm:w-[250px]">
        <img
          src={`data:image/png;base64,${pix.qrBase64}`}
          alt="QR Code do Pix"
          width={250}
          height={250}
          className="aspect-square h-auto w-full rounded-[10px] bg-white p-2"
        />
      </div>

      <ol className="list-decimal space-y-1 pl-5 text-sm text-[#c9c9d1] sm:col-span-2">
        {/* G435: no computador quem paga quase sempre lê o QR com o celular. */}
        <li>
          <span className="sm:hidden">Abra o app do seu banco e entre na área Pix.</span>
          <span className="hidden sm:inline">Abra o app do seu banco no celular e entre na área Pix.</span>
        </li>
        <li>
          <span className="sm:hidden">Escolha “Pix copia e cola” e cole o código, ou leia o QR Code.</span>
          <span className="hidden sm:inline">
            Escolha ler QR Code e aponte a câmera para o quadrado ao lado. Se você usa o banco no computador, copie o código.
          </span>
        </li>
        {/* Com o nome do recebedor só depois de confirmado (G413): ninguém do time sabe ainda. */}
        <li>Confira se o valor é {brl(totalCents)} e pague. Esta página muda sozinha quando o pagamento cair.</li>
      </ol>
    </div>
  );
}
