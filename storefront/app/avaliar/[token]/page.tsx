import type { Metadata } from "next";
import AvaliarView from "@/components/avaliacoes/AvaliarView";

// Lote 257 (B1): fora do Google e do sitemap. O link vem só da página do pedido.
export const metadata: Metadata = {
  title: "Avaliar pedido",
  robots: { index: false, follow: false },
};

export default async function AvaliarPage({ params }: { params: Promise<{ token: string }> }) {
  const { token } = await params;
  return <AvaliarView token={token} />;
}
