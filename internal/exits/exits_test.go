package exits

import "testing"

func TestDescribe(t *testing.T) {
	cases := []struct {
		in   string
		kind string
		code int
		text string
		ok   bool
	}{
		{"o-kill(40)", "o-kill", 40, "смахнули из недавних", true},
		{"o-kill(2)", "o-kill", 2, "телефон закрыл приложение (код 2)", true},
		{"o-stop(40)", "o-stop", 40, "смахнули из недавних и запретил ему запускаться", true},
		{"stop dev.example due to o-stop(4008)", "o-stop", 4008, "телефон закрыл приложение (код 4008) и запретил ему запускаться", true},
		{"remove task", "", 0, "", false},
		{"o-kill()", "", 0, "", false},
		{"", "", 0, "", false},
	}
	for _, c := range cases {
		got, ok := Describe(c.in)
		if ok != c.ok || got.Kind != c.kind || got.Code != c.code || got.Text != c.text {
			t.Errorf("Describe(%q) = %+v %v", c.in, got, ok)
		}
	}
}
