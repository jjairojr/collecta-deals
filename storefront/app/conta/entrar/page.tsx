import AuthShell from "@/components/account/AuthShell";
import LoginForm from "@/components/account/LoginForm";
import { safeNext } from "@/components/account/safeNext";
import WhatsAppLink from "@/components/chrome/WhatsAppLink";
import { whatsappURL } from "@/lib/whatsapp";

export const metadata = {
  title: "Entrar",
  robots: { index: false },
};

export default async function EntrarPage({
  searchParams,
}: {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const sp = await searchParams;
  const next = safeNext(sp.next);
  // Quem abre Meus pedidos sem entrar cai aqui: o pedido feito sem conta não está lá (G472).
  const note = next === "/conta/pedidos" && (
    <p className="mt-2 text-sm text-muted">
      Comprou sem conta? Esse pedido não aparece aqui. Abra pelo link do pedido ou fale com a gente no{" "}
      <WhatsAppLink
        href={whatsappURL("Olá! Quero saber do meu pedido no site da Collecta.")}
        origin="entrar_pedidos"
        className="text-brand-soft underline underline-offset-4"
      >
        WhatsApp
      </WhatsAppLink>
      .
    </p>
  );
  return (
    <AuthShell eyebrow="PLAYER 1 · LOGIN" title="Entrar na sua conta" note={note}>
      <LoginForm next={next} />
    </AuthShell>
  );
}
