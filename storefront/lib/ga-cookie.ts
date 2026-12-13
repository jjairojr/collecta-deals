// Os cookies do GA4 de quem faz o pedido, para a compra chegar ao GA pelo servidor
// (Measurement Protocol) na mesma pessoa e na mesma visita do navegador. Sem eles,
// a compra que o servidor manda cai como visita nova, sem a origem do anúncio.
//
//   _ga            GA1.1.<aleatório>.<primeira visita>   → client_id "<aleatório>.<primeira visita>"
//   _ga_<stream>   GS1.1.<sessão>.<n>.…                  → session_id "<sessão>" (formato antigo)
//                  GS2.1.s<sessão>$o<n>$g…               → session_id "<sessão>" (formato novo)

/** O valor de um cookie no cabeçalho Cookie, ou "". */
export function cookieValue(header: string, name: string): string {
  for (const part of header.split(";")) {
    const [k, ...v] = part.trim().split("=");
    if (k === name) {
      try {
        return decodeURIComponent(v.join("="));
      } catch {
        return "";
      }
    }
  }
  return "";
}

/** client_id do GA a partir do cookie _ga, ou "". */
export function gaClientId(cookie: string): string {
  const parts = cookie.trim().split(".");
  if (parts.length < 4 || !/^GA\d+$/.test(parts[0])) {
    return "";
  }
  const id = parts.slice(-2).join(".");
  return /^\d{1,20}\.\d{1,20}$/.test(id) ? id : "";
}

/** session_id do GA a partir do cookie _ga_<stream>, ou "". */
export function gaSessionId(cookie: string): string {
  const parts = cookie.trim().split(".");
  if (parts.length < 3) {
    return "";
  }
  let id = parts[2];
  if (parts[0] === "GS2") {
    const first = id.split("$")[0];
    id = first.startsWith("s") ? first.slice(1) : "";
  } else if (parts[0] !== "GS1") {
    return "";
  }
  return /^\d{1,20}$/.test(id) ? id : "";
}

/** Nome do cookie da sessão para o id de medição (G-ABC123 → _ga_ABC123), ou "". */
export function gaSessionCookieName(measurementId: string | undefined): string {
  const id = (measurementId ?? "").trim();
  return id.startsWith("G-") && id.length > 2 ? `_ga_${id.slice(2)}` : "";
}

/** client_id e session_id do GA no cabeçalho Cookie do pedido. */
export function gaIds(header: string, measurementId: string | undefined): { gaClientId: string; gaSessionId: string } {
  const session = gaSessionCookieName(measurementId);
  return {
    gaClientId: gaClientId(cookieValue(header, "_ga")),
    gaSessionId: session ? gaSessionId(cookieValue(header, session)) : "",
  };
}
