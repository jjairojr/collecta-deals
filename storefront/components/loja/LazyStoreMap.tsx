"use client";

import { useEffect, useRef, useState } from "react";

/**
 * G968: o mapa do Google (cerca de 440 KB de JS dentro do iframe) só carrega quando
 * aparece na tela ou quando a pessoa toca nele. Antes disso fica um quadro do mesmo
 * tamanho, com o alfinete e VER MAPA (Designer). O aria-label começa pelo texto da tela
 * ("Ver mapa da …"), para o comando de voz achar o botão; o iframe segue com o title.
 * Sem IntersectionObserver, carrega logo, como era.
 */
export default function LazyStoreMap({ src, title }: { src: string; title: string }) {
  const box = useRef<HTMLDivElement>(null);
  const [on, setOn] = useState(false);
  const openLabel = `Ver ${title.charAt(0).toLowerCase()}${title.slice(1)}`;

  useEffect(() => {
    if (on) return;
    const el = box.current;
    if (!el || typeof IntersectionObserver === "undefined") {
      setOn(true);
      return;
    }
    const io = new IntersectionObserver((entries) => {
      if (entries.some((e) => e.isIntersecting)) setOn(true);
    });
    io.observe(el);
    return () => io.disconnect();
  }, [on]);

  return (
    <div ref={box} className="block aspect-[4/3] w-full">
      {on ? (
        <iframe
          title={title}
          src={src}
          loading="lazy"
          referrerPolicy="no-referrer-when-downgrade"
          className="block aspect-[4/3] w-full border-0"
        />
      ) : (
        <button
          type="button"
          aria-label={openLabel}
          onClick={() => setOn(true)}
          className="flex h-full w-full cursor-pointer flex-col items-center justify-center gap-2"
        >
          <svg aria-hidden="true" viewBox="0 0 24 24" className="h-10 w-10 fill-brand">
            <path d="M12 2a7 7 0 0 0-7 7c0 5.2 7 13 7 13s7-7.8 7-13a7 7 0 0 0-7-7zm0 9.5A2.5 2.5 0 1 1 12 6.5a2.5 2.5 0 0 1 0 5z" />
          </svg>
          <span className="font-pixel text-xs text-muted">VER MAPA</span>
        </button>
      )}
    </div>
  );
}
