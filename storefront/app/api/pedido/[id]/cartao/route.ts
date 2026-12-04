import { checkoutFetch } from "@/lib/backend";

// Envio do formulário de cartão do Mercado Pago no próprio site: só o token do
// cartão e o que o servidor usa passam adiante, mais o IP de quem pagou (o
// antifraude do Mercado Pago lê).
export async function POST(
  req: Request,
  { params }: { params: Promise<{ id: string }> },
): Promise<Response> {
  const { id } = await params;
  if (!/^[a-f0-9]{16}$/.test(id)) {
    return Response.json({ error: "not found" }, { status: 404 });
  }
  let body: Record<string, unknown>;
  try {
    body = (await req.json()) as Record<string, unknown>;
  } catch {
    return Response.json({ error: "pedido inválido" }, { status: 400 });
  }
  const ident = (body.identification ?? {}) as Record<string, unknown>;
  const forwarded = req.headers.get("x-forwarded-for") ?? req.headers.get("x-real-ip") ?? "";
  return checkoutFetch(`/api/orders/${id}/card`, {
    method: "POST",
    body: JSON.stringify({
      token: String(body.token ?? ""),
      paymentMethodId: String(body.paymentMethodId ?? ""),
      issuerId: String(body.issuerId ?? ""),
      installments: Number(body.installments) || 1,
      identification: { type: String(ident.type ?? ""), number: String(ident.number ?? "") },
      deviceId: String(body.deviceId ?? ""),
      ipAddress: forwarded.split(",")[0].trim(),
    }),
  });
}
