package main

import (
	"net/http"
	"net/http/httptest"
	"testing"
)

func TestFetchHeldSkipsGraded(t *testing.T) {
	srv := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, _ *http.Request) {
		w.Write([]byte(`{"trades":[
			{"id":"crua","number":"170","name":"Squirtle","condition":"NM","qty":1,"status":"holding"},
			{"id":"slab","number":"170","name":"Squirtle","condition":"PSA 10","qty":1,"status":"holding"}]}`))
	}))
	defer srv.Close()
	held, err := fetchHeld(srv.URL, "pokemon", "")
	if err != nil {
		t.Fatal(err)
	}
	if len(held) != 1 || held[0].ID != "crua" {
		t.Fatalf("held = %+v, queria só a carta crua", held)
	}
}
