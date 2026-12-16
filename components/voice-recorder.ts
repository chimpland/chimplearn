import { useEffect, useRef, useState } from "react";
import { createUtteranceBuffer, type VoiceTarget } from "./voice-capture";

// A deliberate cloud choice follows this window into a lesson. A fresh Mac
// launch always starts on device, including before the hydration effect.
let windowSpeechSource: "mac" | "deepgram" = "mac";

export function useVoiceCapture() {
	const [speechSource, chooseSource] = useState<"mac" | "deepgram">("deepgram");
	const availableEditor = useRef<VoiceTarget | null>(null);
	const live = useRef<VoiceTarget | null>(null);
	const utterance = useRef<ReturnType<typeof createUtteranceBuffer> | null>(null);
	useEffect(() => { if (window.lhVoice) chooseSource(windowSpeechSource); }, []);
	const [capture] = useState(() => ({
		claim(target: VoiceTarget, cancel: () => void) {
			availableEditor.current = target;
			return () => {
				if (availableEditor.current === target) availableEditor.current = null;
				if (live.current === target) cancel();
			};
		},
		select(source: "mac" | "deepgram") {
			windowSpeechSource = source;
			chooseSource(source);
		},
		begin(primary: boolean, source: "mac" | "deepgram") {
			const editor = primary ? availableEditor.current : null;
			if (editor && !editor.eligible()) return { error: "Open your answer field to dictate." };
			const local = windowSpeechSource === "mac" ? window.lhVoice : undefined;
			if (!local && source === "mac") return { error: "On-device speech unavailable. Reopen Chimplearn." };
			live.current = editor;
			utterance.current = editor ? createUtteranceBuffer(editor) : null;
			return { local };
		},
		events(current: () => boolean) {
			return utterance.current ? { transcript: (text: string, final: boolean, endpoint: boolean) => {
				if (current()) utterance.current?.receive(text, final, endpoint);
			} } : {};
		},
		target: () => live.current,
		clear: () => utterance.current?.clear(),
		end() {
			const editor = live.current;
			live.current = null;
			const tail = utterance.current;
			utterance.current = null;
			editor?.end(tail?.flush());
		},
	}));
	return { capture, speechSource };
}
