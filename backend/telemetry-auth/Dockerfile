FROM golang:1.27.4-alpine3.24 AS builder

WORKDIR /src
COPY go.mod go.sum ./
RUN go mod download
COPY . .
RUN CGO_ENABLED=0 GOOS=linux go build -trimpath -ldflags="-s -w" -o /out/telemetry-auth ./cmd/api
RUN CGO_ENABLED=0 GOOS=linux go build -trimpath -ldflags="-s -w" -o /out/admin-seed ./cmd/admin-seed

FROM gcr.io/distroless/static-debian13:nonroot

WORKDIR /app
COPY --from=builder /out/telemetry-auth /app/telemetry-auth
COPY --from=builder /out/admin-seed /app/admin-seed
USER nonroot:nonroot
EXPOSE 8082
ENTRYPOINT ["/app/telemetry-auth"]
