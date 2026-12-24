import assert from "node:assert/strict";
import { test } from "node:test";
import { readFileSync } from "node:fs";
import {
	previewLinkRoute,
	previewRouteFromSearch,
	previewRouteView,
	previewSearchForRoute,
	routesOfShownPage,
	storedPreviewRoutePages
} from "../../apps/chat-web/src/lib/browser/preview-site-nav.ts";

const page = (id: string, slug: string, title = slug) => ({
	version: 2,
	id,
	slug,
	title,
	locale: "ru",
	blocks: [{ id: "hero-" + slug, item: "hero-simple", props: { title } }]
});

// The restaurant project as saved on the desktop: the contact page is kept under "/" as well as under "/contact".
const project = {
	ext: {
		pages: {
			"/": page("page-contact", "contact", "Контакты"),
			"/menu": page("page-menu", "menu", "Меню"),
			"/about": page("page-about", "about", "О нас"),
			"/blog": page("page-blog", "blog", "Блог"),
			"/contact": page("page-contact", "contact", "Контакты"),
			"/blog/:slug": page("page-blog-slug", "blog-slug"),
			"/blog/maslenitsa-2026": page("page-blog-maslenitsa-2026", "blog-maslenitsa-2026", "Встречаем Масленицу в Берёзке")
		},
		entity: {
			siteGraph: {
				routes: ["/", "/menu", "/about", "/blog", "/contact", "/blog/:slug", "/blog/maslenitsa-2026"].map((path) => ({ path }))
			}
		}
	}
};

test("site menu links are internal routes; hash, external, mail and new-tab links are left alone", () => {
	const origin = "http://wails.localhost";
	const link = (href: string, extra: Record<string, unknown> = {}) => previewLinkRoute({ href, ...extra }, origin);
	assert.equal(link("/"), "/");
	assert.equal(link("/menu"), "/menu");
	assert.equal(link("/about/"), "/about");
	assert.equal(link("/blog/maslenitsa-2026"), "/blog/maslenitsa-2026");
	assert.equal(link("/contact?x=1#form"), "/contact");
	assert.equal(link("http://wails.localhost/menu"), "/menu");
	assert.equal(link("#top"), null);
	assert.equal(link("https://example.com/menu"), null);
	assert.equal(link("mailto:a@b.c"), null);
	assert.equal(link("tel:+7000"), null);
	assert.equal(link("/menu", { target: "_blank" }), null);
	assert.equal(link("/menu", { download: true }), null);
	assert.equal(link("/runtime/v1/status"), null);
	assert.equal(previewLinkRoute({ href: "/builder/menu" }, origin, "/builder"), "/menu");
});

test("the chosen route lives in the route query of the same preview address", () => {
	assert.equal(previewRouteFromSearch("?preview&session=s1"), null);
	assert.equal(previewRouteFromSearch("?preview=&session=s1&route=%2Fmenu"), "/menu");
	assert.equal(previewRouteFromSearch("?preview=&session=s1&route=%2F"), "/");
	const next = previewSearchForRoute("?preview&session=s1", "/menu");
	const params = new URLSearchParams(next);
	assert.ok(params.has("preview"), "a reload stays a preview address for the [...path] route");
	assert.equal(params.get("session"), "s1");
	assert.equal(previewRouteFromSearch(next), "/menu");
});

test("each menu route shows its saved page; the opened page stays on its own route", () => {
	const stored = storedPreviewRoutePages(project);
	const article = stored["/blog/maslenitsa-2026"]!;
	assert.deepEqual(routesOfShownPage(article, stored), ["/blog/maslenitsa-2026"]);

	const opened = previewRouteView(null, article, project);
	assert.equal(opened.kind, "page");
	assert.equal(opened.kind === "page" && opened.page.title, "Встречаем Масленицу в Берёзке");

	for (const [route, title] of [["/", "Контакты"], ["/menu", "Меню"], ["/about", "О нас"], ["/blog", "Блог"], ["/contact", "Контакты"]]) {
		const view = previewRouteView(route!, article, project);
		assert.equal(view.kind, "page", route);
		assert.equal(view.kind === "page" && view.page.title, title, route);
	}
	const own = previewRouteView("/blog/maslenitsa-2026", article, project);
	assert.equal(own.kind === "page" && own.page, article);

	const dynamic = previewRouteView("/blog/unknown-post", article, project);
	assert.equal(dynamic.kind === "page" && dynamic.page.slug, "blog-slug");

	const missing = previewRouteView("/nowhere", article, project);
	assert.deepEqual(missing, { kind: "missing", route: "/nowhere" });
});

test("an unsaved proposal of the shown page stays visible on its own route", () => {
	const proposal = { ...page("page-menu", "menu", "Меню (предложение)") };
	const view = previewRouteView("/menu", proposal as never, project);
	assert.equal(view.kind === "page" && view.page.title, "Меню (предложение)");
	const other = previewRouteView("/about", proposal as never, project);
	assert.equal(other.kind === "page" && other.page.title, "О нас");
});

test("a one-page project without saved routes still shows its page on /", () => {
	const home = page("page-1", "home", "Home");
	const view = previewRouteView("/", home as never, { ext: {} });
	assert.equal(view.kind === "page" && view.page.title, "Home");
});

test("the standalone preview intercepts site links and renders the chosen route", () => {
	const view = readFileSync(new URL("../../apps/chat-web/src/app/StandalonePreview.svelte", import.meta.url), "utf8");
	assert.match(view, /addEventListener\("click", onClick, true\)/);
	assert.match(view, /previewRouteView\(/);
	assert.match(view, /readPreviewPage/);
	assert.doesNotMatch(view, /bindProject|switchActiveRoute|setCurrentPage/);
});
