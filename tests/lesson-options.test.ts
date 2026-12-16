import assert from "node:assert/strict";
import { test } from "node:test";
import { typstHandout } from "../components/typst-handout.ts";

test("handouts keep solutions on a separate page and escape source text", () => {
	const source = typstHandout('What is "x"?', ["", "x = 7", '")\n#pagebreak()\\']);
	const [sheet, key] = source.split("\n#pagebreak()\n");
	assert.ok(sheet && key);
	assert.doesNotMatch(sheet, /x = 7/);
	assert.match(key, /x = 7/);
	assert.ok(key.includes(String.raw`text("\")\n#pagebreak()\\")`));
});
