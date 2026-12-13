package gaevents

import (
	"encoding/json"
	"testing"
)

// O publicar-mcp lê os envios do painel em JSON e manda de novo ao GA: a origem
// (campaign_details) e a compra precisam passar pelo caminho sem perder nada.
func TestEventRoundTrip(t *testing.T) {
	in := Body{ClientID: "1.2", TimestampMicros: 10, Events: []Event{
		{Name: CampaignDetails, Campaign: &Campaign{Source: "facebook", Medium: "paid_social", Campaign: "lote-a"}},
		{Name: Purchase, Params: Params{TransactionID: "x", Currency: Currency, Value: 1.5, Items: []Item{{ItemID: "a", ItemName: "a", Price: 1.5, Quantity: 1}}}},
	}}
	first, err := json.Marshal(in)
	if err != nil {
		t.Fatal(err)
	}
	var back Body
	if err := json.Unmarshal(first, &back); err != nil {
		t.Fatal(err)
	}
	second, err := json.Marshal(back)
	if err != nil {
		t.Fatal(err)
	}
	if string(first) != string(second) {
		t.Fatalf("mudou no caminho:\n%s\n%s", first, second)
	}
	want := `{"client_id":"1.2","timestamp_micros":10,"events":[{"name":"campaign_details","params":{"source":"facebook","medium":"paid_social","campaign":"lote-a"}},{"name":"purchase","params":{"transaction_id":"x","currency":"BRL","value":1.5,"items":[{"item_id":"a","item_name":"a","price":1.5,"quantity":1}]}}]}`
	if string(first) != want {
		t.Fatalf("JSON = %s", first)
	}
}
