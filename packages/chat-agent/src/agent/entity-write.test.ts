import { describe, it } from "node:test";
import assert from "node:assert/strict";
import "@buildytech/builder-core/props-gate";
import { emptyPage } from "@buildytech/builder-core";
import { applyEditoryWrite, applyEntityWrite, applySitePagesWrite, buildStarterCmsExtension } from "./entity-write.ts";
import { runWriteTool } from "./turn.ts";

describe("entity-write normalization and multi-page write_page", () => {
	it("normalizes href/url aliases, concrete detail routes, and missing fields on siteGraph", () => {
		const current = buildStarterCmsExtension("Studio");
		const res = applyEntityWrite(current, {
			siteGraph: {
				routes: [
					{ href: "/", title: "Home" },
					{ url: "about", label: "About" },
					{ path: "/posts", title: "Blog", kind: "collection-list", collection: "posts" },
					{ path: "/posts/first-post", title: "First Post", kind: "collection-detail", collection: "posts" },
					{ path: "/contact", title: "Contact" }
				],
				navigation: [
					{ label: "Home", href: "/" },
					{ label: "About", url: "/about" },
					{ title: "Blog", to: "posts" },
					{ label: "Contact" }
				]
			}
		});
		assert.equal(res.ok, true);
		if (res.ok) {
			assert.deepEqual(res.entity?.siteGraph?.navigation[0], { label: "Home", path: "/" });
			assert.deepEqual(res.entity?.siteGraph?.navigation[3], { label: "Contact", path: "/contact" });
			assert.equal(res.entity?.siteGraph?.routes[3]?.kind, "static");
		}
	});

	it("drops an unresolvable localized navigation item instead of failing the write (write_stuck)", () => {
		const current = buildStarterCmsExtension("Studio");
		const routes = [{ path: "/", pageSlug: "home", title: "Home", kind: "static" }, { path: "/contact", pageSlug: "contact", title: "Contact", kind: "static" }];
		const res = applyEntityWrite(current, { siteGraph: { routes, navigation: [{ label: "Home", path: "/" }, { label: "Contact", path: "/contact" }, { label: "Ghost Section" }, { label: "Unknown" }] } });
		assert.equal(res.ok, true);
		if (res.ok) assert.equal(res.entity?.siteGraph?.navigation.length, 2);
	});

	it("still fails closed on a route without a path", () => {
		const res = applyEntityWrite(buildStarterCmsExtension("Studio"), { siteGraph: { routes: [{ title: "Orphan", kind: "static" }], navigation: [] } });
		assert.equal(res.ok, false);
	});

	it("validates multi-page sitePages and 3 blog posts in editory via runWriteTool", () => {
		const base = emptyPage({ title: "Studio", locale: "en", id: "page-home" });
		const entity = buildStarterCmsExtension("Studio");
		const res = runWriteTool(
			{ brief: "Fill all sections and write 3 blog posts", mode: "build", page: base, expectedRevision: 0, entity, activeRoute: "/" },
			base,
			{
				sitePages: {
					"/about": { version: 2, title: "About", slug: "about", locale: "en", blocks: [{ item: "hero-simple", props: { title: "About Studio", description: "Crafted digital products." } }] },
					"/contact": { version: 2, title: "Contact", slug: "contact", locale: "en", blocks: [{ item: "hero-simple", props: { title: "Contact Studio", description: "Reach out anytime." } }] }
				},
				editory: {
					"/posts/post-one": "---\ntitle: Post One\nslug: post-one\n---\n\n## Post One\n\nBody one.",
					"/posts/post-two": "---\ntitle: Post Two\nslug: post-two\n---\n\n## Post Two\n\nBody two.",
					"/posts/post-three": "---\ntitle: Post Three\nslug: post-three\n---\n\n## Post Three\n\nBody three."
				}
			}
		);
		assert.equal(res.ok, true);
		if (res.ok) {
			assert.deepEqual(Object.keys(res.proposal.sitePages ?? {}), ["/about", "/contact"]);
			assert.deepEqual(Object.keys(res.proposal.editory ?? {}), ["/posts/post-one", "/posts/post-two", "/posts/post-three"]);
		}
	});

	it("rejects empty editory markdown and invalid sitePages cleanly", () => {
		assert.equal(applyEditoryWrite({ "/posts/a": "   " }).ok, false);
		assert.equal(applySitePagesWrite("not-an-object").ok, false);
	});
});
