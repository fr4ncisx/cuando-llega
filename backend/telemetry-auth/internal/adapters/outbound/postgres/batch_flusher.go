package postgres

import (
	"context"
	"log/slog"
	"sync"
	"sync/atomic"
	"time"

	"cuandollega/telemetry-auth/internal/application"
	"cuandollega/telemetry-auth/internal/domain"
)

type BatchFlusher struct {
	repo          application.TelemetryRepository
	ch            chan domain.UsageEvent
	batchSize     int
	flushInterval time.Duration
	logger        *slog.Logger
	closed        atomic.Bool
	mu            sync.RWMutex
	wg            sync.WaitGroup
}

func NewBatchFlusher(
	repo application.TelemetryRepository,
	capacity int,
	batchSize int,
	flushInterval time.Duration,
	logger *slog.Logger,
) *BatchFlusher {
	if capacity <= 0 {
		capacity = 2048
	}
	if batchSize <= 0 {
		batchSize = 100
	}
	if flushInterval <= 0 {
		flushInterval = 500 * time.Millisecond
	}
	f := &BatchFlusher{
		repo:          repo,
		ch:            make(chan domain.UsageEvent, capacity),
		batchSize:     batchSize,
		flushInterval: flushInterval,
		logger:        logger,
	}
	f.wg.Add(1)
	go f.run()
	return f
}

func (f *BatchFlusher) Enqueue(ev domain.UsageEvent) error {
	f.mu.RLock()
	defer f.mu.RUnlock()
	if f.closed.Load() {
		return application.ErrTelemetryBufferFull
	}
	select {
	case f.ch <- ev:
		return nil
	default:
		return application.ErrTelemetryBufferFull
	}
}

func (f *BatchFlusher) Shutdown(ctx context.Context) error {
	f.mu.Lock()
	if f.closed.Swap(true) {
		f.mu.Unlock()
		return nil
	}
	close(f.ch)
	f.mu.Unlock()

	done := make(chan struct{})
	go func() {
		f.wg.Wait()
		close(done)
	}()

	select {
	case <-done:
		return nil
	case <-ctx.Done():
		return ctx.Err()
	}
}

func (f *BatchFlusher) run() {
	defer f.wg.Done()
	ticker := time.NewTicker(f.flushInterval)
	defer ticker.Stop()

	batch := make([]domain.UsageEvent, 0, f.batchSize)
	flush := func() {
		if len(batch) == 0 {
			return
		}
		ctx, cancel := context.WithTimeout(context.Background(), 5*time.Second)
		err := f.repo.InsertBatch(ctx, batch)
		cancel()
		if err != nil {
			f.logger.Error("telemetry batch flush failed", "count", len(batch), "error", err)
		}
		batch = batch[:0]
	}

	for {
		select {
		case ev, ok := <-f.ch:
			if !ok {
				flush()
				return
			}
			batch = append(batch, ev)
			if len(batch) >= f.batchSize {
				flush()
			}
		case <-ticker.C:
			flush()
		}
	}
}
