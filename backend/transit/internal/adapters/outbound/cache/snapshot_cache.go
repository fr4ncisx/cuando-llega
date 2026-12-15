package cache

import (
	"sync/atomic"

	"cuandollega/transit/internal/application"
	"cuandollega/transit/internal/domain"
)

type AtomicSnapshotCache struct {
	santaFeToParana atomic.Pointer[application.DirectionSnapshot]
	paranaToSantaFe atomic.Pointer[application.DirectionSnapshot]
}

func NewAtomicSnapshotCache() *AtomicSnapshotCache {
	return &AtomicSnapshotCache{}
}

func (c *AtomicSnapshotCache) slot(direction domain.CorridorDirection) *atomic.Pointer[application.DirectionSnapshot] {
	if direction == domain.DirectionParanaToSantaFe {
		return &c.paranaToSantaFe
	}
	return &c.santaFeToParana
}

func (c *AtomicSnapshotCache) Load(direction domain.CorridorDirection) *application.DirectionSnapshot {
	return c.slot(direction).Load()
}

func (c *AtomicSnapshotCache) Store(direction domain.CorridorDirection, snapshot *application.DirectionSnapshot) {
	c.slot(direction).Store(snapshot)
}

func (c *AtomicSnapshotCache) Invalidate(direction domain.CorridorDirection) {
	c.slot(direction).Store(nil)
}
