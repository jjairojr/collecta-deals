package main

import (
	"bufio"
	"os"
	"regexp"
	"strings"
	"testing"
)

// Every collecta-publicar tool the Publicador's rules tell it to call must pass
// bot/publicar/guard.sh. On 28/11/2026 reservar was added to the rules but not to
// ferramentas-permitidas.txt, so the guard blocked it and approved posts stopped.
func TestGuardAllowsToolsCalledInRules(t *testing.T) {
	f, err := os.Open("../../bot/publicar/ferramentas-permitidas.txt")
	if err != nil {
		t.Fatal(err)
	}
	defer f.Close()
	var patterns []*regexp.Regexp
	sc := bufio.NewScanner(f)
	for sc.Scan() {
		line := strings.TrimSpace(sc.Text())
		if line == "" || strings.HasPrefix(line, "#") {
			continue
		}
		// guard.sh uses grep -E -x: the pattern must match the whole name.
		patterns = append(patterns, regexp.MustCompile("^(?:"+line+")$"))
	}
	if err := sc.Err(); err != nil {
		t.Fatal(err)
	}

	called := map[string]bool{}
	for _, m := range regexp.MustCompile("`([a-z_]+)\\(").FindAllStringSubmatch(instructions, -1) {
		called[m[1]] = true
	}
	for _, name := range []string{"inicio", "aprovados", "reservar", "publicado", "falhou"} {
		if !called[name] {
			t.Errorf("rules no longer call %s(); update this test", name)
		}
	}
	for name := range called {
		full := "mcp__collecta-publicar__" + name
		ok := false
		for _, p := range patterns {
			if p.MatchString(full) {
				ok = true
				break
			}
		}
		if !ok {
			t.Errorf("rules call %s() but guard.sh blocks %s", name, full)
		}
	}
}
