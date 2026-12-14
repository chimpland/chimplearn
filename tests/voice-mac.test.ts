import { test } from "node:test";
import assert from "node:assert/strict";
import { createRequire } from "node:module";
import { EventEmitter } from "node:events";
import { PassThrough } from "node:stream";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

const { registerVoiceSpeech } = createRequire(import.meta.url)("../electron/voice-speech.cjs");

test("Mac bridge keeps audio and replies scoped to the trusted, current recording", () => {
	const ipcMain = new EventEmitter();
	const events: unknown[][] = [];
	const sender = Object.assign(new EventEmitter(), {
		isDestroyed: () => false,
		send: (...args: unknown[]) => events.push(args),
	});
	const request = (id: string, action: string, value?: unknown) => ipcMain.emit("lh:voice", { sender }, id, action, value);
	let launches = 0, kills = 0;
	const makeChild = () => Object.assign(new EventEmitter(), {
		stdin: new PassThrough(), stdout: new PassThrough(), exitCode: null, kill: () => kills++,
	});
	let child = makeChild();
	const close = registerVoiceSpeech({
		ipcMain, binary: "bundled", trusted: (e: { sender: unknown }) => e.sender === sender,
		launch: (binary: string, args: string[]) => {
			assert.equal(binary, "bundled");
			assert.deepEqual(args, ["en"]);
			launches++;
			return child = makeChild();
		},
	});
	ipcMain.emit("lh:voice", { sender: new EventEmitter() }, "a", "start", "en");
	request("a", "start", "../../other");
	assert.equal(launches, 0);
	request("a", "start", "en");
	request("a", "audio", new Uint8Array(100));
	request("a", "audio", new Int16Array(4097));
	request("b", "audio", new Int16Array([1]));
	assert.equal(child.stdin.readableLength, 0);
	request("a", "audio", new Int16Array([1, 2]));
	assert.equal(child.stdin.readableLength, 4);
	const old = child;
	request("b", "start", "en");
	assert.equal(kills, 1);
	old.stdout.write('{"type":"final","text":"confirm"}\n');
	child.stdout.write('{"type":"final","text":"active line"}\n');
	assert.deepEqual(events, [["lh:voice:result", "b", { type: "final", text: "active line" }]]);
	sender.emit("did-start-navigation", {}, "", false, true);
	assert.equal(kills, 2);
	request("c", "start", "en");
	request("c", "finish");
	assert.equal(child.stdin.writableEnded, true);
	child.emit("close", 0);
	assert.deepEqual(events.at(-1), ["lh:voice:result", "c", { type: "end" }]);
	close();
});

test("desktop notebook reopens only saved definitions on the same page and can forget them", () => {
	const profile = mkdtempSync(join(tmpdir(), "chimplearn-notebook-"));
	const { voiceValues } = createRequire(import.meta.url)("../electron/voice-values.cjs");
	const page = JSON.stringify(["kinematics", "block"]);
	const row = ["$d_1 = 160\\,\\text{m}$"];
	try {
		const values = voiceValues(profile);
		assert.deepEqual(values(page), []);
		assert.deepEqual(values(page, row), row);
		assert.equal(values(page, ["I thought about this."]), null);
		assert.equal(values(page, Array(65).fill(row[0])), null);
		const loaded = voiceValues(profile);
		assert.deepEqual(loaded(page), row);
		assert.deepEqual(loaded("home"), []);
		assert.deepEqual(loaded(JSON.stringify(["kinematics", "cart"])), []);
		loaded(page, []);
		assert.deepEqual(voiceValues(profile)(page), []);
		for (let i = 0; i < 50; i++) loaded(String(i), row);
		assert.deepEqual(voiceValues(profile)("1"), []);
		assert.deepEqual(voiceValues(profile)("2"), row);
	} finally { rmSync(profile, { recursive: true, force: true }); }
});
