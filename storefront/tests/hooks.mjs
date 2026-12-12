// Resolve "@/..." como o Next e troca o pacote do Google por um registro local,
// para testar a medição sem navegador e sem rede.
import { registerHooks } from "node:module";
import { pathToFileURL, fileURLToPath } from "node:url";
import { existsSync } from "node:fs";
import path from "node:path";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const GA_STUB =
  'data:text/javascript,export function sendGAEvent(){globalThis.window.dataLayer.push(Array.from(arguments))}';

registerHooks({
  resolve(spec, ctx, next) {
    if (spec === "@next/third-parties/google") {
      return { url: GA_STUB, shortCircuit: true };
    }
    if (spec === "next/server") {
      // O pacote do Next não tem mapa de exports; o middleware importa como o Next pede.
      return next("next/server.js", ctx);
    }
    if (spec === "server-only") {
      return { url: "data:text/javascript,export {}", shortCircuit: true };
    }
    if (spec.startsWith("@/") && spec.endsWith(".json")) {
      const url = pathToFileURL(path.join(root, spec.slice(2))).href;
      return { url, format: "json", importAttributes: { type: "json" }, shortCircuit: true };
    }
    if (spec.startsWith("@/")) {
      for (const ext of [".ts", ".tsx"]) {
        const file = path.join(root, spec.slice(2) + ext);
        if (existsSync(file)) {
          return { url: pathToFileURL(file).href, shortCircuit: true };
        }
      }
    }
    return next(spec, ctx);
  },
});
