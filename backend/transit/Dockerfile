FROM golang:1.27.4-alpine3.24 AS builder

WORKDIR /src
COPY go.mod go.sum ./
RUN go mod download
COPY . .
RUN CGO_ENABLED=0 GOOS=linux go build -trimpath -ldflags="-s -w" -o /out/transit ./cmd/api

FROM gcr.io/distroless/static-debian13:nonroot

WORKDIR /app
COPY --from=builder /out/transit /app/transit
USER nonroot:nonroot
EXPOSE 8081
ENTRYPOINT ["/app/transit"]
