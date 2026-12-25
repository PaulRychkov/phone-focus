package exits

import (
	"fmt"
	"regexp"
	"strconv"
)

const SwipeFromRecents = 40

var cleared = regexp.MustCompile(`\bo-(kill|stop)\((\d+)\)`)

type Meaning struct {
	Kind string `json:"kind"`
	Code int    `json:"code"`
	Text string `json:"text"`
}

func Describe(description string) (Meaning, bool) {
	found := cleared.FindStringSubmatch(description)
	if found == nil {
		return Meaning{}, false
	}
	code, err := strconv.Atoi(found[2])
	if err != nil {
		return Meaning{}, false
	}
	meaning := Meaning{Kind: "o-" + found[1], Code: code}
	if code == SwipeFromRecents {
		meaning.Text = "смахнули из недавних"
	} else {
		meaning.Text = fmt.Sprintf("телефон закрыл приложение (код %d)", code)
	}
	if found[1] == "stop" {
		meaning.Text += " и запретил ему запускаться"
	}
	return meaning, true
}
