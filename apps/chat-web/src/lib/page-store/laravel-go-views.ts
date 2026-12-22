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
html, body { margin: 0; padding: 0; font-family: ui-sans-serif, system-ui, -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif; color: var(--foreground, #0f172a); background: var(--background, #ffffff); line-height: 1.6; -webkit-font-smoothing: antialiased; }
a { color: inherit; text-decoration: none; }
header { position: sticky; top: 0; z-index: 20; background: var(--background, #ffffff); border-bottom: 1px solid var(--border, #e2e8f0); }
header nav { max-width: 68rem; margin: 0 auto; padding: 0.85rem 1.5rem; display: flex; flex-wrap: wrap; align-items: center; gap: 0.35rem; }
header nav a { display: inline-flex; align-items: center; padding: 0.45rem 0.85rem; border-radius: 0.5rem; font-size: 0.92rem; font-weight: 500; color: var(--muted-foreground, #475569); transition: background-color 140ms ease, color 140ms ease; }
header nav a:hover { background: var(--muted, #f1f5f9); color: var(--foreground, #0f172a); }
main { max-width: 68rem; margin: 0 auto; padding: 2.5rem 1.5rem 4rem; }
.section { padding: 2.25rem 0; border-bottom: 1px solid var(--border, #e2e8f0); }
.section:last-child { border-bottom: none; }
.badge { display: inline-block; margin: 0 0 0.85rem; padding: 0.25rem 0.75rem; border-radius: 9999px; background: var(--muted, #f1f5f9); border: 1px solid var(--border, #e2e8f0); font-size: 0.78rem; font-weight: 600; letter-spacing: 0.02em; color: var(--muted-foreground, #475569); }
h2 { margin: 0 0 0.75rem; font-size: clamp(1.75rem, 3.2vw, 2.5rem); font-weight: 700; letter-spacing: -0.025em; line-height: 1.2; color: var(--foreground, #0f172a); }
h3 { margin: 0 0 0.4rem; font-size: 1.05rem; font-weight: 600; color: var(--foreground, #0f172a); }
.desc { margin: 0 0 1.5rem; max-width: 42rem; font-size: 1.02rem; color: var(--muted-foreground, #475569); }
.cta { display: inline-flex; align-items: center; justify-content: center; padding: 0.625rem 1.25rem; border-radius: 0.5rem; background: var(--primary, #0f172a); color: var(--primary-foreground, #ffffff); font-size: 0.92rem; font-weight: 600; transition: opacity 140ms ease; }
.cta:hover { opacity: 0.9; }
.grid { display: grid; gap: 1rem; grid-template-columns: repeat(auto-fit, minmax(15rem, 1fr)); margin-top: 1.25rem; }
.card { padding: 1.25rem; background: var(--card, #ffffff); border: 1px solid var(--border, #e2e8f0); border-radius: 0.75rem; box-shadow: 0 1px 2px rgba(15, 23, 42, 0.05); }
.lead-form { display: grid; gap: 1rem; max-width: 34rem; padding: 1.75rem; background: var(--muted, #f8fafc); border: 1px solid var(--border, #e2e8f0); border-radius: 0.75rem; }
.lead-form label { display: grid; gap: 0.35rem; font-size: 0.875rem; font-weight: 500; color: var(--foreground, #0f172a); }
.lead-form input, .lead-form textarea { width: 100%; padding: 0.6rem 0.75rem; border: 1px solid var(--border, #cbd5e1); border-radius: 0.5rem; background: var(--background, #ffffff); color: var(--foreground, #0f172a); font: inherit; font-size: 0.92rem; }
.lead-form textarea { min-height: 6.5rem; resize: vertical; }
.lead-form input:focus, .lead-form textarea:focus { outline: 2px solid var(--primary, #0f172a); outline-offset: 1px; border-color: var(--primary, #0f172a); }
.lead-form button[type="submit"] { justify-self: start; padding: 0.65rem 1.35rem; border: none; border-radius: 0.5rem; background: var(--primary, #0f172a); color: var(--primary-foreground, #ffffff); font: inherit; font-size: 0.92rem; font-weight: 600; cursor: pointer; transition: opacity 140ms ease; }
.lead-form button[type="submit"]:hover { opacity: 0.9; }
.price { font-weight: 600; color: var(--foreground, #0f172a); }
.meta { font-size: 0.85rem; color: var(--muted-foreground, #64748b); }
img { max-width: 100%; height: auto; border-radius: 0.5rem; }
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
