package main

import (
	"os"
	"regexp"
	"strconv"
	"strings"
	"testing"
	"time"
)

// G941: .railway/railway.ts substitui o railway.toml, que a Railway para de ler
// em 2027-01-01. Enquanto os dois existirem, têm de dizer a mesma coisa: o toml
// manda no deploy de hoje, e o railway.ts é o que o `railway config apply` grava.
// Uma diferença entre os dois mudaria a produção no dia do apply ou no dia 1/1.

func readRepoFile(t *testing.T, name string) string {
	t.Helper()
	b, err := os.ReadFile("../../" + name)
	if err != nil {
		t.Fatalf("ler %s: %v", name, err)
	}
	return string(b)
}

// tomlValue lê `key = valor` de railway.toml, sem aspas.
func tomlValue(t *testing.T, src, key string) string {
	t.Helper()
	m := regexp.MustCompile(`(?m)^` + key + `\s*=\s*(.+?)\s*$`).FindStringSubmatch(src)
	if m == nil {
		t.Fatalf("railway.toml sem %s", key)
	}
	return strings.Trim(m[1], `"`)
}

// tsValue lê `key: valor` de railway.ts (fora dos comentários), sem aspas.
func tsValue(t *testing.T, src, key string) string {
	t.Helper()
	m := regexp.MustCompile(`(?m)^\s*` + key + `:\s*([^,\n]+?),?\s*$`).FindStringSubmatch(src)
	if m == nil {
		t.Fatalf("railway.ts sem %s", key)
	}
	return strings.Trim(m[1], `"`)
}

func stripTSComments(src string) string {
	return regexp.MustCompile(`(?m)^\s*//.*$`).ReplaceAllString(src, "")
}

func TestRailwayTSMatchesToml(t *testing.T) {
	toml := readRepoFile(t, "railway.toml")
	ts := stripTSComments(readRepoFile(t, ".railway/railway.ts"))

	pairs := []struct{ toml, ts string }{
		{"builder", "builder"},
		{"dockerfilePath", "dockerfilePath"},
		{"startCommand", "start"},
		{"healthcheckPath", "healthcheck"},
		{"healthcheckTimeout", "healthcheckTimeout"},
		{"restartPolicyType", "restartPolicyType"},
		{"restartPolicyMaxRetries", "restartPolicyMaxRetries"},
	}
	for _, p := range pairs {
		if a, b := tomlValue(t, toml, p.toml), tsValue(t, ts, p.ts); a != b {
			t.Errorf("railway.toml %s = %q, railway.ts %s = %q", p.toml, a, p.ts, b)
		}
	}

	arr := regexp.MustCompile(`watchPatterns\s*[:=]\s*(\[[^\]]*\])`)
	ta, sa := arr.FindStringSubmatch(toml), arr.FindStringSubmatch(ts)
	if ta == nil || sa == nil {
		t.Fatal("watchPatterns faltando no toml ou no ts")
	}
	norm := func(s string) string { return strings.Join(strings.Fields(s), "") }
	if a, b := norm(ta[1]), norm(sa[1]); a != b {
		t.Errorf("watchPatterns diferentes:\n toml %s\n ts   %s", a, b)
	}

	start := " " + tsValue(t, ts, "start") + " "
	if !strings.Contains(start, " -serve-only ") || strings.Contains(start, " -schedule") {
		t.Errorf("start do railway.ts tem de ser serve-only, sem -schedule: %q", start)
	}

	// numReplicas = 1 no toml; no ts, a soma das réplicas por região.
	want, _ := strconv.Atoi(tomlValue(t, toml, "numReplicas"))
	got := 0
	rep := regexp.MustCompile(`(?m)^\s*replicas:\s*\{([^}]*)\}`).FindStringSubmatch(ts)
	if rep == nil {
		t.Fatal("railway.ts sem replicas")
	}
	for _, n := range regexp.MustCompile(`:\s*(\d+)`).FindAllStringSubmatch(rep[1], -1) {
		v, _ := strconv.Atoi(n[1])
		got += v
	}
	if got != want {
		t.Errorf("réplicas: toml %d, ts %d", want, got)
	}

	// G531: o corte à força vem depois da espera do servidor, com folga.
	drain, err := strconv.Atoi(tsValue(t, ts, "drainingSeconds"))
	if err != nil {
		t.Fatalf("drainingSeconds: %v", err)
	}
	if d := time.Duration(drain) * time.Second; d < shutdownGrace+5*time.Second {
		t.Errorf("drainingSeconds %v tem de ser pelo menos shutdownGrace (%v) + 5 s", d, shutdownGrace)
	}

	// Sem o volume declarado e montado, o apply desmonta /app/data.
	if !regexp.MustCompile(`volumeMounts:\s*\{\s*"/app/data":\s*data\s*\}`).MatchString(ts) ||
		!regexp.MustCompile(`resources:\s*\[[^\]]*\bdata\b`).MatchString(ts) {
		t.Error("railway.ts tem de declarar o volume e montá-lo em /app/data")
	}
	// Variáveis ficam só no painel: managed true faria o apply apagar as não declaradas.
	if !regexp.MustCompile(`variables:\s*\{\s*managed:\s*false\s*\}`).MatchString(ts) {
		t.Error("railway.ts tem de ter variables: { managed: false }")
	}
}

// G945: o que o apply apagaria ou recriaria se mudasse. Só lê o railway.ts, para
// continuar valendo depois que o railway.toml sair.
func TestRailwayTSKeepsVolumeAndPartial(t *testing.T) {
	ts := stripTSComments(readRepoFile(t, ".railway/railway.ts"))

	// Um partial com outro nome é outro dono: o apply apagaria o que era do antigo.
	if m := regexp.MustCompile(`(?m)^export const partial\s*=\s*"([^"]*)"`).FindStringSubmatch(ts); m == nil || m[1] != "collecta-deals" {
		t.Errorf(`railway.ts tem de ter export const partial = "collecta-deals"`)
	}

	vols := regexp.MustCompile(`volume\(\s*"([^"]*)"\s*,\s*\{([^}]*)\}\s*\)`).FindAllStringSubmatch(ts, -1)
	if len(vols) != 1 {
		t.Fatalf("railway.ts tem de declarar 1 volume, achei %d", len(vols))
	}
	name, opts := vols[0][1], vols[0][2]
	if name != "collecta-deals-volume" {
		t.Errorf("volume %q: o nome tem de ser collecta-deals-volume (outro nome cria um volume novo)", name)
	}
	// Trocar a região do volume é destrutivo: ele seria recriado vazio.
	if m := regexp.MustCompile(`\bregion:\s*"([^"]*)"`).FindStringSubmatch(opts); m == nil || m[1] != "us-east4-eqdc4a" {
		t.Errorf("volume: region tem de ser us-east4-eqdc4a, está %v", m)
	}
	// Diminuir o volume é destrutivo. Aumentar é permitido.
	m := regexp.MustCompile(`\bsizeMB:\s*(\d+)\b`).FindStringSubmatch(opts)
	if m == nil {
		t.Fatal("volume sem sizeMB")
	}
	if size, _ := strconv.Atoi(m[1]); size < 50000 {
		t.Errorf("volume: sizeMB %d menor que 50000", size)
	}
}
