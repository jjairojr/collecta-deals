import assert from "node:assert/strict";
import { readdirSync, readFileSync } from "node:fs";
import { test } from "node:test";
import { ApiError, errorMessage, isSwitchedOff, isUnauthorized, networkError, reasonOf, unreadableError } from "../src/errors.ts";

const english = /\b(failed|request|not found|unavailable|required|already|cannot|must|unknown|still|unauthorized|fetch)\b/i;

test("mensagem conhecida do servidor sai em português, com o que fazer", () => {
  assert.equal(
    errorMessage(409, "purchase still has items\n", true),
    "Essa compra ainda tem itens. Desvincule ou exclua os itens antes.",
  );
  assert.equal(errorMessage(409, "trade already sold\n", true), "Esse item já foi vendido. Atualize a página.");
  assert.match(errorMessage(404, "not found\n", true), /não existe mais/);
});

test("nenhum texto fixo do servidor chega em inglês à tela", () => {
  const dir = new URL("../../internal/api/", import.meta.url);
  const texts = new Set(["photo larger than 10 MB", "photo must be jpeg, png or webp", "number or name required"]);
  for (const name of readdirSync(dir).filter((n) => n.endsWith(".go") && !n.endsWith("_test.go"))) {
    for (const [, text] of readFileSync(new URL(name, dir), "utf8").matchAll(/http\.Error\(w, "([^"]+)", http\.Status/g)) {
      texts.add(text);
    }
  }
  assert.ok(texts.size > 30);
  for (const text of texts) {
    for (const status of [400, 404, 409, 503]) {
      assert.doesNotMatch(errorMessage(status, `${text}\n`, true), english, text);
    }
  }
});

test("mensagem que já vem em português passa inteira", () => {
  for (const text of [
    "acessório vale para todos os jogos e não troca de jogo",
    "jogo desconhecido",
    "mensagem vazia",
    "nada para aprovar",
    "informe o motivo",
    "venda do site: desfaça pelo pedido em Pedidos",
    "Mr. Mime: sem estoque para Mr. Mime x1",
    "código precisa ter de 3 a 30 letras ou números, sem espaço",
    "embalagem Booster Box sem vínculo",
    "O preço pago não pode ser negativo.",
    "Só há 2 neste lote e a venda pede 3. Nada foi gravado. Atualize a página.",
    "o estoque mudou durante a baixa: sem estoque para Teach x1",
  ]) {
    assert.equal(errorMessage(409, text, true), text);
  }
});

test("status do pedido aparece com o nome da tela", () => {
  assert.equal(
    errorMessage(409, "não dá para mudar de failed para paid", true),
    "não dá para mudar de Pagamento falhou para Pago",
  );
});

test("baixa que parou no meio diz qual item e manda não repetir", () => {
  assert.equal(
    errorMessage(409, "baixa falhou em ab12: trade already sold", true),
    "baixa falhou em ab12. Esse item já foi vendido. Atualize a página. Não repita: confira o pedido e o estoque antes.",
  );
  assert.doesNotMatch(errorMessage(409, "abertura de Box falhou: open /data/x.json: no space left", true), /data|space/);
});

test("função desligada no servidor não vira aviso de servidor fora do ar", () => {
  for (const text of ["trades store unavailable\n", '{"message":"Arena Collecta desativada: defina X no servidor"}']) {
    assert.equal(errorMessage(503, text, false), "Essa função está desligada neste servidor.");
  }
});

test("JSON de erro usa message ou error", () => {
  assert.equal(errorMessage(502, '{"message":"Arena Collecta indisponível no momento"}', false), "Arena Collecta indisponível no momento");
  assert.equal(errorMessage(400, '{"error":"banner: falta o link"}', true), "banner: falta o link");
  assert.equal(errorMessage(400, '{"error":"imagem acima de 1 MB: envie outra para a faixa"}', true), "imagem acima de 1 MB: envie outra para a faixa");
});

test("detalhe técnico não aparece", () => {
  for (const [status, body] of [
    [500, "open /data/trades.json: no such file or directory"],
    [500, "invalid character 'x' looking for beginning of value"],
    [400, "corpo inválido: unexpected EOF"],
    [502, '{"status":"error","code":502,"message":"Application failed to respond"}'],
    [502, "<html><body>Bad Gateway</body></html>"],
    [400, '{"message":["amount must be positive"],"error":"Bad Request"}'],
    [500, '{"statusCode":500,"message":"Internal server error"}'],
    [500, ""],
    [418, "I'm a teapot"],
  ]) {
    const text = errorMessage(status, body, true);
    assert.doesNotMatch(text, english);
    assert.doesNotMatch(text, /data|invalid|EOF|html|must|server|teapot|Bad/);
    assert.ok(text.length > 20);
  }
});

test("gravação sem resposta manda conferir antes de repetir; leitura só tentar de novo", () => {
  assert.match(networkError(true).message, /Antes de repetir/);
  assert.match(networkError(false).message, /Tente de novo/);
  assert.match(errorMessage(503, "", true), /Antes de repetir/);
  assert.match(unreadableError(200, false, false).message, /Tente de novo/);
  assert.match(unreadableError(200, true, false).message, /desligada/);
  assert.equal(isSwitchedOff(unreadableError(200, true, false)), true);
  assert.equal(isSwitchedOff(new ApiError(404, errorMessage(404, "404 page not found\n", false))), true);
  assert.equal(isSwitchedOff(new ApiError(500, errorMessage(500, "boom", false))), false);
  assert.equal(isSwitchedOff(networkError(false)), false);
});

test("401 continua reconhecido, agora pelo status", () => {
  assert.equal(isUnauthorized(new ApiError(401, errorMessage(401, "unauthorized", false))), true);
  assert.equal(isUnauthorized(new Error("unauthorized")), false);
  assert.equal(isUnauthorized(networkError(false)), false);
});

test("motivo sem o conselho de conferir antes, quando repetir é seguro", () => {
  assert.equal(reasonOf(networkError(true)), "A conexão caiu.");
  const down = new ApiError(502, errorMessage(502, "", true));
  assert.equal(reasonOf(down), "O servidor está fora do ar ou reiniciando. Espere um minuto.");
  assert.equal(reasonOf(new Error("Falta estoque.")), "Falta estoque.");
  assert.equal(reasonOf("x"), "");
});
