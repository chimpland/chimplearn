import { DictationTransportError, type DictationSession } from "./dictation-engines";

/** Exactly one visible editor owns live speech for the duration of a run. */
export interface VoiceTarget {
	eligible(): boolean;
	final(text: string): void;
	partial(text: string): void;
	end(interruptedPrefix?: string): void;
}

export type SpeechResult = { type: "ready" | "end" } | { type: "partial" | "final"; text: string } | { type: "error"; message: string };
export interface MacSpeech {
	tutorial?: (action: "pending" | "seen") => Promise<boolean>;
	cancelPage?: () => Promise<boolean>;
	readPage?: (bytes: Uint8Array) => Promise<{lines:string[]; confidence:number; lineConfidence?:number[]} | {error:string}>;
	studyProgress?: (update?: unknown) => Promise<unknown>;
	values?: (scope: string, rows?: string[]) => Promise<string[] | null>;
	start(id: string, language: string): void;
	audio(id: string, samples: Int16Array): void;
	finish(id: string): void;
	cancel(id: string): void;
	listen(callback: (id: string, result: SpeechResult) => void): () => void;
}
declare global { interface Window { lhVoice?: MacSpeech } }

export function openMacSpeech(bridge: MacSpeech, language: string, receive: (result: SpeechResult) => void) {
	const id = crypto.randomUUID();
	const off = bridge.listen((run, event) => { if (run === id) receive(event); });
	bridge.start(id, language);
	return {
		audio: (frame: Int16Array) => bridge.audio(id, frame),
		finish: () => bridge.finish(id),
		cancel: () => { off(); bridge.cancel(id); },
	};
}

/** The on-device helper as one recorder session. Frames that arrive before
 * the speech model is ready are queued. A claimed editor receives partial and
 * final text live; otherwise finals are joined into one deferred transcript. */
export function macDictationSession(bridge: MacSpeech, language: string, live: () => VoiceTarget | null,
	events: { ready(): void }): DictationSession {
	let resolve!: (text: string) => void;
	let reject!: (error: unknown) => void;
	const result = new Promise<string>((yes, no) => { resolve = yes; reject = no; });
	let pending: Int16Array[] = [];
	const finals: string[] = [];
	let ready = false, stopping = false, ended = false;
	let safety: ReturnType<typeof setTimeout> | undefined;
	const settle = (error?: unknown) => {
		if (ended) return;
		ended = true;
		clearTimeout(safety);
		pending = [];
		speech.cancel();
		const text = finals.join(" ");
		if (error) reject(text ? new DictationTransportError(text, error) : error);
		else resolve(text);
	};
	const speech = openMacSpeech(bridge, language, event => {
		if (ended) return;
		if (event.type === "ready") {
			if (stopping) return;
			ready = true;
			for (const frame of pending) speech.audio(frame);
			pending = [];
			events.ready();
		} else if (event.type === "partial") live()?.partial(event.text);
		else if (event.type === "final") {
			const target = live();
			if (target) target.final(event.text);
			else if (event.text) finals.push(event.text);
		} else if (event.type === "error") settle(new Error(event.message));
		else settle();
	});
	return {
		result,
		connect() {},
		push(frame) {
			if (ended || stopping) return;
			if (ready) speech.audio(frame);
			else { pending.push(frame); if (pending.length > 256) pending.shift(); }
		},
		finish() {
			if (ended || stopping) return;
			stopping = true;
			// A stop during speech-model warmup still owns the audio that
			// arrived before ready. The helper drains stdin before finalizing.
			for (const frame of pending) speech.audio(frame);
			pending = [];
			speech.finish();
			safety = setTimeout(() => settle(new Error("Mac speech did not finish. Check the last line.")), 5000);
		},
		cancel() {
			if (ended) return;
			ended = true;
			clearTimeout(safety);
			pending = [];
			speech.cancel();
			resolve("");
		},
	};
}

// Deepgram can commit parts of an utterance before a pause. Silence,
// Stop and a socket closing cannot turn a prefix into a command. Only
// an endpoint with no trailing interim goes to the command router.
export function createUtteranceBuffer(target: VoiceTarget) {
	let parts: string[] = [];
	let unfinished = false;
	const clear = () => { parts = []; unfinished = false; };
	const flush = () => {
		const prefix = parts.join(" ").trim();
		const interrupted = unfinished || !!prefix;
		clear();
		return interrupted ? prefix : undefined;
	};
	return {
		receive(text: string, final: boolean, endpoint: boolean) {
			if (!final) {
				if (text.trim()) unfinished = true;
				target.partial([...parts, text].join(" "));
				return;
			}
			if (text.trim()) {
				parts.push(text);
				if (/[\p{L}\p{N}]/u.test(text)) unfinished = false;
			}
			if (endpoint && !unfinished) {
				const confirmed = flush();
				if (confirmed) target.final(confirmed);
			} else if (parts.length) target.partial(parts.join(" "));
		},
		clear, flush,
	};
}
