/**
 * Pure helpers bridging EditorY Markdown (project.ext.editory) and Preview CreatorPage blocks (article-simple).
 * Keeps blog post previews faithful to Content Markdown without using the user prompt as a title or showing English stubs.
 */
import type { PageV2 } from "@buildytech/page-contract";

type ParsedEditoryArticle = {
	title: string;
	description: string;
	sections: Array<{ id: string; title: string; description: string }>;
};

function stripQuotes(v: string): string {
	const t = v.trim();
	if ((t.startsWith('"') && t.endsWith('"')) || (t.startsWith("'") && t.endsWith("'"))) return t.slice(1, -1).trim();
	return t;
}

function cleanMarkdownInline(line: string): string {
	return line
		.replace(/!\[([^\]]*)\]\([^)]*\)/g, "$1")
		.replace(/\[([^\]]+)\]\([^)]*\)/g, "$1")
		.replace(/[`*_~]+/g, "")
		.replace(/^>\s?/, "")
		.replace(/^[-*+]\s+/, "• ")
		.trim();
}

function clampText(text: string, max: number): string {
	const clean = text.replace(/\s+/g, " ").trim();
	if (clean.length <= max) return clean;
	return clean.slice(0, Math.max(1, max - 1)).trimEnd() + "…";
}

function routeSlugFromPath(path: string): string {
	const norm = path.trim().replace(/^\/+|\/+$/g, "");
	if (!norm) return "home";
	return norm.replace(/[^a-zA-Z0-9-]+/g, "-").replace(/^-+|-+$/g, "") || "page";
}

/** Parse YAML frontmatter + Markdown body into a title, description, and article-simple sections. */
export function parseEditoryMarkdown(markdown: string, fallbackTitle = "Article"): ParsedEditoryArticle {
	const normalized = markdown.replace(/\r\n/g, "\n").trim();
	const frontmatter: Record<string, string> = {};
	let body = normalized;
	if (normalized.startsWith("---\n")) {
		const endIdx = normalized.indexOf("\n---", 4);
		if (endIdx !== -1) {
			const fmLines = normalized.slice(4, endIdx).split("\n");
			for (const rawLine of fmLines) {
				const sep = rawLine.indexOf(":");
				if (sep <= 0) continue;
				const key = rawLine.slice(0, sep).trim().toLowerCase();
				const val = stripQuotes(rawLine.slice(sep + 1));
				if (key && val) frontmatter[key] = val;
			}
			body = normalized.slice(endIdx + 4).trim();
		}
	}

	let h1Title = "";
	const rawSections: Array<{ title: string; lines: string[] }> = [];
	let current: { title: string; lines: string[] } | null = null;
	const leadLines: string[] = [];

	for (const rawLine of body.split("\n")) {
		const trimmed = rawLine.trim();
		if (!trimmed) continue;
		const h1 = trimmed.match(/^#\s+(.+)$/);
		if (h1 && !h1Title) {
			h1Title = cleanMarkdownInline(h1[1]!);
			continue;
		}
		const heading = trimmed.match(/^#{2,6}\s+(.+)$/);
		if (heading) {
			current = { title: cleanMarkdownInline(heading[1]!), lines: [] };
			rawSections.push(current);
			continue;
		}
		const cleaned = cleanMarkdownInline(trimmed);
		if (!cleaned) continue;
		if (current) current.lines.push(cleaned);
		else leadLines.push(cleaned);
	}

	const title = clampText(frontmatter.title || frontmatter.ogtitle || h1Title || fallbackTitle || "Article", 120);
	const description = clampText(frontmatter.description || leadLines[0] || "", 400);

	const sections: Array<{ id: string; title: string; description: string }> = [];
	if (leadLines.length > (frontmatter.description ? 0 : 1)) {
		const extraLead = (frontmatter.description ? leadLines : leadLines.slice(1)).join(" ");
		if (extraLead.trim()) {
			sections.push({ id: "sec-1", title: clampText(title, 120), description: clampText(extraLead, 1200) });
		}
	}
	for (const sec of rawSections) {
		if (sections.length >= 8) break;
		const text = sec.lines.join(" ").trim();
		if (!text) continue;
		sections.push({
			id: "sec-" + (sections.length + 1),
			title: clampText(sec.title || title, 120),
			description: clampText(text, 1200)
		});
	}
	if (sections.length === 0) {
		const fallbackBody = leadLines.join(" ").trim() || description || title;
		sections.push({
			id: "sec-1",
			title: clampText(title, 120),
			description: clampText(fallbackBody, 1200)
		});
	}

	return { title, description, sections };
}

/** Extract just the human-readable title from EditorY Markdown frontmatter or first heading. */
export function extractEditoryTitle(markdown: string): string | null {
	const parsed = parseEditoryMarkdown(markdown, "");
	return parsed.title && parsed.title !== "Article" ? parsed.title : null;
}

/** Build a schema-valid PageV2 with an article-simple block from EditorY Markdown. */
export function pageFromEditoryMarkdown(routePath: string, markdown: string, fallbackTitle: string, locale = "en"): PageV2 {
	const slug = routeSlugFromPath(routePath);
	const parsed = parseEditoryMarkdown(markdown, fallbackTitle);
	return {
		version: 2,
		id: "page-" + slug,
		slug,
		title: parsed.title,
		locale,
		seo: {
			title: parsed.title,
			...(parsed.description ? { description: parsed.description } : {})
		},
		blocks: [
			{
				id: "editory-article-" + slug,
				item: "article-simple",
				variant: "column",
				props: {
					title: parsed.title,
					description: parsed.description,
					sections: parsed.sections
				}
			}
		]
	};
}

/** True when a page was auto-synthesized from EditorY Markdown (so editing Content keeps Preview synced). */
export function isEditoryArticlePage(page: PageV2 | null | undefined): boolean {
	return Boolean(page && page.blocks.length === 1 && page.blocks[0]?.id.startsWith("editory-article-") && page.blocks[0]?.item === "article-simple");
}

/** Synthesize clean EditorY Markdown from an existing route page's blocks instead of an English stub. */
export function markdownFromPage(routePath: string, page: PageV2 | null | undefined, fallbackTitle: string): string {
	const slug = routeSlugFromPath(routePath);
	const title = page?.title?.trim() || fallbackTitle;
	const desc = page?.seo?.description?.trim() || "";
	const lines = [
		"---",
		"title: " + title,
		...(desc ? ["description: " + desc] : []),
		"slug: " + slug,
		"---",
		"",
		"# " + title
	];
	if (page?.blocks?.length) {
		for (const block of page.blocks) {
			const props = block.props && typeof block.props === "object" ? block.props : {};
			const rawTitle = Reflect.get(props, "title");
			const rawDesc = Reflect.get(props, "description");
			const bTitle = typeof rawTitle === "string" ? rawTitle.trim() : "";
			const bDesc = typeof rawDesc === "string" ? rawDesc.trim() : "";
			if (bTitle && bTitle !== title) lines.push("", "## " + bTitle);
			if (bDesc) lines.push("", bDesc);
		}
	}
	return lines.join("\n") + "\n";
}

const STARTER_STUB_DESCRIPTIONS = new Set([
	"send a message, request a quote, or schedule a conversation with our team.",
	"our story, craft, and the principles behind everything we build.",
	"guides, product notes, and field stories published from our cms collections.",
	"guides, stories, and updates published from our cms.",
	"explore our latest offerings, pricing, and featured packages."
]);

/** True when EditorY Markdown has real user/agent content rather than an empty or legacy placeholder stub. */
export function hasMeaningfulEditoryMarkdown(markdown: string | null | undefined): markdown is string {
	if (typeof markdown !== "string") return false;
	const trimmed = markdown.trim();
	if (!trimmed) return false;
	if (/Write structured copy, quotes, and figures for .+ with EditorY/i.test(trimmed)) return false;
	return true;
}

/** True when a stored route page is an auto-generated starter/legacy stub that should be replaced by real EditorY content. */
export function isStarterStubPage(page: PageV2 | null | undefined): boolean {
	if (!page || page.blocks.length !== 1) return false;
	const block = page.blocks[0];
	if (!block || block.item !== "hero-simple" || !block.id.startsWith("hero-")) return false;
	const props = block.props && typeof block.props === "object" ? block.props : {};
	const desc = typeof Reflect.get(props, "description") === "string" ? String(Reflect.get(props, "description")).trim() : "";
	const title = typeof Reflect.get(props, "title") === "string" ? String(Reflect.get(props, "title")).trim() : "";
	const badge = typeof Reflect.get(props, "badge") === "string" ? String(Reflect.get(props, "badge")).trim() : "";
	if (/^Editable .+ page ready for UI8Kit sections and rich EditorY content\.?$/i.test(desc)) return true;
	if (STARTER_STUB_DESCRIPTIONS.has(desc.toLowerCase())) return true;
	if (!desc || desc === title || desc === badge) return true;
	return false;
}

/** EditorY Markdown stored for a route in project.ext.editory (`pages[route]`, or the legacy `markdown` on "/"). */
export function editoryMarkdownForRoute(rawEditory: unknown, activeRoute: string): string | null {
	if (!rawEditory || typeof rawEditory !== "object" || Array.isArray(rawEditory)) return null;
	const pages: unknown = Reflect.get(rawEditory, "pages");
	if (pages && typeof pages === "object" && !Array.isArray(pages)) {
		const md: unknown = Reflect.get(pages, activeRoute);
		if (typeof md === "string") return md;
	}
	const legacy: unknown = Reflect.get(rawEditory, "markdown");
	if (activeRoute === "/" && typeof legacy === "string") return legacy;
	return null;
}

/** `<input type>` for a contact form field; a textarea is rendered separately, anything unknown falls back to text. */
export function previewInputType(inputType: string): "text" | "email" | "tel" {
	return inputType === "email" || inputType === "tel" ? inputType : "text";
}

type PreviewContactForm = {
	endpoint: string;
	submitLabel: string;
	successMessage: string;
	fields: ReadonlyArray<{ name: string; label: string; inputType: string; required?: boolean }>;
};

const CONTACT_ROUTES = new Set(["/contact", "/contacts", "/contact-us", "/feedback"]);
const CONTACT_SLUGS = new Set(["contact", "contacts", "contact-us", "feedback", "kontakty"]);

/**
 * True when the displayed page itself is a contact page although the active route is not a contact route.
 * Older saved projects can keep the contact page as the project's current page under "/" (for example the
 * restaurant project opens on "/" while showing the contact page), so the route alone misses it.
 * Only the home route is considered, so other routes never pick up a stale contact document.
 */
function isContactPageDocument(activeRoute: string, page: PageV2 | null | undefined): boolean {
	if (!page) return false;
	const normRoute = activeRoute.trim().replace(/\/+$/, "") || "/";
	if (normRoute !== "/") return false;
	const slug = typeof page.slug === "string" ? page.slug.trim().toLowerCase() : "";
	return CONTACT_SLUGS.has(slug);
}

/** Index of the first footer block: the preview contact form is placed before the footer, inside the page content. */
export function contactFormInsertIndex(blocks: ReadonlyArray<{ item?: string }>): number {
	const index = blocks.findIndex((block) => typeof block.item === "string" && block.item.startsWith("footer"));
	return index === -1 ? blocks.length : index;
}

function isRussianPage(page: PageV2 | null | undefined): boolean {
	if (page?.locale?.toLowerCase().startsWith("ru")) return true;
	const sample = [page?.title ?? "", ...(page?.blocks ?? []).map((b) => JSON.stringify(b.props ?? {}))].join(" ");
	return /[\u0400-\u04FF]/.test(sample);
}

/** Resolve the contact form to render in Preview: uses ext.mutations.contactForm when present, or a clean fallback on /contact. */
export function resolvePreviewContactForm(
	activeRoute: string,
	ext: { mutations?: { contactForm?: PreviewContactForm } } | null | undefined,
	page: PageV2 | null | undefined
): PreviewContactForm | null {
	const normRoute = activeRoute.trim().replace(/\/+$/, "") || "/";
	const configured = ext?.mutations?.contactForm;
	if (configured && Array.isArray(configured.fields) && configured.fields.length > 0) {
		const endpoint = (configured.endpoint || "/contact").trim().replace(/\/+$/, "") || "/";
		if (normRoute === endpoint || CONTACT_ROUTES.has(normRoute) || isContactPageDocument(normRoute, page)) return configured;
	}
	if (!CONTACT_ROUTES.has(normRoute) && !isContactPageDocument(normRoute, page)) return null;
	if (isRussianPage(page)) {
		return {
			endpoint: "/contact",
			submitLabel: "Отправить",
			successMessage: "Сообщение отправлено (демо в предпросмотре).",
			fields: [
				{ name: "name", label: "Имя", inputType: "text", required: true },
				{ name: "email", label: "Email", inputType: "email", required: true },
				{ name: "message", label: "Сообщение", inputType: "textarea", required: true }
			]
		};
	}
	return {
		endpoint: "/contact",
		submitLabel: "Send message",
		successMessage: "Message received (preview mode).",
		fields: [
			{ name: "name", label: "Name", inputType: "text", required: true },
			{ name: "email", label: "Email", inputType: "email", required: true },
			{ name: "message", label: "Message", inputType: "textarea", required: true }
		]
	};
}
