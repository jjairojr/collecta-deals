package main

import (
	"encoding/json"
	"os"
	"regexp"
	"strings"
	"testing"
)

// dockerExec returns the JSON-array arguments of the last line of the Dockerfile
// that starts with the given instruction (ENTRYPOINT or CMD).
func dockerExec(t *testing.T, dockerfile, instr string) []string {
	t.Helper()
	var args []string
	found := false
	for _, line := range strings.Split(dockerfile, "\n") {
		rest, ok := strings.CutPrefix(strings.TrimSpace(line), instr+" ")
		if !ok {
			continue
		}
		args = nil
		if err := json.Unmarshal([]byte(rest), &args); err != nil {
			t.Fatalf("%s is not a JSON array: %q (%v)", instr, rest, err)
		}
		found = true
	}
	if !found {
		t.Fatalf("Dockerfile has no %s", instr)
	}
	return args
}

// TestDockerCMDMatchesRailway guards G531: Railway stops reading railway.toml on
// 2027-01-01, and from then on the image's own ENTRYPOINT + CMD start prod. They
// must be the same serve-only command railway.toml sets today, or prod would start
// scraping (-schedule) the first time it deploys after the cutoff.
func TestDockerCMDMatchesRailway(t *testing.T) {
	dockerfile, err := os.ReadFile("../../Dockerfile")
	if err != nil {
		t.Fatal(err)
	}
	toml, err := os.ReadFile("../../railway.toml")
	if err != nil {
		t.Fatal(err)
	}
	m := regexp.MustCompile(`(?m)^startCommand\s*=\s*"([^"]*)"`).FindSubmatch(toml)
	if m == nil {
		t.Fatal("railway.toml has no startCommand")
	}
	railway := strings.Fields(string(m[1]))
	image := append(dockerExec(t, string(dockerfile), "ENTRYPOINT"), dockerExec(t, string(dockerfile), "CMD")...)
	if strings.Join(image, " ") != strings.Join(railway, " ") {
		t.Fatalf("image starts %q, railway.toml starts %q", image, railway)
	}
	joined := " " + strings.Join(image, " ") + " "
	if !strings.Contains(joined, " -serve-only ") || strings.Contains(joined, " -schedule") {
		t.Fatalf("prod must start serve-only and never with -schedule: %q", image)
	}
}
