/**
 * G1440 (CEO, 28/12): sem conta, /api/cupom aceita um CPF, e a resposta diz se esse CPF já
 * usou o código. Para ninguém testar CPFs em série, cada IP tem um teto de tentativas sem
 * conta. A conta fica na memória de cada instância do site: freia o uso em série, não é uma
 * trava exata.
 */
export const COUPON_TRIES = 10;
export const COUPON_WINDOW_MS = 10 * 60 * 1000;
const MAX_IPS = 5000;

const tries = new Map<string, number[]>();

/** Conta a tentativa e diz se ela passa. Sem IP, passa (não junta todo mundo num balde só). */
export function allowCouponTry(ip: string, now: number = Date.now()): boolean {
  if (!ip) {
    return true;
  }
  const recent = (tries.get(ip) ?? []).filter((t) => now - t < COUPON_WINDOW_MS);
  if (recent.length >= COUPON_TRIES) {
    tries.set(ip, recent);
    return false;
  }
  recent.push(now);
  tries.set(ip, recent);
  if (tries.size > MAX_IPS) {
    for (const [key, times] of tries) {
      if (times.every((t) => now - t >= COUPON_WINDOW_MS)) {
        tries.delete(key);
      }
    }
    if (tries.size > MAX_IPS) {
      // Ainda cheio: sai o mais antigo, para a memória não crescer sem fim.
      const oldest = tries.keys().next().value;
      if (oldest !== undefined) {
        tries.delete(oldest);
      }
    }
  }
  return true;
}

/** Só para os testes: começa do zero. */
export function resetCouponTries(): void {
  tries.clear();
}

/** O IP de quem pede, como as outras rotas (checkout-draft, avaliar). */
export function requestIP(req: Request): string {
  const forwarded = req.headers.get("x-forwarded-for") ?? req.headers.get("x-real-ip") ?? "";
  return forwarded.split(",")[0].trim();
}
