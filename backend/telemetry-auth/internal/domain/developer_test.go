package domain

import "testing"

func TestDeveloperValidation(t *testing.T) {
	email, err := NormalizeDeveloperEmail("  DEV.User@Example.COM ")
	if err != nil || email != "dev.user@example.com" {
		t.Fatalf("expected normalized email, got %q err=%v", email, err)
	}
	if _, err := NormalizeDeveloperEmail("invalid-email"); err != ErrInvalidDevInput {
		t.Fatalf("expected ErrInvalidDevInput for bad email, got %v", err)
	}
	for _, bad := range []string{"user@127.0.0.1", "user@localhost.1", "user@domain.x"} {
		if _, err := NormalizeDeveloperEmail(bad); err != ErrInvalidDevInput {
			t.Fatalf("expected ErrInvalidDevInput for invalid domain %q, got %v", bad, err)
		}
	}
	for _, disposable := range []string{"dev@yopmail.com", "temp@sub.mailinator.com", "anon@10minutemail.com"} {
		if _, err := NormalizeDeveloperEmail(disposable); err != ErrDisposableEmail {
			t.Fatalf("expected ErrDisposableEmail for %q, got %v", disposable, err)
		}
	}
	name, err := ValidateDeveloperDisplayName("  María López  ")
	if err != nil || name != "María López" {
		t.Fatalf("expected valid display name, got %q err=%v", name, err)
	}
	if _, err := ValidateDeveloperDisplayName("A"); err != ErrInvalidDevInput {
		t.Fatalf("expected ErrInvalidDevInput for short display name, got %v", err)
	}
	org, err := ValidateDeveloperOrganization("  Observatorio Movilidad  ")
	if err != nil || org != "Observatorio Movilidad" {
		t.Fatalf("expected valid organization, got %q err=%v", org, err)
	}
	if _, err := ValidateDeveloperOrganization("X"); err != ErrInvalidDevInput {
		t.Fatalf("expected ErrInvalidDevInput for short org, got %v", err)
	}
	use, err := ValidateDeveloperIntendedUse("  Panel de arribos en terminal de colectivos  ")
	if err != nil || use != "Panel de arribos en terminal de colectivos" {
		t.Fatalf("expected valid intended use, got %q err=%v", use, err)
	}
	if _, err := ValidateDeveloperIntendedUse("Corto"); err != ErrInvalidDevInput {
		t.Fatalf("expected ErrInvalidDevInput for short intended use, got %v", err)
	}
	if err := ValidateAcceptedTerms(false); err != ErrInvalidDevInput {
		t.Fatalf("expected ErrInvalidDevInput for unaccepted terms, got %v", err)
	}
	if err := ValidateAcceptedTerms(true); err != nil {
		t.Fatalf("expected accepted terms to pass, got %v", err)
	}
	if MaxActiveDeveloperKeys != 1 {
		t.Fatalf("expected MaxActiveDeveloperKeys=1, got %d", MaxActiveDeveloperKeys)
	}
	for _, weak := range []string{"Short1!", "alllowercase1!", "ALLUPPERCASE1!", "NoDigitsPassword!", "NoSymbolPass123", "            "} {
		if err := ValidateDeveloperPassword(weak); err != ErrInvalidDevInput {
			t.Fatalf("expected ErrInvalidDevInput for weak password %q, got %v", weak, err)
		}
	}
	if err := ValidateDeveloperPassword("ClaveSegura2026!"); err != nil {
		t.Fatalf("expected valid strong password, got %v", err)
	}
	keyName, err := ValidateAPIKeyName("  Mi App Android ")
	if err != nil || keyName != "Mi App Android" {
		t.Fatalf("expected valid key name, got %q err=%v", keyName, err)
	}
}
