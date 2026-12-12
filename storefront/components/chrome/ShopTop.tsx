"use client";

import { usePathname } from "next/navigation";
import CheckoutHeader from "@/components/chrome/CheckoutHeader";

/**
 * Faixa, topo e menu da loja em toda página, menos no checkout e no pedido, que ficam só com a marca.
 * G434: na tela do Pix, o carrinho com "1" fazia parecer que a compra não fechou.
 */
export default function ShopTop({ children }: { children: React.ReactNode }) {
  const path = usePathname();
  return path === "/checkout" || path.startsWith("/pedido/") ? <CheckoutHeader /> : <>{children}</>;
}
