"use client";

import { measureFallback } from "@/lib/measure";

// G1066: roda ao desenhar, antes dos efeitos, e por isso antes de o GA e o Pixel
// (afterInteractive) entrarem. No servidor e nas páginas em que o script do layout já
// decidiu, não faz nada.
export default function MeasureFallback() {
  measureFallback();
  return null;
}
