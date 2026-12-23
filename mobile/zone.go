package focus

import (
	"sync/atomic"
	"time"
)

var zone atomic.Pointer[time.Location]

func SetTimeZone(name string, offsetSeconds int64) {
	loc, err := time.LoadLocation(name)
	if err != nil || !sameOffset(loc, offsetSeconds) {
		loc = time.FixedZone(name, int(offsetSeconds))
	}
	zone.Store(loc)
}

func sameOffset(loc *time.Location, offsetSeconds int64) bool {
	_, offset := time.Now().In(loc).Zone()
	return int64(offset) == offsetSeconds
}

func phoneZone() *time.Location {
	if loc := zone.Load(); loc != nil {
		return loc
	}
	return time.Local
}
