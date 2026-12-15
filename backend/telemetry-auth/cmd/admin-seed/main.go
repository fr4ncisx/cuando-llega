package main

import (
	"context"
	"flag"
	"fmt"
	"os"
	"time"

	"cuandollega/telemetry-auth/internal/adapters/outbound/postgres"
	"cuandollega/telemetry-auth/internal/adapters/outbound/security"
	"cuandollega/telemetry-auth/internal/domain"
	"github.com/jackc/pgx/v5/pgxpool"
	"github.com/pquerna/otp/totp"
)

func main() {
	username := flag.String("username", "", "production admin username")
	password := flag.String("password", "", "production admin password (>= 12 chars)")
	flag.Parse()

	if len(*username) < 3 || len(*password) < 12 {
		fmt.Fprintln(os.Stderr, "valid -username (>=3) and -password (>=12) are required")
		os.Exit(1)
	}

	dsn := os.Getenv("DATABASE_URL")
	otpKey := os.Getenv("OTP_ENCRYPTION_KEY")
	if dsn == "" || len(otpKey) < 32 {
		fmt.Fprintln(os.Stderr, "DATABASE_URL and OTP_ENCRYPTION_KEY (>= 32 bytes) are required")
		os.Exit(1)
	}

	ctx, cancel := context.WithTimeout(context.Background(), 15*time.Second)
	defer cancel()

	pool, err := pgxpool.New(ctx, dsn)
	if err != nil {
		fmt.Fprintf(os.Stderr, "connect postgres: %v\n", err)
		os.Exit(1)
	}
	defer pool.Close()

	if err := postgres.RunMigrationsAndDevBootstrap(ctx, pool, domain.ProfileProduction, "", ""); err != nil {
		fmt.Fprintf(os.Stderr, "migrations: %v\n", err)
		os.Exit(1)
	}

	hash, err := security.HashPassword(*password)
	if err != nil {
		fmt.Fprintf(os.Stderr, "hash password: %v\n", err)
		os.Exit(1)
	}

	key, err := totp.Generate(totp.GenerateOpts{
		Issuer:      "CuandoLlega",
		AccountName: *username,
	})
	if err != nil {
		fmt.Fprintf(os.Stderr, "generate totp: %v\n", err)
		os.Exit(1)
	}

	encrypted, err := security.EncryptTOTPSecret(otpKey, key.Secret())
	if err != nil {
		fmt.Fprintf(os.Stderr, "encrypt totp: %v\n", err)
		os.Exit(1)
	}

	store := postgres.NewStore(pool)
	if err := store.UpsertProductionAdmin(ctx, *username, hash, encrypted); err != nil {
		fmt.Fprintf(os.Stderr, "save admin: %v\n", err)
		os.Exit(1)
	}

	fmt.Printf("Admin provisioned: %s\nOTP URI: %s\n", *username, key.URL())
}
