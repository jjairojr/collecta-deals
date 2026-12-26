"use client";

import { useReportWebVitals } from "next/web-vitals";
import { trackWebVital, type WebVitalMetric } from "@/lib/analytics";

// G1267: LCP, INP e CLS por tipo de página, como evento GA4 (lib/analytics.ts trackWebVital).
// O tipo é o da página onde a visita entrou: o LCP é dela, e o INP e o CLS do Next contam
// a visita inteira até a aba fechar ou sumir, mesmo depois de trocar de página no site.
const landing = typeof window === "undefined" ? "/" : window.location.pathname;

// Fora do componente: o useReportWebVitals registra de novo quando a função muda.
function report(metric: WebVitalMetric): void {
  trackWebVital(metric, landing);
}

export default function WebVitals() {
  useReportWebVitals(report);
  return null;
}
