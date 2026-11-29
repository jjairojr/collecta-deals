"use client";

import { measuring } from "@/lib/measure";

export const META_PIXEL_ID = process.env.NEXT_PUBLIC_META_PIXEL_ID;

type PixelValue = string | number | string[] | { id: string; quantity: number }[];
export type PixelParams = Record<string, PixelValue | undefined>;

type FbqArgs = ["track" | "init", string, PixelParams?, { eventID: string }?];
type Fbq = (...args: FbqArgs) => void;

declare global {
  interface Window {
    fbq?: Fbq;
    /** Eventos da entrada na página, à espera do Pixel. */
    __collectaPixelFila?: FbqArgs[];
  }
}

const MAX_WAITING = 50;

/**
 * eventID is the same event_id the server sends through the Conversions API
 * (internal/api/metaevents.go), so Meta counts the purchase once.
 *
 * On a direct landing the page's effects run before the Pixel script: the event
 * waits in __collectaPixelFila and the script sends it right after the PageView.
 */
export function pixelTrack(event: string, params?: PixelParams, eventID?: string): void {
  if (!META_PIXEL_ID || !measuring()) {
    return;
  }
  const args: FbqArgs = eventID ? ["track", event, params, { eventID }] : ["track", event, params];
  if (!window.fbq) {
    const held = (window.__collectaPixelFila ??= []);
    if (held.length < MAX_WAITING) {
      held.push(args);
    }
    return;
  }
  window.fbq(...args);
}

/** O código do Pixel: carrega, manda o PageView e depois o que esperava. */
export function pixelBootScript(pixelId: string): string {
  return `if(window.__collectaMedir!==false){!function(f,b,e,v,n,t,s){if(f.fbq)return;n=f.fbq=function(){n.callMethod?n.callMethod.apply(n,arguments):n.queue.push(arguments)};if(!f._fbq)f._fbq=n;n.push=n;n.loaded=!0;n.version='2.0';n.queue=[];t=b.createElement(e);t.async=!0;t.src=v;s=b.getElementsByTagName(e)[0];s.parentNode.insertBefore(t,s)}(window,document,'script','https://connect.facebook.net/en_US/fbevents.js');fbq('init','${pixelId}');fbq('track','PageView');(window.__collectaPixelFila||[]).forEach(function(a){window.fbq.apply(null,a)});window.__collectaPixelFila=[];}`;
}
