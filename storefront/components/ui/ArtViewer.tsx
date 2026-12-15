"use client";

import { useEffect } from "react";

/**
 * A foto inteira por cima da página e do aviso "No carrinho", que é z-50 (lote 233, G736).
 * Fecha no botão, no fundo ou com Esc.
 */
export default function ArtViewer({ src, alt = "", onClose }: { src: string; alt?: string; onClose: () => void }) {
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        onClose();
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [onClose]);
  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label="Foto em tamanho grande"
      className="fixed inset-0 z-[55] flex items-center justify-center bg-outline/90 p-6"
      onClick={onClose}
    >
      <button
        type="button"
        autoFocus
        onClick={onClose}
        aria-label="Fechar"
        className="sticker absolute right-5 top-5 rounded-[10px] bg-brand px-3 py-2 font-pixel text-[9px] text-white [--sh:3px]"
      >
        FECHAR
      </button>
      {/* eslint-disable-next-line @next/next/no-img-element */}
      <img
        src={src}
        alt={alt}
        onClick={(e) => e.stopPropagation()}
        className="sticker sticker-5 max-h-[90vh] max-w-[92vw] rounded-[14px] bg-royal object-contain [--sh:8px]"
      />
    </div>
  );
}
