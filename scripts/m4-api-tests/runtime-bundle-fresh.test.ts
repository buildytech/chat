/**
 * The committed Vercel runtime bundles (api/runtime/v1/*.ts, `npm run bundle:runtime`) carry the current chat-agent write
 * gate: the Site Graph normalizer and the multi-page write_page fields. A stale bundle served an old gate in production.
 */
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

for (const name of ["run", "status", "design", "media"]) {
	test(`api/runtime/v1/${name}.ts bundles the current Site Graph normalizer and sitePages / editory writes`, () => {
		const text = readFileSync(new URL(`../../api/runtime/v1/${name}.ts`, import.meta.url), "utf8");
		for (const marker of ["normalizeSiteGraphInPlace", "applySitePagesWrite", "applyEditoryWrite"]) {
			assert.ok(text.includes(marker), `${name}.ts is stale: missing ${marker} (run npm run bundle:runtime)`);
		}
	});
}
