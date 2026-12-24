import { redirect } from "next/navigation";
import CofreAccount from "@/components/account/CofreAccount";
import { maskPhone } from "@/lib/checkout";
import { sessionUser } from "@/lib/session";

export const metadata = {
  title: "Meu cofre",
  robots: { index: false },
};

// Lote 258 B3: o cofre de quem está logado. A página só abre com sessão; os dados vêm do
// GET /api/cofre, que também lê a conta só da sessão.
export default async function CofrePage() {
  const session = await sessionUser();
  if (!session) {
    redirect("/conta/entrar?next=/conta/cofre");
  }
  const u = session.user;
  return (
    <CofreAccount
      buyer={{
        name: u.displayName,
        email: u.email ?? "",
        phone: u.whatsapp ? maskPhone(u.whatsapp) : "",
        cpf: "",
      }}
    />
  );
}
