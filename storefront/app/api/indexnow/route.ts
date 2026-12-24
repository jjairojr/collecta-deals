import { loadCatalog } from "@/lib/catalog";
import { BATCH, indexNowPaths } from "@/lib/indexnow";
import { absoluteURL, siteURL } from "@/lib/site";

export const dynamic = "force-dynamic";

// Publicada em /public/<chave>.txt, que é como o IndexNow confere o dono do site.
const INDEXNOW_KEY = "8dcbe9217ff8190a0eeac3fa63ed1bac";

// G1030: uma linha por execução, só com contagens e status. Nunca URL, nome, chave nem
// segredo. Status fora de 200 e 202 sai como aviso.
function logRun(fields: Record<string, unknown>, ok: boolean): void {
  const line = JSON.stringify(fields);
  if (ok) {
    console.info("indexnow", line);
  } else {
    console.warn("indexnow", line);
  }
}

// Avisa a api.indexnow.org (repassa a Bing, Yandex, Seznam, Naver e outros) das entradas,
// hubs e listas, todo dia, e das páginas de produto e guias que entraram ou mudaram
// (lib/indexnow.ts). O resto fica de fora para não mandar o catálogo inteiro todo dia.
export async function GET(req: Request): Promise<Response> {
  const secret = process.env.CRON_SECRET;
  if (!secret) {
    logRun({ motivo: "sem-segredo" }, false);
    return new Response("CRON_SECRET not configured", { status: 503 });
  }
  if (req.headers.get("authorization") !== `Bearer ${secret}`) {
    return new Response("unauthorized", { status: 401 });
  }
  const catalog = await loadCatalog();
  if (!catalog.live) {
    logRun({ motivo: "sem-catalogo" }, false);
    return new Response("catalog unavailable", { status: 503 });
  }
  const { paths, counts } = indexNowPaths(catalog, Date.now());
  const statuses: number[] = [];
  for (let i = 0; i < paths.length; i += BATCH) {
    let res: Response;
    try {
      res = await fetch("https://api.indexnow.org/indexnow", {
        method: "POST",
        headers: { "Content-Type": "application/json; charset=utf-8" },
        body: JSON.stringify({
          host: new URL(siteURL).host,
          key: INDEXNOW_KEY,
          keyLocation: absoluteURL(`/${INDEXNOW_KEY}.txt`),
          urlList: paths.slice(i, i + BATCH).map((p) => absoluteURL(p)),
        }),
      });
    } catch {
      logRun({ enviadas: paths.length, ...counts, status: statuses, erro: "rede" }, false);
      return Response.json({ submitted: paths.length, status: 0, statuses }, { status: 502 });
    }
    statuses.push(res.status);
  }
  logRun(
    { enviadas: paths.length, ...counts, status: statuses },
    statuses.every((s) => s === 200 || s === 202),
  );
  return Response.json({ submitted: paths.length, status: statuses[0] ?? 0, statuses });
}
