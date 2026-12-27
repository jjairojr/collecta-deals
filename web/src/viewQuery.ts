// O endereço de uma tela do painel, a partir do atual. A tela inicial (deals) fica sem
// tab. extra entra junto, para a tela nova abrir já num filtro (G1358).
export function viewQuery(search: string, next: string, extra?: Record<string, string>): string {
  const params = new URLSearchParams(search);
  if (next === "deals") {
    params.delete("tab");
  } else {
    params.set("tab", next);
  }
  for (const [key, value] of Object.entries(extra ?? {})) {
    params.set(key, value);
  }
  return params.toString();
}
