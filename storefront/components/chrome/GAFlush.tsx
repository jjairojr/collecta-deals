"use client";

import { useEffect } from "react";
import { gaFlush } from "@/lib/ga";

const RETRY_MS = 250;
const TRIES = 40;

// Fica logo depois do <GoogleAnalytics/>: quando este efeito roda, o "config" do
// GA já foi posto, e os eventos da entrada na página podem sair.
export default function GAFlush() {
  useEffect(() => {
    if (gaFlush()) {
      return;
    }
    let left = TRIES;
    const id = window.setInterval(() => {
      left -= 1;
      if (gaFlush() || left <= 0) {
        window.clearInterval(id);
      }
    }, RETRY_MS);
    return () => window.clearInterval(id);
  }, []);
  return null;
}
