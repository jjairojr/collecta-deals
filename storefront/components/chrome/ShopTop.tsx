"use client";

import { usePathname } from "next/navigation";
import CheckoutHeader from "@/components/chrome/CheckoutHeader";

/** Faixa, topo e menu da loja em toda página, menos no checkout, que fica só com a marca. */
export default function ShopTop({ children }: { children: React.ReactNode }) {
  return usePathname() === "/checkout" ? <CheckoutHeader /> : <>{children}</>;
}
