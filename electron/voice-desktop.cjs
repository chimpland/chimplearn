const path = require("node:path");
const fs = require("node:fs");
const { trustedSender } = require("./chatgpt-ipc.cjs");

exports.configureProfile = function (app) {
	// Keep the existing sessions and model configuration.
	const profile = path.join(app.getPath("appData"), "LearnHarness Voice");
	fs.mkdirSync(profile, { recursive: true });
	app.setPath("userData", profile);
	app.setPath("sessionData", profile);
};

exports.registerNotebook = function ({ app, ipcMain, BrowserWindow, trustedAppWindows, url }) {
	const values = require("./voice-values.cjs").voiceValues(app.getPath("userData"));
	ipcMain.handle("lh:voice:values", (event, scope, rows) => {
		if (!trustedAppWindows.has(BrowserWindow.fromWebContents(event.sender)) || !trustedSender(event, new URL(url).origin, BrowserWindow)) return null;
		return values(scope, rows);
	});
	const trusted = event => trustedAppWindows.has(BrowserWindow.fromWebContents(event.sender))
		&& trustedSender(event, new URL(url).origin, BrowserWindow);
	const progress = require("./study-progress.cjs").studyProgress(app.getPath("userData"));
	ipcMain.handle("lh:study:progress", (event, update) => trusted(event) ? progress(update) : null);
	const closePage = require("./study-page.cjs").registerStudyPage({
		ipcMain, trusted, binary: path.join(process.resourcesPath, "StudyPage"),
	});
	app.on("before-quit", closePage);
	const closeSpeech = require("./voice-speech.cjs").registerVoiceSpeech({
		ipcMain, trusted,
		binary: path.join(process.resourcesPath, "VoiceTranscriber"),
	});
	app.on("before-quit", closeSpeech);
};
