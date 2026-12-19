"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { cofreView } from "@/lib/cofre";

// Lote 258 B3: o atalho para "Meu cofre" na conta. Só aparece com o cofre ligado no
// servidor, para a conta ficar igual à de hoje enquanto ele está desligado.
export default function CofreLink() {
  const [show, setShow] = useState(false);
  useEffect(() => {
    let cancelled = false;
    fetch("/api/cofre", { cache: "no-store" })
      .then((res) => (res.ok ? res.json() : null))
      .then((data: unknown) => {
        const v = cofreView(data);
        if (!cancelled && v && (v.enabled || v.orders.length > 0)) {
          setShow(true);
        }
      })
      .catch(() => {});
    return () => {
      cancelled = true;
    };
  }, []);
  if (!show) {
    return null;
  }
  return (
    <Link
      href="/conta/cofre"
      className="arcade-press sticker rounded-[10px] bg-royal px-4 py-2.5 font-pixel text-[9px] text-white [--sh:4px]"
    >
      MEU COFRE
    </Link>
  );
}
