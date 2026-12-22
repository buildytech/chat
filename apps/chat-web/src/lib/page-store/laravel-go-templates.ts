/**
 * Static Go project templates for the Laravel Go SSR exporter (ADR 0075, Phase 2).
 * Aligned with fastygo/laravel-starter @ 3c80530 conventions (html/template, Entity v3, strict CSP).
 */

export const GO_MOD = `module app

go 1.22
`;

export const MAKEFILE = `.PHONY: run test vet build

run:
	go run .

test:
	go test -v ./...

vet:
	go vet ./...

build:
	go build -o site .
`;

export const MAIN_GO = `package main

import (
	"log"
	"net/http"
	"os"

	"app/internal/web"
)

func main() {
	addr := os.Getenv("ADDR")
	if addr == "" {
		addr = ":8080"
	}
	handler, err := web.Handler()
	if err != nil {
		log.Fatal(err)
	}
	log.Printf("listening on %s", addr)
	log.Fatal(http.ListenAndServe(addr, handler))
}
`;

export const LAYOUT_HTML = `{{ define "layout" }}<!doctype html>
<html lang="{{ .Site.Locale }}">
<head>
  <meta charset="utf-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1" />
  <title>{{ .Site.Title }}</title>
  <link rel="stylesheet" href="/static/app.css" />
  <link rel="stylesheet" href="/static/theme.css" />
</head>
<body>
  <main>{{ template "content" . }}</main>
</body>
</html>
{{ end }}
`;

export const HOME_HTML = `{{ define "content" }}
{{ range .Site.Blocks }}
<section id="{{ .ID }}" data-block="{{ .Item }}" class="section">
  {{ with index .Props "badge" }}<p class="badge">{{ . }}</p>{{ end }}
  {{ with index .Props "title" }}<h2>{{ . }}</h2>{{ end }}
  {{ with index .Props "description" }}<p class="desc">{{ . }}</p>{{ end }}
  {{ with index .Props "price" }}<p class="price">{{ . }}</p>{{ end }}
  {{ with index .Props "date" }}<p class="meta">{{ . }}</p>{{ end }}
  {{ with index .Props "image" }}<img src="{{ . }}" alt="{{ index $.PropsAlt . }}" loading="lazy" />{{ end }}
  {{ with .ListItems }}
  <div class="grid">
    {{ range . }}
    <article class="card">
      {{ with index . "image" }}<img src="{{ . }}" alt="" loading="lazy" />{{ end }}
      {{ with index . "title" }}<h3>{{ . }}</h3>{{ end }}
      {{ with index . "description" }}<p>{{ . }}</p>{{ end }}
      {{ with index . "price" }}<p class="price">{{ . }}</p>{{ end }}
      {{ with index . "label" }}<span>{{ . }}</span>{{ end }}
    </article>
    {{ end }}
  </div>
  {{ end }}
  {{ with index .Props "actionLabel" }}<a class="cta" href="{{ index $.ActionHref . }}">{{ . }}</a>{{ end }}
</section>
{{ end }}
{{ end }}{{ template "layout" . }}
`;

export const APP_CSS = `*, *::before, *::after { box-sizing: border-box; }
body { margin: 0; font-family: system-ui, -apple-system, sans-serif; color: var(--foreground, #111); background: var(--background, #fff); line-height: 1.5; }
main { max-width: 72rem; margin: 0 auto; padding: 2rem 1rem; }
.section { padding: 2rem 0; border-bottom: 1px solid var(--border, #e5e7eb); }
.grid { display: grid; gap: 1rem; grid-template-columns: repeat(auto-fit, minmax(15rem, 1fr)); margin-top: 1rem; }
.card { padding: 1rem; border: 1px solid var(--border, #e5e7eb); border-radius: 0.5rem; }
.price { font-weight: 600; }
img { max-width: 100%; height: auto; border-radius: 0.375rem; }
`;

export const WEB_GO = `package web

import (
	"embed"
	"encoding/json"
	"html/template"
	"io/fs"
	"net/http"
)

//go:embed assets/site.json assets/views/*.html assets/static/*
var assetsFS embed.FS

type BlockView struct {
	ID        string           \`json:"id"\`
	Item      string           \`json:"item"\`
	Props     map[string]any   \`json:"props"\`
	ListItems []map[string]any \`json:"listItems,omitempty"\`
}

type SiteDoc struct {
	Slug        string      \`json:"slug"\`
	Title       string      \`json:"title"\`
	Locale      string      \`json:"locale"\`
	Fingerprint string      \`json:"fingerprint,omitempty"\`
	EntityModel string      \`json:"entityModel,omitempty"\`
	Blocks      []BlockView \`json:"blocks"\`
}

type pageData struct {
	Site       SiteDoc
	PropsAlt   map[string]string
	ActionHref map[string]string
}

const cspHeader = "default-src 'self'; img-src 'self' data:; style-src 'self'; script-src 'none'; base-uri 'self'; form-action 'self'"

func Handler() (http.Handler, error) {
	raw, err := assetsFS.ReadFile("assets/site.json")
	if err != nil {
		return nil, err
	}
	var site SiteDoc
	if err := json.Unmarshal(raw, &site); err != nil {
		return nil, err
	}
	tmpl, err := template.ParseFS(assetsFS, "assets/views/layout.html", "assets/views/home.html")
	if err != nil {
		return nil, err
	}
	staticSub, err := fs.Sub(assetsFS, "assets/static")
	if err != nil {
		return nil, err
	}
	propsAlt := map[string]string{}
	actionHref := map[string]string{}
	for _, b := range site.Blocks {
		if img, ok := b.Props["image"].(string); ok {
			if alt, ok := b.Props["imageAlt"].(string); ok {
				propsAlt[img] = alt
			}
		}
		if lbl, ok := b.Props["actionLabel"].(string); ok {
			if href, ok := b.Props["actionHref"].(string); ok {
				actionHref[lbl] = href
			}
		}
	}

	mux := http.NewServeMux()
	mux.Handle("/static/", http.StripPrefix("/static/", http.FileServer(http.FS(staticSub))))
	mux.HandleFunc("/healthz", func(w http.ResponseWriter, _ *http.Request) {
		w.Header().Set("Content-Type", "application/json")
		_ = json.NewEncoder(w).Encode(map[string]any{"ok": true, "fingerprint": site.Fingerprint})
	})
	mux.HandleFunc("/api/v1/entity/status", func(w http.ResponseWriter, _ *http.Request) {
		w.Header().Set("Content-Type", "application/json")
		_ = json.NewEncoder(w).Encode(map[string]any{
			"ok":          true,
			"schema_uri":  "urn:smarty-cab:entity:3",
			"model":       site.EntityModel,
			"fingerprint": site.Fingerprint,
		})
	})
	mux.HandleFunc("/", func(w http.ResponseWriter, r *http.Request) {
		if r.URL.Path != "/" {
			http.NotFound(w, r)
			return
		}
		w.Header().Set("Content-Type", "text/html; charset=utf-8")
		_ = tmpl.ExecuteTemplate(w, "home.html", pageData{Site: site, PropsAlt: propsAlt, ActionHref: actionHref})
	})

	return http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		w.Header().Set("Content-Security-Policy", cspHeader)
		w.Header().Set("X-Content-Type-Options", "nosniff")
		mux.ServeHTTP(w, r)
	}), nil
}
`;

export const WEB_TEST_GO = `package web

import (
	"encoding/json"
	"net/http"
	"net/http/httptest"
	"strings"
	"testing"
)

func TestHomeAndEntityStatus(t *testing.T) {
	h, err := Handler()
	if err != nil {
		t.Fatalf("Handler() error: %v", err)
	}
	req := httptest.NewRequest(http.MethodGet, "/", nil)
	rec := httptest.NewRecorder()
	h.ServeHTTP(rec, req)
	if rec.Code != http.StatusOK {
		t.Fatalf("GET / status = %d, want 200", rec.Code)
	}
	csp := rec.Header().Get("Content-Security-Policy")
	if !strings.Contains(csp, "img-src 'self' data:") || !strings.Contains(csp, "style-src 'self'") {
		t.Fatalf("unexpected CSP: %q", csp)
	}
	if !strings.Contains(rec.Body.String(), "<main>") {
		t.Fatalf("missing <main> in rendered HTML")
	}

	sreq := httptest.NewRequest(http.MethodGet, "/api/v1/entity/status", nil)
	srec := httptest.NewRecorder()
	h.ServeHTTP(srec, sreq)
	if srec.Code != http.StatusOK {
		t.Fatalf("GET /api/v1/entity/status = %d, want 200", srec.Code)
	}
	var payload map[string]any
	if err := json.Unmarshal(srec.Body.Bytes(), &payload); err != nil {
		t.Fatalf("invalid status json: %v", err)
	}
	if payload["ok"] != true {
		t.Fatalf("expected ok=true, got %v", payload)
	}
}
`;
