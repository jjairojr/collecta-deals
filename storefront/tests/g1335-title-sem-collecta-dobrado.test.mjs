import "./hooks.mjs";
import test from "node:test";
import assert from "node:assert/strict";
import { readdirSync, readFileSync, statSync } from "node:fs";
import path from "node:path";
import { registerHooks } from "node:module";
import { fileURLToPath } from "node:url";
import ts from "typescript";

// G1335 (Explorer 26/12, "Rodada 26/12 nomes dobrados"): o title de /sobre e de
// /guia/pre-venda-como-funciona terminava em "… Collecta | Collecta". O layout põe " | Collecta"
// (template "%s | Collecta") em todo title que não é `absolute`. Agora, title que já termina em
// "Collecta" vai `absolute` (layoutTitle, lib/titles.ts) e o resto segue igual.
registerHooks({
  resolve(spec, ctx, next) {
    if (spec === "next/navigation") {
      return {
        url:
          "data:text/javascript,export const useRouter=()=>({push(){},refresh(){},replace(){}});" +
          "export const usePathname=()=>'/';export const useSearchParams=()=>new URLSearchParams();" +
          "export const notFound=()=>{throw new Error('notFound')};" +
          "export const permanentRedirect=(p)=>{throw new Error('permanente:'+p)};" +
          "export const redirect=(p)=>{throw new Error('temporario:'+p)};",
        shortCircuit: true,
      };
    }
    if (spec === "next/image") {
      return {
        url: "data:text/javascript,export default function Image(){return null}",
        shortCircuit: true,
      };
    }
    if (/^next\/[a-z-]+$/.test(spec) && spec !== "next/server") {
      return next(`${spec}.js`, ctx);
    }
    return next(spec, ctx);
  },
  load(url, ctx, next) {
    if (!url.endsWith(".tsx")) {
      return next(url, ctx);
    }
    const { outputText } = ts.transpileModule(
      readFileSync(fileURLToPath(url), "utf8"),
      {
        compilerOptions: {
          jsx: ts.JsxEmit.ReactJSX,
          module: ts.ModuleKind.ESNext,
          target: ts.ScriptTarget.ES2022,
        },
      },
    );
    return { format: "module", source: outputText, shortCircuit: true };
  },
});

process.env.STOREFRONT_API = "https://api-teste.exemplo.invalid";
process.env.STOREFRONT_TOKEN = "teste";
globalThis.fetch = async (url) => {
  const u = new URL(String(url));
  if (u.pathname === "/api/storefront") {
    return Response.json({ items: [], soldOut: [] });
  }
  return new Response("", { status: 404 });
};

const { layoutTitle } = await import("../lib/titles.ts");
const { GUIDES, guideMeta } = await import("../lib/guides.ts");
const { storeNow } = await import("../lib/preorder.ts");
const sobre = await import("../app/sobre/page.tsx");
const guia = await import("../app/guia/[slug]/page.tsx");

// O title como o Next monta: `absolute` fica como está; texto ganha o template do layout.
// O layout traz CSS e fontes; o template sai do próprio arquivo.
const TEMPLATE = readFileSync(
  new URL("../app/layout.tsx", import.meta.url),
  "utf8",
).match(/template:\s*"([^"]+)"/)[1];
const naAba = (title) =>
  typeof title === "string" ? TEMPLATE.replace("%s", title) : title.absolute;
const dobrado = (t) => /Collecta(\s+TCG)?\s*\|\s*Collecta/i.test(t);

test('G1335: o layout ainda põe " | Collecta" no fim', () => {
  assert.equal(TEMPLATE, "%s | Collecta");
});

test('G1335: layoutTitle só tira o " | Collecta" de title que já termina em Collecta', () => {
  assert.deepEqual(layoutTitle("Sobre a Collecta"), {
    absolute: "Sobre a Collecta",
  });
  assert.deepEqual(layoutTitle("Pré-venda de TCG: como funciona na Collecta"), {
    absolute: "Pré-venda de TCG: como funciona na Collecta",
  });
  assert.deepEqual(layoutTitle("Loja Collecta TCG"), {
    absolute: "Loja Collecta TCG",
  });
  // O resto segue com a marca do layout.
  assert.equal(
    layoutTitle("Frete e prazo de entrega"),
    "Frete e prazo de entrega",
  );
  assert.equal(
    layoutTitle("Collecta em Goiânia: loja física"),
    "Collecta em Goiânia: loja física",
  );
  assert.equal(layoutTitle("Cartas Collectables"), "Cartas Collectables");
});

test('G1335: /sobre tem o title "Sobre a Collecta", sem "| Collecta" dobrado', () => {
  assert.equal(naAba(sobre.metadata.title), "Sobre a Collecta");
});

test('G1335: /guia/pre-venda-como-funciona tem o title sem "| Collecta" dobrado', async () => {
  const meta = await guia.generateMetadata({
    params: Promise.resolve({ slug: "pre-venda-como-funciona" }),
  });
  assert.equal(
    naAba(meta.title),
    "Pré-venda de TCG: como funciona na Collecta",
  );
});

test('G1335: nenhum guia dobra a marca, nem com o title do Natal; os outros seguem com " | Collecta"', async () => {
  const natal = storeNow(new Date("2026-12-20T13:00:00Z"));
  const depois = storeNow(new Date("2026-12-26T13:00:00Z"));
  for (const g of GUIDES) {
    for (const quando of [natal, depois]) {
      const t = naAba(layoutTitle(guideMeta(g, quando).metaTitle));
      assert.ok(!dobrado(t), `${g.slug}: ${t}`);
      assert.ok(/Collecta(\s+TCG)?$/.test(t), `${g.slug} sem a marca: ${t}`);
    }
    const meta = await guia.generateMetadata({
      params: Promise.resolve({ slug: g.slug }),
    });
    assert.ok(!dobrado(naAba(meta.title)), `${g.slug}: ${naAba(meta.title)}`);
  }
  const outro = GUIDES.find((g) => !/Collecta$/.test(g.metaTitle));
  const meta = await guia.generateMetadata({
    params: Promise.resolve({ slug: outro.slug }),
  });
  assert.equal(typeof meta.title, "string");
  // G1354: o title do guia de presente segue a data (guideMeta); hoje, o de depois do Natal.
  assert.equal(naAba(meta.title), `${guideMeta(outro).metaTitle} | Collecta`);
});

test("G1335: nenhuma página do app escreve um title fixo terminado em Collecta sem layoutTitle", () => {
  const app = fileURLToPath(new URL("../app", import.meta.url));
  const arquivos = [];
  const andar = (dir) => {
    for (const nome of readdirSync(dir)) {
      const p = path.join(dir, nome);
      if (statSync(p).isDirectory()) {
        andar(p);
      } else if (/\.(ts|tsx)$/.test(nome)) {
        arquivos.push(p);
      }
    }
  };
  andar(app);
  const achados = [];
  for (const p of arquivos) {
    const fonte = readFileSync(p, "utf8");
    // `title: "…Collecta"` no metadata leva o " | Collecta" do layout. `absolute` e layoutTitle não.
    for (const m of fonte.matchAll(
      /(?<![\w.])title:\s*(["'`])([^"'`]*Collecta(?:\s+TCG)?)\1/g,
    )) {
      const antes = fonte.slice(Math.max(0, m.index - 40), m.index);
      if (!/absolute/.test(antes)) {
        achados.push(`${path.relative(app, p)}: ${m[2]}`);
      }
    }
  }
  assert.deepEqual(achados, []);
});
