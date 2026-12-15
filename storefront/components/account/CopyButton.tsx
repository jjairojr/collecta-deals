"use client";

import { useState } from "react";
import { trackShareReferral } from "@/lib/analytics";

export default function CopyButton({
  text,
  label = "COPIAR",
  share,
  onCopied,
  className = "rounded-[10px] bg-brand-soft px-4 py-2.5 [--sh:4px]",
}: {
  text: string;
  label?: string;
  share?: "copy_code" | "copy_link";
  onCopied?: () => void;
  /** Tamanho, fundo e sombra; a letra é sempre a mesma. */
  className?: string;
}) {
  const [done, setDone] = useState(false);

  const copy = async () => {
    try {
      await navigator.clipboard.writeText(text);
      if (share) {
        trackShareReferral(share);
      }
      onCopied?.();
      setDone(true);
      setTimeout(() => setDone(false), 1500);
    } catch {
      setDone(false);
    }
  };

  return (
    <button
      type="button"
      onClick={() => void copy()}
      className={`arcade-press sticker font-pixel text-[9px] text-outline ${className}`}
    >
      {done ? "COPIADO!" : label}
    </button>
  );
}
