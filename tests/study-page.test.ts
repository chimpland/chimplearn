import { test } from "node:test";
import assert from "node:assert/strict";
import { createRequire } from "node:module";
import { EventEmitter } from "node:events";
import { PassThrough, Writable } from "node:stream";

const { registerStudyPage, CHANNEL, MAX_IMAGE_BYTES } = createRequire(import.meta.url)(
	"../electron/study-page.cjs",
);

const TEST_BINARY = "/Applications/Chimplearn.app/Contents/Resources/StudyPage";

type Handler = (event: unknown, bytes: unknown) => Promise<unknown>;

function makeIpcMain() {
	const handlers = new Map<string, Handler>();
	const removed: string[] = [];
	return {
		handlers,
		removed,
		handle(channel: string, fn: Handler) {
			handlers.set(channel, fn);
		},
		removeHandler(channel: string) {
			removed.push(channel);
			handlers.delete(channel);
		},
		invoke(channel: string, event: unknown, bytes: unknown) {
			const fn = handlers.get(channel);
			if (!fn) throw new Error(`No handler for ${channel}`);
			return fn(event, bytes);
		},
	};
}

function makeWebContents(destroyed = false) {
	let isDead = destroyed;
	const emitter = new EventEmitter();
	return Object.assign(emitter, {
		isDestroyed: () => isDead,
		markDestroyed() {
			isDead = true;
			emitter.emit("destroyed");
		},
	});
}

function makeFakeChild() {
	const emitter = new EventEmitter();
	const stdinChunks: Buffer[] = [];
	const stdin = new Writable({
		write(chunk, _encoding, callback) {
			stdinChunks.push(Buffer.isBuffer(chunk) ? Buffer.from(chunk) : Buffer.from(chunk));
			callback();
		},
	});
	const stdout = new PassThrough();
	const child = Object.assign(emitter, {
		stdin,
		stdout,
		exitCode: null as number | null,
		signalCode: null as string | null,
		kills: 0,
		getWrittenBytes() {
			return Buffer.concat(stdinChunks);
		},
		kill() {
			child.kills += 1;
			child.signalCode = "SIGTERM";
		},
	});
	return child;
}

function mustAt<T>(items: T[], index: number): T {
	const value = items[index];
	assert.ok(value !== undefined, `Expected item at index ${index}`);
	return value;
}

test("registerStudyPage validates required options and absolute binary path", () => {
	const ipcMain = makeIpcMain();
	const trusted = () => true;

	assert.throws(() => registerStudyPage(), TypeError);
	assert.throws(() => registerStudyPage({ ipcMain, trusted, binary: "" }), TypeError);
	assert.throws(() => registerStudyPage({ ipcMain, trusted, binary: "StudyPage" }), TypeError);
	assert.throws(() => registerStudyPage({ ipcMain, trusted, binary: "./dist/StudyPage" }), TypeError);
	assert.throws(() => registerStudyPage({ ipcMain, trusted, binary: "../StudyPage" }), TypeError);
	assert.throws(() => registerStudyPage({ ipcMain, trusted, binary: "/tmp/Study\0Page" }), TypeError);
	assert.throws(() => registerStudyPage({ ipcMain, trusted: null, binary: TEST_BINARY }), TypeError);
	assert.throws(() => registerStudyPage({ ipcMain: {}, trusted, binary: TEST_BINARY }), TypeError);
	assert.throws(() => registerStudyPage({ ipcMain, trusted, binary: TEST_BINARY, timeoutMs: 0 }), TypeError);

	const dispose = registerStudyPage({ ipcMain, trusted, binary: TEST_BINARY });
	assert.equal(ipcMain.handlers.has("lh:study:page"), true);
	assert.equal(CHANNEL, "lh:study:page");
	dispose();
	assert.equal(ipcMain.handlers.has("lh:study:page"), false);
	assert.deepEqual(ipcMain.removed, ["lh:study:page", "lh:study:cancel"]);
});

test("enforces trusted(event) === true and rejects untrusted or destroyed senders", async () => {
	const ipcMain = makeIpcMain();
	const trustedSender = makeWebContents();
	let launches = 0;

	const dispose = registerStudyPage({
		ipcMain,
		binary: TEST_BINARY,
		trusted: (event: { sender: unknown; mode?: string }) => {
			if (event.mode === "throw") throw new Error("boom");
			if (event.mode === "truthy") return 1;
			return event.sender === trustedSender;
		},
		launch: () => {
			launches += 1;
			return makeFakeChild();
		},
	});

	const sample = new Uint8Array([0x89, 0x50, 0x4e, 0x47]);

	const resUntrusted = await ipcMain.invoke(CHANNEL, { sender: makeWebContents() }, sample);
	assert.equal(typeof (resUntrusted as { error?: string }).error, "string");

	const resTruthy = await ipcMain.invoke(CHANNEL, { sender: trustedSender, mode: "truthy" }, sample);
	assert.equal(typeof (resTruthy as { error?: string }).error, "string");

	const resThrow = await ipcMain.invoke(CHANNEL, { sender: trustedSender, mode: "throw" }, sample);
	assert.equal(typeof (resThrow as { error?: string }).error, "string");

	const destroyedSender = makeWebContents(true);
	const dispose2 = registerStudyPage({
		ipcMain,
		binary: TEST_BINARY,
		trusted: () => true,
		launch: () => {
			launches += 1;
			return makeFakeChild();
		},
	});
	const resDestroyed = await ipcMain.invoke(CHANNEL, { sender: destroyedSender }, sample);
	assert.equal(typeof (resDestroyed as { error?: string }).error, "string");
	assert.equal(launches, 0);

	dispose2();
	dispose();
});

test("validates Uint8Array payload, byte bounds (max 3 MiB), and slices sub-views cleanly", async () => {
	const ipcMain = makeIpcMain();
	const sender = makeWebContents();
	const launched: Array<{
		binary: string;
		args: string[];
		options: { stdio?: unknown; shell?: boolean; env?: Record<string, string> };
		child: ReturnType<typeof makeFakeChild>;
	}> = [];

	const prevSecret = process.env.OPENAI_API_KEY;
	process.env.OPENAI_API_KEY = "sk-test-must-not-leak";

	const dispose = registerStudyPage({
		ipcMain,
		binary: TEST_BINARY,
		trusted: (e: { sender: unknown }) => e.sender === sender,
		launch: (binary: string, args: string[], options: { stdio?: unknown; shell?: boolean; env?: Record<string, string> }) => {
			const child = makeFakeChild();
			launched.push({ binary, args, options, child });
			queueMicrotask(() => {
				child.stdout.write('{"lines":["Top line","Bottom line"],"confidence":0.94}\n');
				child.stdout.end();
				child.exitCode = 0;
				child.emit("close", 0, null);
			});
			return child;
		},
	});

	try {
		const invalidInputs: unknown[] = [
			null,
			undefined,
			"png",
			[1, 2, 3],
			{},
			new ArrayBuffer(16),
			new Int16Array([1, 2, 3]),
			new Uint8ClampedArray([1, 2, 3]),
			new Uint8Array(0),
			new Uint8Array(MAX_IMAGE_BYTES + 1),
		];

		for (const bad of invalidInputs) {
			const result = await ipcMain.invoke(CHANNEL, { sender }, bad);
			assert.equal(typeof (result as { error?: string }).error, "string");
		}
		assert.equal(launched.length, 0);

		// Sub-view of a larger backing ArrayBuffer must only transmit the view's slice.
		const backing = new Uint8Array([99, 98, 1, 2, 3, 4, 97, 96]);
		const subView = backing.subarray(2, 6);
		const ok = await ipcMain.invoke(CHANNEL, { sender }, subView);
		assert.deepEqual(ok, { lines: ["Top line", "Bottom line"], confidence: 0.94 });

		assert.equal(launched.length, 1);
		const firstLaunch = mustAt(launched, 0);
		assert.equal(firstLaunch.binary, TEST_BINARY);
		assert.deepEqual(firstLaunch.args, []);
		assert.equal(firstLaunch.options.shell, false);
		assert.deepEqual(firstLaunch.options.stdio, ["pipe", "pipe", "ignore"]);
		assert.equal("OPENAI_API_KEY" in (firstLaunch.options.env ?? {}), false);
		assert.deepEqual(firstLaunch.child.getWrittenBytes(), Buffer.from([1, 2, 3, 4]));
		assert.equal(firstLaunch.child.stdin.writableEnded, true);

		// Exact 3 MiB boundary is allowed.
		const exactLimit = new Uint8Array(MAX_IMAGE_BYTES);
		const atLimit = await ipcMain.invoke(CHANNEL, { sender }, exactLimit);
		assert.deepEqual(atLimit, { lines: ["Top line", "Bottom line"], confidence: 0.94 });
		assert.equal(launched.length, 2);
		assert.equal(mustAt(launched, 1).child.getWrittenBytes().byteLength, MAX_IMAGE_BYTES);
	} finally {
		dispose();
		if (prevSecret === undefined) delete process.env.OPENAI_API_KEY;
		else process.env.OPENAI_API_KEY = prevSecret;
	}
});

test("enforces one in-flight scan per webContents while allowing independent windows", async () => {
	const ipcMain = makeIpcMain();
	const wcA = makeWebContents();
	const wcB = makeWebContents();
	const children: Array<ReturnType<typeof makeFakeChild>> = [];

	const dispose = registerStudyPage({
		ipcMain,
		binary: TEST_BINARY,
		trusted: (e: { sender: unknown }) => e.sender === wcA || e.sender === wcB,
		launch: () => {
			const child = makeFakeChild();
			children.push(child);
			return child;
		},
	});

	const sample = new Uint8Array([0xff, 0xd8, 0xff, 0xe0]);
	const pA1 = ipcMain.invoke(CHANNEL, { sender: wcA }, sample);
	const pA2 = await ipcMain.invoke(CHANNEL, { sender: wcA }, sample);
	assert.equal(typeof (pA2 as { error?: string }).error, "string");
	assert.equal(children.length, 1, "second concurrent request on same webContents must not spawn");

	const pB1 = ipcMain.invoke(CHANNEL, { sender: wcB }, sample);
	assert.equal(children.length, 2, "different webContents may scan independently");

	const childA1 = mustAt(children, 0);
	childA1.stdout.write('{"lines":["Window A"],"confidence":0.9}\n');
	childA1.exitCode = 0;
	childA1.emit("close", 0, null);

	const childB1 = mustAt(children, 1);
	childB1.stdout.write('{"lines":["Window B"],"confidence":0.85}\n');
	childB1.exitCode = 0;
	childB1.emit("close", 0, null);

	assert.deepEqual(await pA1, { lines: ["Window A"], confidence: 0.9 });
	assert.deepEqual(await pB1, { lines: ["Window B"], confidence: 0.85 });

	// After completion, wcA can start another scan and leaves no dangling listeners.
	assert.equal(wcA.listenerCount("destroyed"), 0);
	assert.equal(wcA.listenerCount("render-process-gone"), 0);
	assert.equal(wcA.listenerCount("did-start-navigation"), 0);

	const pA3 = ipcMain.invoke(CHANNEL, { sender: wcA }, sample);
	assert.equal(children.length, 3);
	const childA3 = mustAt(children, 2);
	childA3.stdout.write('{"lines":["Second scan"],"confidence":1}\n');
	childA3.exitCode = 0;
	childA3.emit("close", 0, null);
	assert.deepEqual(await pA3, { lines: ["Second scan"], confidence: 1 });

	dispose();
});

test("kills hanging child on timeout and frees the webContents slot", async () => {
	const ipcMain = makeIpcMain();
	const sender = makeWebContents();
	const children: Array<ReturnType<typeof makeFakeChild>> = [];

	const dispose = registerStudyPage({
		ipcMain,
		binary: TEST_BINARY,
		trusted: () => true,
		timeoutMs: 25,
		launch: () => {
			const child = makeFakeChild();
			children.push(child);
			return child;
		},
	});

	const sample = new Uint8Array([0x89, 0x50, 0x4e, 0x47]);
	const res = await ipcMain.invoke(CHANNEL, { sender }, sample);
	assert.match((res as { error: string }).error, /timed out/i);
	assert.equal(mustAt(children, 0).kills, 1);
	assert.equal(sender.listenerCount("destroyed"), 0);

	// Subsequent request succeeds after timeout cleanup.
	const pNext = ipcMain.invoke(CHANNEL, { sender }, sample);
	const nextChild = mustAt(children, 1);
	nextChild.stdout.write('{"lines":["Recovered"],"confidence":0.8}\n');
	nextChild.exitCode = 0;
	nextChild.emit("close", 0, null);
	assert.deepEqual(await pNext, { lines: ["Recovered"], confidence: 0.8 });

	dispose();
});

test("cancels and kills child on main-frame navigation, destroyed, render-process-gone, and dispose", async () => {
	const ipcMain = makeIpcMain();
	const children: Array<ReturnType<typeof makeFakeChild>> = [];

	const dispose = registerStudyPage({
		ipcMain,
		binary: TEST_BINARY,
		trusted: () => true,
		launch: () => {
			const child = makeFakeChild();
			children.push(child);
			return child;
		},
	});

	const sample = new Uint8Array([0x89, 0x50, 0x4e, 0x47]);

	// In-place and subframe navigations must NOT cancel; main-frame cross-document navigation MUST cancel.
	const navSender = makeWebContents();
	const pNav = ipcMain.invoke(CHANNEL, { sender: navSender }, sample);
	navSender.emit("did-start-navigation", {}, "#anchor", true, true);
	navSender.emit("did-start-navigation", {}, "https://sub.example", false, false);
	assert.equal(mustAt(children, 0).kills, 0);
	navSender.emit("did-start-navigation", {}, "https://next.example", false, true);
	const navRes = await pNav;
	assert.match((navRes as { error: string }).error, /navigation/i);
	assert.equal(mustAt(children, 0).kills, 1);
	assert.equal(navSender.listenerCount("did-start-navigation"), 0);

	// Destroyed webContents cancels and kills child.
	const destroyedSender = makeWebContents();
	const pDestroyed = ipcMain.invoke(CHANNEL, { sender: destroyedSender }, sample);
	destroyedSender.markDestroyed();
	const destroyedRes = await pDestroyed;
	assert.equal(typeof (destroyedRes as { error?: string }).error, "string");
	assert.equal(mustAt(children, 1).kills, 1);

	// render-process-gone cancels and kills child.
	const goneSender = makeWebContents();
	const pGone = ipcMain.invoke(CHANNEL, { sender: goneSender }, sample);
	goneSender.emit("render-process-gone");
	const goneRes = await pGone;
	assert.equal(typeof (goneRes as { error?: string }).error, "string");
	assert.equal(mustAt(children, 2).kills, 1);

	// Dispose kills any in-flight child, removes handler, and is idempotent.
	const disposeSender = makeWebContents();
	const pDispose = ipcMain.invoke(CHANNEL, { sender: disposeSender }, sample);
	dispose();
	dispose();
	const disposeRes = await pDispose;
	assert.equal(typeof (disposeRes as { error?: string }).error, "string");
	assert.equal(mustAt(children, 3).kills, 1);
	assert.equal(ipcMain.handlers.has(CHANNEL), false);
	assert.equal(disposeSender.listenerCount("destroyed"), 0);
});

test("handles CLI JSON errors, malformed stdout, oversized stdout, and spawn errors cleanly", async () => {
	const ipcMain = makeIpcMain();
	const sender = makeWebContents();
	let mode = "cli-error";

	const dispose = registerStudyPage({
		ipcMain,
		binary: TEST_BINARY,
		trusted: () => true,
		launch: () => {
			if (mode === "sync-throw") throw new Error("EACCES");
			const child = makeFakeChild();
			queueMicrotask(() => {
				if (mode === "cli-error") {
					child.stdin.emit("error", Object.assign(new Error("EPIPE"), { code: "EPIPE" }));
					child.stdout.write('{"error":"Unsupported image format. Expected JPEG or PNG."}\n');
					child.exitCode = 1;
					child.emit("close", 1, null);
				} else if (mode === "bad-json") {
					child.stdout.write("not json\n");
					child.exitCode = 0;
					child.emit("close", 0, null);
				} else if (mode === "bad-shape") {
					child.stdout.write('{"lines":[123],"confidence":"high"}\n');
					child.exitCode = 0;
					child.emit("close", 0, null);
				} else if (mode === "oversized-stdout") {
					child.stdout.write("x".repeat(300 * 1024));
				} else if (mode === "spawn-error") {
					child.emit("error", Object.assign(new Error("ENOENT"), { code: "ENOENT" }));
				}
			});
			return child;
		},
	});

	const sample = new Uint8Array([1, 2, 3, 4]);

	mode = "cli-error";
	assert.deepEqual(await ipcMain.invoke(CHANNEL, { sender }, sample), {
		error: "Unsupported image format. Expected JPEG or PNG.",
	});

	mode = "bad-json";
	assert.equal(typeof ((await ipcMain.invoke(CHANNEL, { sender }, sample)) as { error?: string }).error, "string");

	mode = "bad-shape";
	assert.equal(typeof ((await ipcMain.invoke(CHANNEL, { sender }, sample)) as { error?: string }).error, "string");

	mode = "oversized-stdout";
	assert.match(((await ipcMain.invoke(CHANNEL, { sender }, sample)) as { error: string }).error, /size limit/i);

	mode = "spawn-error";
	assert.equal(typeof ((await ipcMain.invoke(CHANNEL, { sender }, sample)) as { error?: string }).error, "string");

	mode = "sync-throw";
	assert.equal(typeof ((await ipcMain.invoke(CHANNEL, { sender }, sample)) as { error?: string }).error, "string");

	dispose();
});

test("stopping the camera cancels only the trusted caller’s active page job", async()=>{
	const ipcMain = makeIpcMain();
	const sender = makeWebContents();
	const child = makeFakeChild();
	const dispose = registerStudyPage({
		ipcMain, binary:TEST_BINARY, trusted: (event:{sender:unknown}) => event.sender === sender,
		launch:()=>child,
	});
	const result = ipcMain.invoke(CHANNEL,{sender},new Uint8Array([1,2]));
	assert.equal(await ipcMain.invoke("lh:study:cancel",{sender:makeWebContents()},undefined),false);
	assert.equal(child.kills,0);
	assert.equal(await ipcMain.invoke("lh:study:cancel",{sender},undefined),true);
	assert.deepEqual(await result,{error:"Page scan canceled."});
	assert.equal(child.kills,1);
	assert.equal(await ipcMain.invoke("lh:study:cancel",{sender},undefined),false);
	dispose();
});

test("Vision line confidence stays in order and mismatched or out-of-range scores fail closed",async()=>{
	const ipcMain = makeIpcMain();
	const sender = makeWebContents();
	let scores:unknown;
	const dispose = registerStudyPage({
		ipcMain, binary:TEST_BINARY, trusted:()=>true,
		launch:()=>{
			const child = makeFakeChild();
			queueMicrotask(()=>{
				child.stdout.write(JSON.stringify({lines:["top","bottom"],confidence:.75,lineConfidence:scores}));
				child.emit("close",0,null);
			});
			return child;
		},
	});
	const read = ()=>ipcMain.invoke(CHANNEL,{sender},new Uint8Array([1]));
	try {
		scores = [.55,.95];
		assert.deepEqual(await read(),{lines:["top","bottom"],confidence:.75,lineConfidence:[.55,.95]});
		for (scores of [[1], [0,1,1], [-1,1], [null,1], ["0.5",1], [1,1.1], {}]) {
			assert.match((await read() as {error:string}).error,/confidence/);
		}
		scores = undefined;
		assert.deepEqual(await read(),{lines:["top","bottom"],confidence:.75});
	} finally {
		dispose();
	}
});
