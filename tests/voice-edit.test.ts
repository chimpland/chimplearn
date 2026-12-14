import assert from "node:assert/strict";
import { EventEmitter } from "node:events";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { PassThrough } from "node:stream";
import { after, describe, it } from "node:test";
import type { ChildProcessWithoutNullStreams } from "node:child_process";
import {
	createAssistantMessageEventStream,
	type Api,
	type AssistantMessage,
	type Model,
	type SimpleStreamOptions,
	type TranscriptContext,
} from "@earendil-works/pi-ai";
import { getCurrentSystemPrompt, getCurrentTools } from "@earendil-works/pi-ai/utils/transcript";
import { unstable_doesMiddlewareMatch as unstable_doesProxyMatch } from "next/experimental/testing/server";

const originalAuthFile = process.env.LH_AUTH_FILE;
const originalDataDir = process.env.LH_DATA_DIR;
const originalIgnoreEnvKeys = process.env.LH_IGNORE_ENV_KEYS;

const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), "lh-voice-edit-test-"));
const authFile = path.join(tmpDir, "auth.json");
const dataDir = path.join(tmpDir, "data");
fs.writeFileSync(authFile, "{}");
fs.mkdirSync(dataDir, { recursive: true });

process.env.LH_AUTH_FILE = authFile;
process.env.LH_DATA_DIR = dataDir;
process.env.LH_IGNORE_ENV_KEYS = "1";

const {
	VOICE_EDIT_HEADER,
	VOICE_EDIT_MAX_LINES,
	VOICE_EDIT_MAX_LINE_LENGTH,
	VOICE_EDIT_MAX_OUTPUT_CHARS,
	VOICE_EDIT_MAX_REQUEST_BYTES,
	VOICE_EDIT_SYSTEM_PROMPT,
	createVoiceEditHandler,
	handleVoiceEditRequest,
	parseVoiceEditModelOutput,
} = await import("../src/server/voice-edit.ts");
const { config: proxyConfig } = await import("../proxy.ts");
const { createAntigravityStream } = await import("../src/agent/antigravity/stream.ts");
const { ANTIGRAVITY_MODELS } = await import("../src/agent/antigravity/provider.ts");
const { ANTIGRAVITY_PROVIDER } = await import("../src/agent/antigravity/constants.ts");
const { CLAUDE_CODE_PROVIDER } = await import("../src/agent/claude-code/constants.ts");
import type { PiEngine } from "../src/agent/models.ts";
import type { UserSettings } from "../src/core/settings.ts";

function restoreEnvVar(name: "LH_AUTH_FILE" | "LH_DATA_DIR" | "LH_IGNORE_ENV_KEYS", value: string | undefined) {
	if (value === undefined) delete process.env[name];
	else process.env[name] = value;
}

after(() => {
	restoreEnvVar("LH_AUTH_FILE", originalAuthFile);
	restoreEnvVar("LH_DATA_DIR", originalDataDir);
	restoreEnvVar("LH_IGNORE_ENV_KEYS", originalIgnoreEnvKeys);
	fs.rmSync(tmpDir, { recursive: true, force: true });
});

const ORIGIN = "http://127.0.0.1:3000";
const URL = `${ORIGIN}/api/voice/edit`;
const DESKTOP_SECRET = "s".repeat(64);

function makeModel(provider: string, id: string): Model<Api> {
	return {
		id,
		name: id,
		api: "openai-responses",
		provider,
		baseUrl: "https://example.invalid",
		reasoning: true,
		input: ["text"],
		cost: { input: 0, output: 0, cacheRead: 0, cacheWrite: 0 },
		contextWindow: 128_000,
		maxTokens: 8_192,
	};
}

function makeAssistantMessage(
	model: Model<Api>,
	content: AssistantMessage["content"],
	stopReason: AssistantMessage["stopReason"] = "stop",
	errorMessage?: string,
): AssistantMessage {
	return {
		role: "assistant",
		api: model.api,
		provider: model.provider,
		model: model.id,
		content,
		usage: {
			input: 10,
			output: 12,
			cacheRead: 0,
			cacheWrite: 0,
			totalTokens: 22,
			cost: { input: 0, output: 0, cacheRead: 0, cacheWrite: 0, total: 0 },
		},
		stopReason,
		...(errorMessage ? { errorMessage } : {}),
		timestamp: Date.now(),
	};
}

function makeRequest(
	body: unknown = { lines: ["two plus two equals five"], instruction: "change five to four" },
	opts: {
		method?: string;
		url?: string;
		headers?: Record<string, string | undefined>;
		rawBody?: string;
		signal?: AbortSignal;
	} = {},
): Request {
	const headers = new Headers({
		"content-type": "application/json",
		origin: ORIGIN,
		"sec-fetch-site": "same-origin",
		[VOICE_EDIT_HEADER]: "1",
	});
	for (const [key, value] of Object.entries(opts.headers ?? {})) {
		if (value === undefined) headers.delete(key);
		else headers.set(key, value);
	}
	const method = opts.method ?? "POST";
	const payload = opts.rawBody !== undefined ? opts.rawBody : JSON.stringify(body);
	return new Request(opts.url ?? URL, {
		method,
		headers,
		...(method === "GET" || method === "HEAD" ? {} : { body: payload }),
		signal: opts.signal,
	});
}

function strongSettings(provider = "openai", id = "gpt-5", thinkingLevel: "low" | "medium" | "high" = "medium"): UserSettings {
	return {
		version: 1,
		models: {
			strong: {
				model: { provider, id },
				thinkingLevel,
			},
		},
	};
}

function staticEngine(
	model: Model<Api>,
	text: string,
	opts: {
		level?: PiEngine["level"];
		thinking?: string;
		onCall?: (context: TranscriptContext, options?: SimpleStreamOptions) => void;
	} = {},
): PiEngine {
	return {
		model,
		level: opts.level ?? "medium",
		streamFn: (reqModel, context, options) => {
			opts.onCall?.(context, options);
			const stream = createAssistantMessageEventStream();
			const content: AssistantMessage["content"] = [];
			if (opts.thinking) content.push({ type: "thinking", thinking: opts.thinking });
			content.push({ type: "text", text });
			const message = makeAssistantMessage(reqModel, content, "stop");
			queueMicrotask(() => {
				stream.push({ type: "start", partial: makeAssistantMessage(reqModel, [], "pending") });
				if (opts.thinking) {
					stream.push({ type: "thinking_start", contentIndex: 0, partial: message });
					stream.push({ type: "thinking_delta", contentIndex: 0, delta: opts.thinking, partial: message });
					stream.push({ type: "thinking_end", contentIndex: 0, content: opts.thinking, partial: message });
				}
				const textIndex = opts.thinking ? 1 : 0;
				stream.push({ type: "text_start", contentIndex: textIndex, partial: message });
				stream.push({ type: "text_delta", contentIndex: textIndex, delta: text, partial: message });
				stream.push({ type: "text_end", contentIndex: textIndex, content: text, partial: message });
				stream.push({ type: "done", reason: "stop", message });
				stream.end();
			});
			return stream;
		},
	};
}

describe("POST /api/voice/edit authorization and HTTP guards", () => {
	it("is covered by proxy.ts API matcher", () => {
		assert.equal(unstable_doesProxyMatch({ config: proxyConfig, nextConfig: {}, url: URL }), true);
	});

	it("rejects non-POST methods, missing intent header, cross-site/missing origin, and disallowed hosts", async () => {
		let engineCalled = false;
		const handler = createVoiceEditHandler({
			env: {},
			readSettings: () => strongSettings(),
			providerKeyPresent: () => true,
			engineForSpec: () => {
				engineCalled = true;
				return staticEngine(makeModel("openai", "gpt-5"), '{"lines":["ok"]}');
			},
		});

		const wrongMethod = await handler(makeRequest(undefined, { method: "GET" }));
		assert.equal(wrongMethod.status, 405);
		assert.equal(wrongMethod.headers.get("cache-control"), "no-store");

		const missingHeader = await handler(makeRequest(undefined, { headers: { [VOICE_EDIT_HEADER]: undefined } }));
		assert.equal(missingHeader.status, 403);

		const wrongHeader = await handler(makeRequest(undefined, { headers: { [VOICE_EDIT_HEADER]: "0" } }));
		assert.equal(wrongHeader.status, 403);

		const missingOrigin = await handler(makeRequest(undefined, { headers: { origin: undefined } }));
		assert.equal(missingOrigin.status, 403);

		const crossOrigin = await handler(makeRequest(undefined, { headers: { origin: "https://evil.example" } }));
		assert.equal(crossOrigin.status, 403);

		const crossSite = await handler(makeRequest(undefined, { headers: { "sec-fetch-site": "cross-site" } }));
		assert.equal(crossSite.status, 403);

		const sameSite = await handler(makeRequest(undefined, { headers: { "sec-fetch-site": "same-site" } }));
		assert.equal(sameSite.status, 403);

		const badHost = await handler(makeRequest(undefined, { url: "http://evil.example/api/voice/edit", headers: { origin: "http://evil.example" } }));
		assert.equal(badHost.status, 403);

		const wrongContentType = await handler(makeRequest(undefined, { headers: { "content-type": "text/plain" } }));
		assert.equal(wrongContentType.status, 415);

		assert.equal(engineCalled, false);
	});

	it("enforces desktop capability in desktop mode with no auth bypass", async () => {
		const model = makeModel("openai", "gpt-5");
		const handler = createVoiceEditHandler({
			env: { LH_DESKTOP_SERVER: "1", LH_DESKTOP_API_SECRET: DESKTOP_SECRET },
			readSettings: () => strongSettings(),
			providerKeyPresent: () => true,
			engineForSpec: () => staticEngine(model, JSON.stringify({ lines: ["two plus two equals four"] })),
		});

		const missingSecret = await handler(makeRequest());
		assert.equal(missingSecret.status, 403);

		const wrongSecret = await handler(makeRequest(undefined, { headers: { "x-learnharness-desktop": "wrong" } }));
		assert.equal(wrongSecret.status, 403);

		const valid = await handler(makeRequest(undefined, { headers: { "x-learnharness-desktop": DESKTOP_SECRET } }));
		assert.equal(valid.status, 200);
		assert.deepEqual(await valid.json(), { lines: ["two plus two equals four"] });
	});
});

describe("POST /api/voice/edit request validation", () => {
	const handler = createVoiceEditHandler({
		env: {},
		readSettings: () => strongSettings(),
		providerKeyPresent: () => true,
		engineForSpec: () => {
			throw new Error("engine should not run for invalid input");
		},
	});

	it("rejects malformed, oversized, and out-of-bounds payloads", async () => {
		const malformed = await handler(makeRequest(undefined, { rawBody: "{not-json" }));
		assert.equal(malformed.status, 400);

		const nonObject = await handler(makeRequest(["a"]));
		assert.equal(nonObject.status, 400);

		const extraField = await handler(makeRequest({ lines: ["a"], instruction: "fix", chatId: "leak" }));
		assert.equal(extraField.status, 400);

		const nonArrayLines = await handler(makeRequest({ lines: "a", instruction: "fix" }));
		assert.equal(nonArrayLines.status, 400);

		const nonStringLine = await handler(makeRequest({ lines: ["ok", 42], instruction: "fix" }));
		assert.equal(nonStringLine.status, 400);

		const emptyInstruction = await handler(makeRequest({ lines: ["ok"], instruction: "   " }));
		assert.equal(emptyInstruction.status, 400);

		const tooManyLines = await handler(makeRequest({
			lines: Array.from({ length: VOICE_EDIT_MAX_LINES + 1 }, () => "x"),
			instruction: "fix",
		}));
		assert.equal(tooManyLines.status, 400);

		const lineTooLong = await handler(makeRequest({
			lines: ["a".repeat(VOICE_EDIT_MAX_LINE_LENGTH + 1)],
			instruction: "fix",
		}));
		assert.equal(lineTooLong.status, 400);

		const oversized = await handler(makeRequest(undefined, {
			rawBody: JSON.stringify({
				lines: ["a".repeat(VOICE_EDIT_MAX_REQUEST_BYTES)],
				instruction: "fix",
			}),
		}));
		assert.equal(oversized.status, 413);
	});
});

describe("POST /api/voice/edit Strong model transport and prompt discipline", () => {
	it("refuses honestly when Strong model is unconfigured or its provider key/availability is missing", async () => {
		const unconfigured = createVoiceEditHandler({
			env: {},
			readSettings: () => ({ version: 1 }),
		});
		const res1 = await unconfigured(makeRequest());
		assert.equal(res1.status, 503);
		const body1 = (await res1.json()) as { error?: string; code?: string; missing?: string[] };
		assert.equal(body1.code, "models_not_configured");
		assert.deepEqual(body1.missing, ["strong"]);
		assert.ok(body1.error);

		const missingAntigravity = createVoiceEditHandler({
			env: {},
			readSettings: () => strongSettings(ANTIGRAVITY_PROVIDER, "gemini-4-neon", "high"),
			providerKeyPresent: () => false,
		});
		const res2 = await missingAntigravity(makeRequest());
		assert.equal(res2.status, 503);
		const body2 = (await res2.json()) as { error?: string; code?: string; provider?: string };
		assert.equal(body2.code, "provider_key_missing");
		assert.equal(body2.provider, ANTIGRAVITY_PROVIDER);
		assert.match(body2.error ?? "", /Antigravity/);
	});

	it("honors configured Strong model, sends raw speech lines with no chat history or tools, and preserves unaffected raw speech + inline LaTeX", async () => {
		const model = makeModel("openai", "gpt-5");
		let capturedContext: TranscriptContext | undefined;
		let capturedOptions: SimpleStreamOptions | undefined;
		let capturedBackground: boolean | undefined;

		const handler = createVoiceEditHandler({
			env: {},
			readSettings: () => strongSettings("openai", "gpt-5", "high"),
			providerKeyPresent: (provider) => {
				assert.equal(provider, "openai");
				return true;
			},
			newSessionId: () => "ephemeral-req-id",
			engineForSpec: (spec, background) => {
				assert.deepEqual(spec, { provider: "openai", id: "gpt-5", thinkingLevel: "high" });
				capturedBackground = background;
				return staticEngine(
					model,
					JSON.stringify({
						lines: ["two plus two equals four", "the integral is $\\int x^2\\,dx$", "three times seven"],
					}),
					{
						level: "high",
						thinking: "Only apply the requested edit to line 1 and format line 2.",
						onCall: (context, options) => {
							capturedContext = context;
							capturedOptions = options;
						},
					},
				);
			},
		});

		const res = await handler(makeRequest({
			lines: ["two plus two equals five", "the integral is integral of x squared dx", "three times seven"],
			instruction: "edit my work: change five to four on line 1 and format line 2 in latex",
		}));

		assert.equal(res.status, 200);
		assert.equal(res.headers.get("cache-control"), "no-store");
		assert.deepEqual(await res.json(), {
			lines: ["two plus two equals four", "the integral is $\\int x^2\\,dx$", "three times seven"],
		});

		assert.equal(capturedBackground, false);
		assert.equal(capturedOptions?.reasoning, "high");
		assert.equal(capturedOptions?.sessionId, "ephemeral-req-id");
		assert.ok(capturedContext);
		assert.deepEqual(getCurrentTools(capturedContext.messages), []);
		const systemPrompt = getCurrentSystemPrompt(capturedContext.messages) ?? "";
		assert.equal(systemPrompt, VOICE_EDIT_SYSTEM_PROMPT);
		assert.match(systemPrompt, /Never solve the problem/i);
		assert.match(systemPrompt, /unaffected line verbatim in its original raw speech/i);
		assert.match(systemPrompt, /\$...\$/);

		const nonSystem = capturedContext.messages.filter((m) => m.role !== "system");
		assert.equal(nonSystem.length, 1);
		assert.equal(nonSystem[0]?.role, "user");
	});

	it("omits reusable sessionId for Claude Code and Antigravity, and works end-to-end over Antigravity ACP stream with fake stdio child", async () => {
		let claudeSessionId: string | undefined = "should-be-cleared";
		const claudeModel = makeModel(CLAUDE_CODE_PROVIDER, "claude-opus-4-6");
		const claudeHandler = createVoiceEditHandler({
			env: {},
			readSettings: () => strongSettings(CLAUDE_CODE_PROVIDER, "claude-opus-4-6", "medium"),
			providerKeyPresent: () => true,
			newSessionId: () => "must-not-be-sent",
			engineForSpec: () =>
				staticEngine(claudeModel, JSON.stringify({ lines: ["fixed line"] }), {
					onCall: (_ctx, opts) => {
						claudeSessionId = opts?.sessionId;
					},
				}),
		});
		const claudeRes = await claudeHandler(makeRequest({ lines: ["old line"], instruction: "replace old with fixed" }));
		assert.equal(claudeRes.status, 200);
		assert.equal(claudeSessionId, undefined);

		// Drive the real tool-free Antigravity ACP stream with an in-memory fake child process.
		const agyModel = ANTIGRAVITY_MODELS.find((m) => m.id === "gemini-4-neon")!;
		let agySessionIdOption: string | undefined = "should-be-cleared";
		let sawSetModel: string | undefined;
		let sawMcpServers: unknown;

		const fakeAgyStream = createAntigravityStream((_args, _opts) => {
			const stdin = new PassThrough();
			const stdout = new PassThrough();
			const stderr = new PassThrough();
			const child = Object.assign(new EventEmitter(), {
				stdin,
				stdout,
				stderr,
				kill: () => true,
			}) as unknown as ChildProcessWithoutNullStreams;

			let buffer = "";
			stdin.on("data", (chunk: Buffer) => {
				buffer += chunk.toString("utf8");
				for (;;) {
					const nl = buffer.indexOf("\n");
					if (nl === -1) break;
					const raw = buffer.slice(0, nl).trim();
					buffer = buffer.slice(nl + 1);
					if (!raw) continue;
					const req = JSON.parse(raw) as { id?: number | string; method: string; params?: Record<string, unknown> };
					if (req.method === "initialize") {
						stdout.write(`${JSON.stringify({ jsonrpc: "2.0", id: req.id, result: { protocolVersion: 1 } })}\n`);
					} else if (req.method === "session/new") {
						sawMcpServers = req.params?.mcpServers;
						stdout.write(`${JSON.stringify({ jsonrpc: "2.0", id: req.id, result: { sessionId: "ephemeral-acp-1", models: { currentModelId: "gemini-4-neon-medium" } } })}\n`);
					} else if (req.method === "session/set_model") {
						sawSetModel = String(req.params?.modelId);
						stdout.write(`${JSON.stringify({ jsonrpc: "2.0", id: req.id, result: {} })}\n`);
					} else if (req.method === "session/prompt") {
						stdout.write(`${JSON.stringify({
							jsonrpc: "2.0",
							method: "session/update",
							params: {
								sessionId: "ephemeral-acp-1",
								update: {
									sessionUpdate: "agent_message_chunk",
									content: { type: "text", text: JSON.stringify({ lines: ["x squared plus 1", "$x^2 + 1$"] }) },
								},
							},
						})}\n`);
						stdout.write(`${JSON.stringify({ jsonrpc: "2.0", id: req.id, result: { stopReason: "end_turn" } })}\n`);
					}
				}
			});
			return child;
		});

		const agyHandler = createVoiceEditHandler({
			env: {},
			readSettings: () => strongSettings(ANTIGRAVITY_PROVIDER, "gemini-4-neon", "high"),
			providerKeyPresent: () => true,
			newSessionId: () => "must-not-be-sent",
			engineForSpec: (spec) => ({
				model: agyModel,
				level: spec.thinkingLevel,
				streamFn: (m, ctx, opts) => {
					agySessionIdOption = opts?.sessionId;
					return fakeAgyStream(m, ctx, opts);
				},
			}),
		});

		const agyRes = await agyHandler(makeRequest({
			lines: ["x squared plus 1", "x squared plus 1"],
			instruction: "format line 2 as latex",
		}));
		assert.equal(agyRes.status, 200);
		assert.deepEqual(await agyRes.json(), { lines: ["x squared plus 1", "$x^2 + 1$"] });
		assert.equal(agySessionIdOption, undefined);
		assert.equal(sawSetModel, "gemini-4-neon-high");
		assert.deepEqual(sawMcpServers, []);
	});

	it("rejects provider mismatch if engine does not honor configured Strong model", async () => {
		const wrongModel = makeModel("anthropic", "claude-sonnet-4");
		const handler = createVoiceEditHandler({
			env: {},
			readSettings: () => strongSettings("openai", "gpt-5"),
			providerKeyPresent: () => true,
			engineForSpec: () => staticEngine(wrongModel, '{"lines":["nope"]}'),
		});

		const res = await handler(makeRequest());
		assert.equal(res.status, 503);
	});
});

describe("POST /api/voice/edit output validation and bad-output rejection", () => {
	it("accepts raw JSON or exact full-string JSON fence and rejects chatter, bad schema, multiline lines, and oversized output", () => {
		assert.deepEqual(parseVoiceEditModelOutput('{"lines":["a","$x+1$"]}'), { ok: true, lines: ["a", "$x+1$"] });
		assert.deepEqual(parseVoiceEditModelOutput('```json\n{"lines":["a"]}\n```'), { ok: true, lines: ["a"] });

		for (const bad of [
			"",
			"Sure! {\"lines\":[\"a\"]}",
			'{"lines":["a"]} Hope that helps!',
			'["a"]',
			'{"lines":["a"],"extra":true}',
			'{"lines":[123]}', '{"lines":[]}', '{"lines":["  "]}',
			'{"lines":["line 1\\nline 2"]}',
			'{"lines":["line 1\\rline 2"]}',
			'{"lines":["a\\u0000b"]}',
			`{"lines":[${JSON.stringify("x".repeat(VOICE_EDIT_MAX_LINE_LENGTH + 1))}]}`,
		]) {
			const parsed = parseVoiceEditModelOutput(bad);
			assert.equal(parsed.ok, false, `Expected rejection for: ${bad}`);
		}
	});

	it("rejects tool calls, truncated output, oversized streaming output, and provider errors", async () => {
		const model = makeModel("openai", "gpt-5");

		// Tool call attempt during stream aborts upstream and returns 502.
		let toolAbortSeen = false;
		const toolHandler = createVoiceEditHandler({
			env: {},
			readSettings: () => strongSettings(),
			providerKeyPresent: () => true,
			engineForSpec: () => ({
				model,
				level: "medium",
				streamFn: (reqModel, _ctx, opts) => {
					opts?.signal?.addEventListener("abort", () => {
						toolAbortSeen = true;
					});
					const stream = createAssistantMessageEventStream();
					queueMicrotask(() => {
						const partial = makeAssistantMessage(reqModel, [{ type: "toolCall", id: "c1", name: "bash", arguments: {} }], "toolUse");
						stream.push({ type: "toolcall_start", contentIndex: 0, partial });
					});
					return stream;
				},
			}),
		});
		const toolRes = await toolHandler(makeRequest());
		assert.equal(toolRes.status, 502);
		assert.equal(toolAbortSeen, true);

		// Truncated stopReason === "length" rejected.
		const truncatedHandler = createVoiceEditHandler({
			env: {},
			readSettings: () => strongSettings(),
			providerKeyPresent: () => true,
			engineForSpec: () => ({
				model,
				level: "medium",
				streamFn: (reqModel) => {
					const stream = createAssistantMessageEventStream();
					queueMicrotask(() => {
						const msg = makeAssistantMessage(reqModel, [{ type: "text", text: '{"lines":["a"]}' }], "length");
						stream.push({ type: "done", reason: "length", message: msg });
						stream.end();
					});
					return stream;
				},
			}),
		});
		assert.equal((await truncatedHandler(makeRequest())).status, 502);

		// Oversized streaming text aborts upstream immediately.
		let oversizeAbortSeen = false;
		const oversizeHandler = createVoiceEditHandler({
			env: {},
			readSettings: () => strongSettings(),
			providerKeyPresent: () => true,
			engineForSpec: () => ({
				model,
				level: "medium",
				streamFn: (reqModel, _ctx, opts) => {
					opts?.signal?.addEventListener("abort", () => {
						oversizeAbortSeen = true;
					});
					const stream = createAssistantMessageEventStream();
					queueMicrotask(() => {
						const big = "x".repeat(VOICE_EDIT_MAX_OUTPUT_CHARS + 10);
						const partial = makeAssistantMessage(reqModel, [{ type: "text", text: big }], "pending");
						stream.push({ type: "text_delta", contentIndex: 0, delta: big, partial });
					});
					return stream;
				},
			}),
		});
		assert.equal((await oversizeHandler(makeRequest())).status, 502);
		assert.equal(oversizeAbortSeen, true);

		// Provider error event returns 502 with sanitized error.
		const errorHandler = createVoiceEditHandler({
			env: {},
			readSettings: () => strongSettings(),
			providerKeyPresent: () => true,
			engineForSpec: () => ({
				model,
				level: "medium",
				streamFn: (reqModel) => {
					const stream = createAssistantMessageEventStream();
					queueMicrotask(() => {
						const errMsg = makeAssistantMessage(reqModel, [], "error", "upstream rate limited, private input omitted");
						stream.push({ type: "error", reason: "error", error: errMsg });
						stream.end();
					});
					return stream;
				},
			}),
		});
		const errRes = await errorHandler(makeRequest());
		assert.equal(errRes.status, 502);
		assert.deepEqual(await errRes.json(), { error: "The model is rate limited. Try again later." });
	});
});

describe("POST /api/voice/edit timeout and stale call abort", () => {
	it("aborts a hung model stream when timeoutMs expires and returns 504", async () => {
		const model = makeModel("openai", "gpt-5");
		let upstreamAborted = false;
		const handler = createVoiceEditHandler({
			env: {},
			timeoutMs: 30,
			readSettings: () => strongSettings(),
			providerKeyPresent: () => true,
			engineForSpec: () => ({
				model,
				level: "medium",
				streamFn: (_reqModel, _ctx, opts) => {
					opts?.signal?.addEventListener("abort", () => {
						upstreamAborted = true;
					});
					// Never emits events — simulates a stalled provider.
					return createAssistantMessageEventStream();
				},
			}),
		});

		const res = await handler(makeRequest());
		assert.equal(res.status, 504);
		assert.equal(upstreamAborted, true);
		assert.deepEqual(await res.json(), { error: "Voice edit timed out." });
	});

	it("aborts a stale in-flight call immediately when the client aborts request.signal", async () => {
		const model = makeModel("openai", "gpt-5");
		let upstreamAborted = false;
		let streamStarted!: () => void;
		const started = new Promise<void>((resolve) => {
			streamStarted = resolve;
		});

		const handler = createVoiceEditHandler({
			env: {},
			timeoutMs: 5_000,
			readSettings: () => strongSettings(),
			providerKeyPresent: () => true,
			engineForSpec: () => ({
				model,
				level: "medium",
				streamFn: (_reqModel, _ctx, opts) => {
					opts?.signal?.addEventListener("abort", () => {
						upstreamAborted = true;
					});
					streamStarted();
					return createAssistantMessageEventStream();
				},
			}),
		});

		const clientController = new AbortController();
		const pending = handler(makeRequest(undefined, { signal: clientController.signal }));
		await started;
		clientController.abort();
		const res = await pending;
		assert.equal(res.status, 499);
		assert.equal(upstreamAborted, true);
	});

	it("skips model invocation when request.signal is already aborted", async () => {
		let engineCalled = false;
		const handler = createVoiceEditHandler({
			env: {},
			readSettings: () => strongSettings(),
			providerKeyPresent: () => true,
			engineForSpec: () => {
				engineCalled = true;
				return staticEngine(makeModel("openai", "gpt-5"), '{"lines":[]}');
			},
		});
		const controller = new AbortController();
		controller.abort();
		const res = await handler(makeRequest(undefined, { signal: controller.signal }));
		assert.equal(res.status, 499);
		assert.equal(engineCalled, false);
	});
});

describe("default handleVoiceEditRequest & route wiring (ephemeral, no session writes)", () => {
	it("rejects unauthorized requests and unconfigured Strong model without writing anything to LH_DATA_DIR", async () => {
		const beforeEntries = fs.readdirSync(dataDir);

		const unauth = await handleVoiceEditRequest(makeRequest(undefined, { headers: { [VOICE_EDIT_HEADER]: undefined } }));
		assert.equal(unauth.status, 403);

		const unconfigured = await handleVoiceEditRequest(makeRequest());
		assert.equal(unconfigured.status, 503);
		const body = (await unconfigured.json()) as { code?: string; error?: string };
		assert.equal(body.code, "models_not_configured");
		assert.ok(body.error);

		const afterEntries = fs.readdirSync(dataDir);
		assert.deepEqual(afterEntries, beforeEntries);

		const routeSource = fs.readFileSync(path.resolve("app/api/voice/edit/route.ts"), "utf8");
		assert.match(routeSource, /from\s+"@\/src\/server"/);
		assert.match(routeSource, /export\s+const\s+dynamic\s*=\s*"force-dynamic"/);
		assert.match(routeSource, /export\s+async\s+function\s+POST\b/);
		assert.match(routeSource, /handleVoiceEditRequest/);
	});
});

describe("study actions over the same foreground transport", () => {
	it("sends only requested material with no tools and decodes each study response independently", async () => {
		const {createOneShotHandler} = await import("../src/server/voice-edit.ts");
		const {prepareStudyGuide} = await import("../src/server/study.ts");
		const originHeaders = { [VOICE_EDIT_HEADER]:undefined, "x-chimplearn-guide":"1" };
		const contexts: TranscriptContext[] = [];
		const steps = [1,2,3].map(n=>({question:"Which value is "+n+"?",options:["0","1","2","3"],answer:n,explanation:"Check the numeral."}));
		const question = "What makes the wave slow down near shore?";
		const quiz = [{line:1,question:"Which quantity is negative?",answer:"The acceleration."}];
		const responses = [JSON.stringify({title:"Number play",cards:steps}),JSON.stringify({hint:"What is the sign of the slope?"}),JSON.stringify({question}),JSON.stringify({quiz})];
		const handler = createOneShotHandler({
			env:{}, readSettings:()=>strongSettings(), providerKeyPresent:()=>true,
			engineForSpec:(spec, background)=>{
				assert.equal(background,false);
				return staticEngine(makeModel(spec.provider,spec.id),responses.shift()!,{onCall:context=>contexts.push(context)});
			},
		},"x-chimplearn-guide",prepareStudyGuide);
		const topic = {kind:"quest",text:"Whole numbers"};
		assert.equal((await handler(makeRequest(topic))).status,403);
		const game = await handler(makeRequest(topic,{headers:originHeaders}));
		assert.equal(game.status,200);
		const deck = await game.json();
		assert.deepEqual(deck.cards[1].correct,[2]);
		const page = await handler(makeRequest({kind:"coach",text:"v = 3 - 2t"},{headers:originHeaders}));
		assert.equal(page.status,200);
		assert.equal((await page.json()).hint,"What is the sign of the slope?");
		const teach = await handler(makeRequest({kind:"teach",topic:"Waves",explanation:"Waves slow near shore."},{headers:originHeaders}));
		assert.equal(teach.status,200);
		assert.equal(teach.headers.get("cache-control"),"no-store");
		assert.deepEqual(await teach.json(),{question});
		const check = await handler(makeRequest({kind:"page-quiz",text:"a = -4 m/s²"},{headers:originHeaders}));
		assert.equal(check.status,200);
		assert.equal(check.headers.get("cache-control"),"no-store");
		assert.deepEqual(await check.json(),{quiz});
		assert.equal(contexts.length,4);
		for (const context of contexts) assert.deepEqual(getCurrentTools(context.messages),[]);
		assert.match(JSON.stringify(contexts[0]!.messages),/Whole numbers/);
		assert.doesNotMatch(JSON.stringify(contexts[1]!.messages),/Whole numbers|Number play/);
		assert.match(JSON.stringify(contexts[1]!.messages),/v = 3 - 2t/);
		assert.match(JSON.stringify(contexts[2]!.messages),/Waves slow near shore/);
		assert.doesNotMatch(JSON.stringify(contexts[2]!.messages),/Whole numbers|Number play|v = 3 - 2t/);
		assert.match(JSON.stringify(contexts[3]!.messages),/a = -4 m\/s²/);
		assert.doesNotMatch(JSON.stringify(contexts[3]!.messages),/Whole numbers|Number play|v = 3 - 2t|Waves/);
	});
});
