/**
 * HTML/CSS views and Go HTTP test template for Laravel Go SSR exporter (ADR 0075, Phases 2–3).
 */

export const LAYOUT_HTML = `{{ define "layout" }}<!doctype html>
<html lang="{{ .Site.Locale }}">
<head>
  <meta charset="utf-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1" />
  <title>{{ .PageTitle }}</title>
  <link rel="stylesheet" href="/static/app.css" />
  <link rel="stylesheet" href="/static/theme.css" />
</head>
<body>
  {{ if .Site.Navigation }}
  <header><nav aria-label="Primary">{{ range .Site.Navigation }}<a href="{{ .Path }}">{{ .Label }}</a>{{ end }}</nav></header>
  {{ end }}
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
{{ range .Site.Forms }}
<section id="{{ .ID }}" data-mutation="lead-form-simple" class="section">
  <form method="POST" action="{{ .Endpoint }}" class="lead-form">
    {{ range .Fields }}
    <label>
      <span>{{ .Label }}</span>
      {{ if eq .InputType "textarea" }}
      <textarea name="{{ .Name }}"{{ if .Required }} required{{ end }}></textarea>
      {{ else }}
      <input name="{{ .Name }}" type="{{ .InputType }}"{{ if .Required }} required{{ end }} />
      {{ end }}
    </label>
    {{ end }}
    {{ if .HoneypotField }}<input name="{{ .HoneypotField }}" type="text" tabindex="-1" autocomplete="off" hidden />{{ end }}
    <button type="submit">{{ .SubmitLabel }}</button>
  </form>
</section>
{{ end }}
{{ end }}{{ template "layout" . }}
`;

export const APP_CSS = `*, *::before, *::after { box-sizing: border-box; }
body { margin: 0; font-family: system-ui, -apple-system, sans-serif; color: var(--foreground, #111); background: var(--background, #fff); line-height: 1.5; }
header nav { max-width: 72rem; margin: 0 auto; padding: 1rem; display: flex; gap: 1rem; border-bottom: 1px solid var(--border, #e5e7eb); }
main { max-width: 72rem; margin: 0 auto; padding: 2rem 1rem; }
.section { padding: 2rem 0; border-bottom: 1px solid var(--border, #e5e7eb); }
.grid { display: grid; gap: 1rem; grid-template-columns: repeat(auto-fit, minmax(15rem, 1fr)); margin-top: 1rem; }
.card { padding: 1rem; border: 1px solid var(--border, #e5e7eb); border-radius: 0.5rem; }
.lead-form { display: grid; gap: 0.75rem; max-width: 32rem; }
.lead-form label { display: grid; gap: 0.25rem; }
.price { font-weight: 600; }
img { max-width: 100%; height: auto; border-radius: 0.375rem; }
`;

export const WEB_TEST_GO = `package web

import (
	"encoding/json"
	"net/http"
	"net/http/httptest"
	"net/url"
	"strings"
	"testing"
)

func TestHomeRoutesAndContactForm(t *testing.T) {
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
	if !strings.Contains(csp, "img-src 'self' data:") || !strings.Contains(csp, "style-src 'self'") || !strings.Contains(csp, "form-action 'self'") {
		t.Fatalf("unexpected CSP: %q", csp)
	}

	sreq := httptest.NewRequest(http.MethodGet, "/api/v1/entity/status", nil)
	srec := httptest.NewRecorder()
	h.ServeHTTP(srec, sreq)
	if srec.Code != http.StatusOK {
		t.Fatalf("GET /api/v1/entity/status = %d, want 200", srec.Code)
	}
	var payload map[string]any
	if err := json.Unmarshal(srec.Body.Bytes(), &payload); err != nil || payload["ok"] != true {
		t.Fatalf("invalid status payload: %v", payload)
	}

	miss := httptest.NewRecorder()
	h.ServeHTTP(miss, httptest.NewRequest(http.MethodGet, "/does-not-exist", nil))
	if miss.Code != http.StatusNotFound {
		t.Fatalf("GET /does-not-exist status = %d, want 404", miss.Code)
	}

	raw, _ := assetsFS.ReadFile("assets/site.json")
	var site SiteDoc
	_ = json.Unmarshal(raw, &site)
	for _, rt := range site.Routes {
		rr := httptest.NewRecorder()
		h.ServeHTTP(rr, httptest.NewRequest(http.MethodGet, rt.Path, nil))
		if rr.Code != http.StatusOK {
			t.Fatalf("GET %s status = %d, want 200", rt.Path, rr.Code)
		}
	}
	for _, f := range site.Forms {
		bad := httptest.NewRecorder()
		h.ServeHTTP(bad, httptest.NewRequest(http.MethodPost, f.Endpoint, strings.NewReader("")))
		if bad.Code != http.StatusUnprocessableEntity {
			t.Fatalf("POST %s empty status = %d, want 422", f.Endpoint, bad.Code)
		}
		vals := url.Values{}
		for _, fld := range f.Fields {
			if fld.InputType == "email" {
				vals.Set(fld.Name, "buyer@example.com")
			} else {
				vals.Set(fld.Name, "Sample Value")
			}
		}
		okReq := httptest.NewRequest(http.MethodPost, f.Endpoint, strings.NewReader(vals.Encode()))
		okReq.Header.Set("Content-Type", "application/x-www-form-urlencoded")
		okRec := httptest.NewRecorder()
		h.ServeHTTP(okRec, okReq)
		if okRec.Code != http.StatusCreated || !strings.Contains(okRec.Body.String(), f.SuccessMessage) {
			t.Fatalf("POST %s valid status = %d body=%q", f.Endpoint, okRec.Code, okRec.Body.String())
		}
	}
}
`;
