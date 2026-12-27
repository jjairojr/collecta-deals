import "./hooks.mjs";
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { execFileSync } from "node:child_process";
import { registerHooks } from "node:module";
import { fileURLToPath } from "node:url";
import ts from "typescript";

// G1330 item 1 (CEO deu OK, plan.md 17:47): a Lurantis ex 004/084 esgotada antiga de
// lib/legacy-sold.json tinha "Ingês" no nome, no título e no endereço. Agora é "Inglês", e o
// endereço velho leva ao novo com 308 (lib/legacy-slugs.json, como na G946 e na G1186).
// Só essa carta muda: as outras 463 de legacy-sold.json e o campo de idioma ficam iguais.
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

const ANTIGO = "pokemon-lurantis-ex-004-084-inges-nm";
const NOVO = "pokemon-lurantis-ex-004-084-ingles-nm";
const OUTRA_LURANTIS = "pokemon-lurantis-ex-004-084-nm";

const lerJson = (rel) =>
  JSON.parse(readFileSync(new URL(rel, import.meta.url), "utf8"));

let dados = { items: [], soldOut: [] };
process.env.STOREFRONT_API = "https://api-teste.exemplo.invalid";
process.env.STOREFRONT_TOKEN = "teste";
globalThis.fetch = async (url) => {
  const u = new URL(String(url));
  if (u.pathname === "/api/storefront") {
    return Response.json(dados);
  }
  return new Response("", { status: 404 });
};

const { loadSingleDetail } = await import("../lib/catalog.ts");
const { cardTitle } = await import("../lib/titles.ts");
const carta = await import("../app/carta/[slug]/page.tsx");

async function destino(render) {
  try {
    await render();
  } catch (err) {
    return err.message;
  }
  return "sem redirecionamento";
}

test('G1330: em legacy-sold.json a Lurantis 004/084 tem "Inglês" no nome e no endereço', () => {
  const legado = lerJson("../lib/legacy-sold.json");
  const lurantis = legado.filter((it) => it.slug === NOVO);
  assert.equal(lurantis.length, 1);
  assert.equal(lurantis[0].name, "Lurantis ex (Inglês)");
  assert.equal(lurantis[0].number, "004/084");
  assert.equal(legado.filter((it) => it.slug === ANTIGO).length, 0);
  assert.ok(
    !JSON.stringify(legado).includes("Ingês"),
    'ainda há "Ingês" em legacy-sold.json',
  );
  assert.ok(
    !JSON.stringify(legado).includes("-inges-"),
    'ainda há "inges" num endereço',
  );
  // A outra Lurantis 004/084 é outra carta e segue igual.
  assert.equal(legado.filter((it) => it.slug === OUTRA_LURANTIS).length, 1);
});

// A base é a main de quando o CEO deu o OK. Num clone raso, sem esse commit, o teste é pulado.
const BASE = "606ed6e998b646640a21a40b29e5f9a29f1e87e9";
function legadoDaBase() {
  try {
    return JSON.parse(
      execFileSync("git", ["show", `${BASE}:storefront/lib/legacy-sold.json`], {
        cwd: fileURLToPath(new URL("..", import.meta.url)),
        encoding: "utf8",
        maxBuffer: 64 * 1024 * 1024,
        stdio: ["ignore", "pipe", "ignore"],
      }),
    );
  } catch {
    return null;
  }
}
const antes = legadoDaBase();

test(
  "G1330: só a Lurantis mudou; as outras 463 cartas de legacy-sold.json ficam iguais",
  { skip: !antes && "sem o commit base no clone" },
  () => {
    const agora = lerJson("../lib/legacy-sold.json");
    assert.equal(agora.length, antes.length);
    assert.equal(agora.length, 464);
    const diferentes = agora
      .map((it, i) => [it, antes[i]])
      .filter(([a, b]) => JSON.stringify(a) !== JSON.stringify(b));
    assert.equal(diferentes.length, 1);
    const [novo, velho] = diferentes[0];
    assert.equal(velho.slug, ANTIGO);
    assert.equal(velho.name, "Lurantis ex (Ingês)");
    // Fora o nome e o endereço, nada muda: preço, estoque, foto, datas, idioma.
    assert.deepEqual({ ...novo, slug: velho.slug, name: velho.name }, velho);
  },
);

test("G1330: o endereço velho da Lurantis dá redirecionamento permanente (308) para o novo", async () => {
  assert.equal(lerJson("../lib/legacy-slugs.json")[ANTIGO], NOVO);
  assert.deepEqual(await loadSingleDetail(ANTIGO), {
    redirect: `/carta/${NOVO}`,
  });
  const params = (slug) => ({ params: Promise.resolve({ slug }) });
  assert.equal(
    await destino(() => carta.default(params(ANTIGO))),
    `permanente:/carta/${NOVO}`,
  );
});

test("G1330: se a loja ainda mandar a esgotada com o endereço velho, o 308 continua", async () => {
  const legado = lerJson("../lib/legacy-sold.json");
  const velha = {
    ...legado.find((it) => it.slug === NOVO),
    slug: ANTIGO,
    name: "Lurantis ex (Ingês)",
  };
  dados = { items: [], soldOut: [velha] };
  try {
    assert.deepEqual(await loadSingleDetail(ANTIGO), {
      redirect: `/carta/${NOVO}`,
    });
  } finally {
    dados = { items: [], soldOut: [] };
  }
});

test('G1330: o endereço novo abre a carta com "Inglês" no nome e no título', async () => {
  const res = await loadSingleDetail(NOVO);
  assert.ok(res && !("redirect" in res), "o endereço novo não abriu a carta");
  assert.equal(res.item.slug, NOVO);
  assert.equal(res.item.name, "Lurantis ex (Inglês)");
  const titulo = cardTitle(res.item);
  assert.ok(!titulo.includes("Ingês"), `título com "Ingês": ${titulo}`);
  const meta = await carta.generateMetadata({
    params: Promise.resolve({ slug: NOVO }),
  });
  assert.equal(meta.title.absolute, titulo);
  assert.ok(!meta.title.absolute.includes("Ingês"));
  assert.equal(meta.alternates.canonical, `/carta/${NOVO}`);
});
