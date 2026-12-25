// G941: substitui o railway.toml, que a Railway para de ler em 2027-01-01.
// Gerado por `railway config migrate --variables unmanaged` (prévia, 21/12) e
// completado à mão: volume, reinício e draining.
// A Railway NÃO lê este arquivo no deploy. Ele só vale quando alguém roda
// `railway config apply` (precisa de `npm ci` nesta pasta antes). Cutover não é
// preciso: o serviço não tem caminho de config salvo, o railway.toml é achado
// sozinho (railway config migrate status, 21/12).
// Doc: https://docs.railway.com/infrastructure-as-code#migrating-from-config-as-code
// Mantenha igual ao railway.toml enquanto ele existir: TestRailwayTSMatchesToml.
import { defineRailway, github, project, service, volume } from "railway/iac";

// Este repositório gerencia o serviço e o volume dele. As variáveis ficam fora.
// Um partial só apaga o que é dele.
// See https://docs.railway.com/infrastructure-as-code#multi-repo-projects
export const partial = "collecta-deals";

export default defineRailway(() => {
  // O volume com os dados da loja. NUNCA tire esta linha nem o volumeMounts:
  // sem eles, o apply desmonta o volume (a prévia do migrate deixava de fora e o
  // plan mostrou "1 destructive change"). Região e tamanho são os de hoje (lidos
  // no plan de 21/12). Diminuir sizeMB ou trocar a região é destrutivo.
  const data = volume("collecta-deals-volume", { region: "us-east4-eqdc4a", sizeMB: 50000 });

  const collectaDeals = service("collecta-deals", {
    source: github("jjairojr/collecta-deals", { branch: "main", checkSuites: false }),
    build: {
      buildEnvironment: "V3",
      builder: "DOCKERFILE",
      dockerfilePath: "Dockerfile",
      // Só reconstrói o servidor quando muda algo que o build lê (G564).
      watchPatterns: ["cmd/**", "internal/**", "web/**", "shared/**", "go.mod", "go.sum", "Dockerfile", ".dockerignore", "railway.toml"],
    },
    // Serve-only: produção nunca raspa (ver railway.toml e RAILWAY.md).
    start: "opdeals-server -web=web/dist -serve-only",
    healthcheck: "/api/games",
    healthcheckTimeout: 300,
    // 1 réplica: o serviço é dono de um único volume /app/data.
    replicas: { "us-east4-eqdc4a": 1 },
    volumeMounts: { "/app/data": data },
    deploy: {
      restartPolicyType: "ON_FAILURE",
      restartPolicyMaxRetries: 10,
      // G531: 20 s entre o SIGTERM e o corte. O servidor espera até 15 s
      // (shutdownGrace), então nunca é cortado no meio. Dispensa a variável
      // RAILWAY_DEPLOYMENT_DRAINING_SECONDS.
      drainingSeconds: 20,
    },
  });

  return project("hearty-freedom", {
    // As variáveis continuam só no painel. O arquivo nunca lê nem grava variável.
    variables: { managed: false },
    resources: [collectaDeals, data],
  });
});
