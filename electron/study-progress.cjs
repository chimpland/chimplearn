"use strict";
const fs = require("node:fs");
const path = require("node:path");
const {initialProgress, validProgress, updateProgress} = require("./study-ledger.cjs");

// The desktop origin changes each launch. Serialize per-event updates in
// main so a second window cannot replace another window's newer reviews.
function studyProgress(profile) {
	const pathName = path.join(profile, "study-progress.json");
	let current = initialProgress();
	try {
		const data = JSON.parse(fs.readFileSync(pathName, "utf8"));
		if (!validProgress(data)) throw new Error("Invalid study progress");
		current = data;
	} catch (err) {
		if (err.code !== "ENOENT") return () => null;
	}
	return event => {
		if (event === undefined) return current;
		const next = updateProgress(current, event);
		if (!next || !validProgress(next)) return null;
		if (next === current) return current;
		try {
			fs.writeFileSync(pathName + ".tmp", JSON.stringify(next), {mode:0o600});
			fs.renameSync(pathName + ".tmp", pathName);
		} catch { return null; }
		current = next;
		return current;
	};
}
module.exports = {studyProgress};
