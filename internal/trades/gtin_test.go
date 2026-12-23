package trades

import "testing"

// Os 13 casos da tabela do Designer (G1013) e os 3 do adendo. Os mesmos de
// web/tests/gtin.test.mjs: as duas pontas leem igual.
func TestReadGTINDesignerTable(t *testing.T) {
	cases := []struct {
		in       string
		kind     GTINKind
		value    string
		format   string
		digits   int
		letter   string
		internal bool
	}{
		{in: "", kind: GTINEmpty},
		{in: "7896192380340", kind: GTINOK, value: "7896192380340", format: "EAN-13", digits: 13},
		{in: "789 6192 38034 0", kind: GTINOK, value: "7896192380340", format: "EAN-13", digits: 13},
		{in: "7896192380341", kind: GTINWrong, value: "7896192380341", format: "EAN-13", digits: 13},
		{in: "810199502014", kind: GTINOK, value: "810199502014", format: "UPC-12", digits: 12},
		{in: "810199502015", kind: GTINWrong, value: "810199502015", format: "UPC-12", digits: 12},
		{in: "0810199502014", kind: GTINOK, value: "0810199502014", format: "EAN-13", digits: 13},
		{in: "96385074", kind: GTINOK, value: "96385074", format: "EAN-8", digits: 8},
		{in: "96385075", kind: GTINWrong, value: "96385075", format: "EAN-8", digits: 8},
		{in: "81019950", kind: GTINWrong, value: "81019950", format: "EAN-8", digits: 8},
		{in: "7896192", kind: GTINShort, digits: 7},
		{in: "78961923803", kind: GTINShort, digits: 11},
		{in: "78961923803401", kind: GTINLong, digits: 14},
		// Adendo.
		{in: "78961923803A0", kind: GTINLetter, letter: "A"},
		{in: "2000000000008", kind: GTINOK, value: "2000000000008", format: "EAN-13", digits: 13, internal: true},
		{in: "789-6192.38034 0", kind: GTINOK, value: "7896192380340", format: "EAN-13", digits: 13},
	}
	for _, c := range cases {
		got := ReadGTIN(c.in)
		want := GTINReading{Kind: c.kind, Value: c.value, Format: c.format, Digits: c.digits, Letter: c.letter, Internal: c.internal}
		if got != want {
			t.Errorf("ReadGTIN(%q) = %+v, want %+v", c.in, got, want)
		}
	}
}

func TestGTINCheckDigitWeights(t *testing.T) {
	// 9638507: 9×3+6+3×3+8+5×3+0+7×3 = 86, falta 4 para 90. Pesos 1,3 dariam outro.
	for body, want := range map[string]int{"9638507": 4, "789619238034": 0, "81019950201": 4, "000000000000": 0} {
		if got := GTINCheckDigit(body); got != want {
			t.Errorf("GTINCheckDigit(%q) = %d, want %d", body, got, want)
		}
	}
}

func TestCleanGTINKeepsOnlyCheckedCodes(t *testing.T) {
	for in, want := range map[string]string{"": "", "  ": "", "789 6192 38034 0": "7896192380340", "2000000000008": "2000000000008"} {
		if got, ok := CleanGTIN(in); !ok || got != want {
			t.Errorf("CleanGTIN(%q) = %q, %v; want %q, true", in, got, ok, want)
		}
	}
	for _, in := range []string{"7896192380341", "78961923803401", "78961923803A0", "7896192"} {
		if got, ok := CleanGTIN(in); ok || got != "" {
			t.Errorf("CleanGTIN(%q) = %q, %v; want refused", in, got, ok)
		}
	}
}
