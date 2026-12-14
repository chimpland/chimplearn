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
