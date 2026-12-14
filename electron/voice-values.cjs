"use strict";
const { createHash } = require("node:crypto");
const fs = require("node:fs");
const path = require("node:path");

// A desktop window's localhost origin changes on every launch. Keep only
// evaluated definitions, scoped to a page, out of the raw dictation stream.
const valid = rows => Array.isArray(rows) && rows.length <= 64 && rows.every(row =>
	typeof row === "string" && row.length <= 240 && /^\$[^$\r\n=]+ = [^$\r\n=]+\$$/.test(row));

function voiceValues(profile) {
	const file = path.join(profile, "notebook-values.json");
	let pages = new Map();
	try {
		const parsed = JSON.parse(fs.readFileSync(file, "utf8"));
		if (Array.isArray(parsed)) {
			pages = new Map(parsed.slice(-48).filter(row => Array.isArray(row) && /^[a-f0-9]{64}$/.test(row[0]) && valid(row[1])));
		}
	} catch { /* First launch or a damaged value list. */ }
	return (scope, rows) => {
		if (typeof scope !== "string" || !scope || scope.length > 2048) return null;
		const id = createHash("sha256").update(scope).digest("hex");
		if (rows === undefined) return pages.get(id) ?? [];
		if (!valid(rows)) return null;
		const next = new Map(pages);
		next.delete(id);
		if (rows.length) next.set(id, rows);
		if (next.size > 48) next.delete(next.keys().next().value);
		try {
			fs.writeFileSync(file + ".tmp", JSON.stringify([...next]), { mode: 0o600 });
			fs.renameSync(file + ".tmp", file);
			pages = next;
			return rows;
		} catch { return null; }
	};
}

module.exports = { voiceValues };
