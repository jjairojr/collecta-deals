"use client";

import { useEffect, useRef } from "react";
import Link from "next/link";
import { BadgeCheck, CreditCard, Play, RotateCcw, Store, Truck } from "lucide-react";
import { trackTrustClick, trackTrustView, trackWhatsAppContact } from "@/lib/analytics";
import { STORE, storeWhatsAppDigits } from "@/lib/store";
import { TRUST_FACTS, TRUST_STORE_PHOTO, TRUST_VIDEOS } from "@/lib/trust";

/**
 * "Tá com dúvida se somos confiáveis?": vídeos reais da loja no Instagram e
 * provas conferidas (loja física, CNPJ, pagamento, envio, devolução).
 * Miniaturas leves e com carregamento preguiçoso; o toque abre o Reel no
 * Instagram, sem player embutido. Fica abaixo do botão de pagar no celular,
 * para não empurrar o botão.
 */
export default function TrustBlock({ origin, className = "" }: { origin: "carrinho" | "checkout"; className?: string }) {
  const ref = useRef<HTMLElement>(null);
  const seen = useRef(false);

  useEffect(() => {
    const el = ref.current;
    if (!el || seen.current) {
      return;
    }
    const fire = () => {
      if (!seen.current) {
        seen.current = true;
        trackTrustView(origin);
      }
    };
    if (typeof IntersectionObserver === "undefined") {
      fire();
      return;
    }
    const io = new IntersectionObserver(
      (entries) => {
        if (entries.some((e) => e.isIntersecting)) {
          fire();
          io.disconnect();
        }
      },
      { threshold: 0.4 },
    );
    io.observe(el);
    return () => io.disconnect();
  }, [origin]);

  const click = (target: string) => () => trackTrustClick(origin, target);

  return (
    <section
      ref={ref}
      id="confianca"
      aria-labelledby={`confianca-${origin}`}
      className={`sticker min-w-0 rounded-[14px] bg-surface p-4 sm:p-5 ${className}`}
      style={{ ["--sh" as string]: "5px" }}
    >
      <h2 id={`confianca-${origin}`} className="font-display text-[22px] font-bold leading-tight text-white">
        Tá com dúvida se somos confiáveis?
      </h2>
      <p className="mt-1 text-[14px] leading-snug text-[#c9c9d1]">
        Normal comprar com medo pela internet. Veja a loja e quem está do outro lado.
      </p>

      <ul className="relative -mx-4 mt-4 flex snap-x gap-3 overflow-x-auto px-4 pb-2 [scrollbar-width:thin] sm:-mx-5 sm:px-5" aria-label="Vídeos e fotos da loja">
        <li className="shrink-0 snap-start">
          <Link
            href="/loja"
            onClick={click("loja")}
            className="group block w-[96px] sm:w-[108px]"
          >
            <span className="relative block aspect-[9/16] overflow-hidden rounded-[10px] border-[3px] border-outline">
              {/* eslint-disable-next-line @next/next/no-img-element */}
              <img
                src={TRUST_STORE_PHOTO.src}
                alt={TRUST_STORE_PHOTO.alt}
                loading="lazy"
                decoding="async"
                width={216}
                height={384}
                className="h-full w-full object-cover"
              />
            </span>
            <span className="mt-1.5 block text-[11px] leading-tight text-white group-hover:text-brand-soft">
              Nossa loja em {STORE.city}
            </span>
          </Link>
        </li>
        {TRUST_VIDEOS.map((v) => (
          <li key={v.id} className="shrink-0 snap-start">
            <a
              href={v.href}
              target="_blank"
              rel="noopener noreferrer"
              onClick={click(`reel_${v.id}`)}
              className="group block w-[96px] sm:w-[108px]"
            >
              <span className="relative block aspect-[9/16] overflow-hidden rounded-[10px] border-[3px] border-outline">
                {/* eslint-disable-next-line @next/next/no-img-element */}
                <img
                  src={v.thumb}
                  alt=""
                  loading="lazy"
                  decoding="async"
                  width={216}
                  height={384}
                  className="h-full w-full object-cover"
                />
                <span className="absolute inset-0 flex items-center justify-center">
                  <span className="flex h-9 w-9 items-center justify-center rounded-full bg-black/55">
                    <Play size={18} className="ml-0.5 fill-white text-white" aria-hidden />
                  </span>
                </span>
              </span>
              <span className="mt-1.5 block text-[11px] leading-tight text-white group-hover:text-brand-soft">
                {v.label}
                <span className="sr-only"> (vídeo no Instagram)</span>
              </span>
            </a>
          </li>
        ))}
      </ul>

      <ul className="mt-4 space-y-2.5 text-[14px] leading-snug text-[#c9c9d1]">
        <Fact icon={<Store size={18} aria-hidden />}>
          {TRUST_FACTS.store}{" "}
          <Link href="/loja" onClick={click("loja")} className="text-brand-soft underline underline-offset-2">
            Ver fotos e mapa
          </Link>
        </Fact>
        <Fact icon={<BadgeCheck size={18} aria-hidden />}>{TRUST_FACTS.company}</Fact>
        <Fact icon={<CreditCard size={18} aria-hidden />}>{TRUST_FACTS.payment}</Fact>
        <Fact icon={<Truck size={18} aria-hidden />}>{TRUST_FACTS.shipping}</Fact>
        <Fact icon={<RotateCcw size={18} aria-hidden />}>
          {TRUST_FACTS.returns}{" "}
          <Link
            href="/politica-de-devolucao"
            onClick={click("devolucao")}
            className="text-brand-soft underline underline-offset-2"
          >
            Política de devolução
          </Link>
        </Fact>
      </ul>

      <div className="mt-4 flex flex-wrap gap-x-5 gap-y-2 text-[13px]">
        <a
          href={STORE.instagram}
          target="_blank"
          rel="noopener noreferrer"
          onClick={click("instagram")}
          className="inline-flex min-h-11 items-center font-semibold text-white underline-offset-4 hover:underline"
        >
          Instagram {STORE.instagramHandle}
        </a>
        <a
          href={`https://wa.me/${storeWhatsAppDigits()}`}
          target="_blank"
          rel="noopener noreferrer"
          onClick={() => {
            trackTrustClick(origin, "whatsapp");
            trackWhatsAppContact(`confianca_${origin}`);
          }}
          className="inline-flex min-h-11 items-center font-semibold text-white underline-offset-4 hover:underline"
        >
          Tirar dúvida no WhatsApp
        </a>
      </div>
    </section>
  );
}

function Fact({ icon, children }: { icon: React.ReactNode; children: React.ReactNode }) {
  return (
    <li className="flex gap-2.5">
      <span className="mt-0.5 shrink-0 text-brand">{icon}</span>
      <span className="min-w-0">{children}</span>
    </li>
  );
}
