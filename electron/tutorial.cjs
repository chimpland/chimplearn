"use strict";

const fs = require("node:fs");
const path = require("node:path");

// The local server's port changes on every launch. A browser-origin flag
// would keep showing the lesson. Keep one empty marker per desktop profile.
function registerTutorial({ ipcMain, trusted, directory }) {
	const marker = path.join(directory, "sample-lesson-seen");
	let seen = fs.existsSync(marker);
	ipcMain.handle("lh:tutorial", (event, action) => {
		if (!trusted(event)) return false;
		if (action === "pending") return !seen;
		if (action !== "seen" || seen) return false;
		seen = true;
		try {
			fs.writeFileSync(marker, "", { flag: "wx", mode: 0o600 });
			return true;
		} catch {
			// A read-only profile can still finish this launch normally.
			return false;
		}
	});
}

module.exports = { registerTutorial };
