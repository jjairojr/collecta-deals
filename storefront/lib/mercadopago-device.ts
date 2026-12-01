const SECURITY_SCRIPT = "https://www.mercadopago.com/v2/security.js";

declare global {
  interface Window {
    MP_DEVICE_SESSION_ID?: string;
  }
}

export function loadDeviceScript(): void {
  if (document.querySelector(`script[src="${SECURITY_SCRIPT}"]`)) {
    return;
  }
  const script = document.createElement("script");
  script.src = SECURITY_SCRIPT;
  script.async = true;
  script.setAttribute("view", "checkout");
  document.head.appendChild(script);
}

export function deviceID(): string {
  return window.MP_DEVICE_SESSION_ID ?? "";
}
