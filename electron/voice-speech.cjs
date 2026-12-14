"use strict";
const { spawn } = require("node:child_process");
const { createInterface } = require("node:readline");

// The renderer can stream PCM only to the bundled recognizer. No user-selected
// paths, process options, audio files or access to the app's provider keys.
function registerVoiceSpeech({ ipcMain, trusted, binary, launch = spawn }) {
	const sessions = new Map();
	ipcMain.on("lh:voice", (event, id, op, data) => {
		if (!trusted(event) || typeof id !== "string" || !/^[a-z0-9-]{1,64}$/i.test(id)) return;
		const wc = event.sender;
		const run = sessions.get(wc);
		if (op !== "start") {
			if (!run || run.id !== id) return;
			if (op === "cancel") return run.release();
			if (run.ending) return;
			if (op === "finish") {
				run.ending = true;
				run.child.stdin.end();
			} else if (op === "audio" && data instanceof Int16Array && data.length <= 4096) {
				if (run.child.stdin.writableLength > 1024 * 1024) return run.fail("Transcription fell behind. Please restart the microphone.");
				run.child.stdin.write(Buffer.from(data.buffer, data.byteOffset, data.byteLength));
			}
			return;
		}
		if (typeof data !== "string" || !/^[a-z]{2,3}(-[a-z0-9]{2,8})?$/i.test(data)) return;
		run?.release();
		const child = launch(binary, [data], {
			stdio: ["pipe", "pipe", "ignore"],
			env: { HOME: process.env.HOME, TMPDIR: process.env.TMPDIR, LANG: "en_US.UTF-8" },
		});
		const send = payload => {
			if (sessions.get(wc)?.child === child && !wc.isDestroyed()) wc.send("lh:voice:result", id, payload);
		};
		const release = () => {
			if (sessions.get(wc)?.child !== child) return;
			sessions.delete(wc);
			wc.off("destroyed", release);
			wc.off("render-process-gone", release);
			wc.off("did-start-navigation", navigate);
			if (child.exitCode === null) child.kill();
		};
		const navigate = (_event, _url, inPlace, mainFrame) => { if (mainFrame && !inPlace) release(); };
		const fail = (message) => { send({ type: "error", message }); release(); };
		const session = { id, child, release, fail, ending: false };
		sessions.set(wc, session);
		wc.once("destroyed", release);
		wc.once("render-process-gone", release);
		wc.on("did-start-navigation", navigate);
		child.once("error", () => fail("Could not launch Mac speech recognition."));
		child.stdin.on("error", () => { if (!session.ending) fail("The Mac speech stream closed."); });
		const lines = createInterface({ input: child.stdout });
		lines.on("line", line => {
			try {
				const result = JSON.parse(line);
				if (result.type === "ready") send({ type: "ready" });
				else if ((result.type === "partial" || result.type === "final") && typeof result.text === "string")
					send({ type: result.type, text: result.text.slice(0, 16000) });
				else if (result.type === "error") fail(String(result.message).slice(0, 500));
			} catch { fail("Could not read Mac speech results."); }
		});
		child.once("close", code => {
			if (code !== 0 || !session.ending) return fail("Mac transcription ended unexpectedly. Check your speech language.");
			send({ type: "end" });
			release();
		});
	});
	return () => { for (const run of sessions.values()) run.release(); };
}

module.exports = { registerVoiceSpeech };
