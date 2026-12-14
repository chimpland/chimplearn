"use strict";

const { spawn } = require("node:child_process");
const path = require("node:path");
const { types } = require("node:util");

const CHANNEL = "lh:study:page";
const CANCEL_CHANNEL = "lh:study:cancel";
const MAX_IMAGE_BYTES = 3 * 1024 * 1024; // 3 MiB
const MAX_STDOUT_BYTES = 256 * 1024; // 256 KiB
const MAX_LINES = 500;
const MAX_LINE_LENGTH = 4000;
const MAX_ERROR_LENGTH = 500;
const DEFAULT_TIMEOUT_MS = 25_000;

function removeListener(emitter, event, fn) {
	if (!emitter) return;
	if (typeof emitter.off === "function") emitter.off(event, fn);
	else if (typeof emitter.removeListener === "function") emitter.removeListener(event, fn);
}

function parseStudyPageOutput(rawStdout, exitCode) {
	const trimmed = rawStdout.trim();
	if (!trimmed) {
		return { error: "Could not read text from the page." };
	}

	let parsed;
	try {
		parsed = JSON.parse(trimmed);
	} catch {
		return { error: "Could not parse study page results." };
	}

	if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) {
		return { error: "Study page returned an invalid response." };
	}

	if (typeof parsed.error === "string" && parsed.error.trim().length > 0) {
		return { error: parsed.error.trim().slice(0, MAX_ERROR_LENGTH) };
	}

	if (exitCode !== 0) {
		return { error: "Could not read text from the page." };
	}

	if (
		!Array.isArray(parsed.lines)
		|| typeof parsed.confidence !== "number"
		|| !Number.isFinite(parsed.confidence)
	) {
		return { error: "Study page returned an invalid response." };
	}

	const lines = [];
	for (const line of parsed.lines) {
		if (typeof line !== "string") {
			return { error: "Study page returned an invalid response." };
		}
		if (lines.length < MAX_LINES) {
			lines.push(line.slice(0, MAX_LINE_LENGTH));
		}
	}

	const confidence = Math.min(Math.max(parsed.confidence, 0), 1);
	// Older local helpers returned just a page average. Never assign it to
	// individual lines, or shift a score onto a different observation.
	if (parsed.lineConfidence === undefined) return { lines, confidence };
	if (!Array.isArray(parsed.lineConfidence) || parsed.lineConfidence.length !== parsed.lines.length ||
		!parsed.lineConfidence.every(score => Number.isFinite(score) && score >= 0 && score <= 1)) {
		return { error: "Could not match confidence scores to the page." };
	}
	return { lines, confidence, lineConfidence: parsed.lineConfidence.slice(0, lines.length) };
}

// The renderer can send one bounded image at a time to the bundled local Vision
// binary. No downloads, no file paths, no user-controlled args, no disk storage.
function registerStudyPage({
	ipcMain,
	trusted,
	binary,
	launch = spawn,
	timeoutMs = DEFAULT_TIMEOUT_MS,
} = {}) {
	if (!ipcMain || typeof ipcMain.handle !== "function") {
		throw new TypeError("ipcMain with handle() is required.");
	}
	if (typeof trusted !== "function") {
		throw new TypeError("trusted(event) predicate is required.");
	}
	if (typeof binary !== "string" || !binary || binary.includes("\0") || !path.isAbsolute(binary)) {
		throw new TypeError("binary must be an absolute path string.");
	}
	if (typeof launch !== "function") {
		throw new TypeError("launch must be a function.");
	}
	if (typeof timeoutMs !== "number" || !Number.isFinite(timeoutMs) || timeoutMs <= 0) {
		throw new TypeError("timeoutMs must be a positive finite number.");
	}

	let disposed = false;
	const inFlight = new Map();
	let prepared = false;
	ipcMain.handle(CANCEL_CHANNEL, (event) => {
		if (disposed || !event?.sender || trusted(event) !== true) return false;
		const pending = inFlight.get(event.sender);
		pending?.cancel("Page scan canceled.");
		return !!pending;
	});

	ipcMain.handle(CHANNEL, async (event, bytes) => {
		if (disposed) {
			return { error: "Study page reader is unavailable." };
		}

		let isTrusted = false;
		try {
			isTrusted = trusted(event) === true;
		} catch {
			isTrusted = false;
		}
		const wc = event?.sender;
		if (!isTrusted || !wc) {
			return { error: "Untrusted study page request." };
		}
		if (typeof wc.isDestroyed === "function" && wc.isDestroyed()) {
			return { error: "Study page window is closed." };
		}

		if (!types.isUint8Array(bytes)) {
			return { error: "Expected image bytes as Uint8Array." };
		}
		if (bytes.byteLength === 0) {
			return { error: "Image input is empty." };
		}
		if (bytes.byteLength > MAX_IMAGE_BYTES) {
			return { error: "Image exceeds maximum size of 3 MiB." };
		}

		if (inFlight.has(wc)) {
			return { error: "A page scan is already in progress." };
		}

		const payload = Buffer.from(bytes.buffer, bytes.byteOffset, bytes.byteLength);

		return new Promise((resolve) => {
			let settled = false;
			let child = null;
			let timer = null;
			let stdoutBytes = 0;
			const stdoutChunks = [];

			const cleanup = () => {
				if (timer) {
					clearTimeout(timer);
					timer = null;
				}
				if (inFlight.get(wc) === activeRun) {
					inFlight.delete(wc);
				}
				removeListener(wc, "destroyed", onDestroyed);
				removeListener(wc, "render-process-gone", onGone);
				removeListener(wc, "did-start-navigation", onNavigate);
			};

			const killChild = () => {
				if (!child) return;
				if (child.exitCode === null && child.signalCode == null) {
					try {
						child.kill();
					} catch {
						// Process already exited.
					}
				}
			};

			const finish = (result, shouldKill = false) => {
				if (settled) return;
				settled = true;
				cleanup();
				if (shouldKill) killChild();
				resolve(result);
			};

			const onDestroyed = () => finish({ error: "Page scan canceled." }, true);
			const onGone = () => finish({ error: "Page scan canceled." }, true);
			const onNavigate = (navEvent, _url, isInPlace, isMainFrame) => {
				const mainFrame = typeof isMainFrame === "boolean"
					? isMainFrame
					: navEvent?.isMainFrame !== false;
				const inPlace = typeof isInPlace === "boolean"
					? isInPlace
					: Boolean(navEvent?.isInPlace);
				if (mainFrame && !inPlace) {
					finish({ error: "Page scan canceled due to navigation." }, true);
				}
			};

			const activeRun = {
				cancel: (message) => finish({ error: message }, true),
			};
			inFlight.set(wc, activeRun);

			if (typeof wc.once === "function") {
				wc.once("destroyed", onDestroyed);
				wc.once("render-process-gone", onGone);
			}
			if (typeof wc.on === "function") {
				wc.on("did-start-navigation", onNavigate);
			}

			try {
				child = launch(binary, [], {
					stdio: ["pipe", "pipe", "ignore"],
					shell: false,
					env: {
						HOME: process.env.HOME || "",
						TMPDIR: process.env.TMPDIR || "",
						LANG: "en_US.UTF-8",
					},
				});
			} catch {
				finish({ error: "Could not launch study page reader." }, false);
				return;
			}

			if (!child || !child.stdin || !child.stdout) {
				finish({ error: "Could not launch study page reader." }, true);
				return;
			}

			// Vision can compile its local recognition model on the first
			// page. Keep this cancelable and shorten the deadline once warm.
			const deadline = !prepared && timeoutMs === DEFAULT_TIMEOUT_MS ? 90_000 : timeoutMs;
			timer = setTimeout(() => {
				finish({ error: "Page scan timed out." }, true);
			}, deadline);

			child.once("error", () => {
				finish({ error: "Could not launch study page reader." }, false);
			});

			// Ignore EPIPE / stream errors on stdin: the native helper may exit early
			// with a JSON error after inspecting the header or rejecting input.
			child.stdin.on("error", () => {});

			child.stdout.on("data", (chunk) => {
				if (settled) return;
				const buf = Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk);
				stdoutBytes += buf.byteLength;
				if (stdoutBytes > MAX_STDOUT_BYTES) {
					finish({ error: "Study page output exceeded size limit." }, true);
					return;
				}
				stdoutChunks.push(buf);
			});

			child.stdout.on("error", () => {
				finish({ error: "Could not read study page output." }, true);
			});

			child.once("close", (code, signal) => {
				if (settled) return;
				if (signal) {
					finish({ error: "Study page reader stopped unexpectedly." }, false);
					return;
				}
				const raw = Buffer.concat(stdoutChunks).toString("utf8");
				const page = parseStudyPageOutput(raw, code);
				if (page.lines) prepared = true;
				finish(page, false);
			});

			try {
				child.stdin.end(payload);
			} catch {
				// Let close / error handler report the outcome.
			}
		});
	});

	return function dispose() {
		if (disposed) return;
		disposed = true;
		if (typeof ipcMain.removeHandler === "function") {
			ipcMain.removeHandler(CHANNEL);
			ipcMain.removeHandler(CANCEL_CHANNEL);
		}
		for (const run of [...inFlight.values()]) {
			run.cancel("Study page reader disposed.");
		}
		inFlight.clear();
	};
}

module.exports = {
	CHANNEL,
	MAX_IMAGE_BYTES,
	DEFAULT_TIMEOUT_MS,
	registerStudyPage,
};
