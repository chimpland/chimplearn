import { useState, useSyncExternalStore } from "react";

const subscribe = () => () => {};

/** Home opens on the voice desk in the Chimplearn Mac build, which sets
 * window.lhVoice before the page loads. Other builds open on the graph.
 * The server renders the desk. A browser without the bridge switches to
 * the graph after hydration, so the server and client markup agree. After
 * the learner picks a view, that choice wins. */
export function useVoiceDesk(): [boolean, (desk: boolean) => void] {
	const mac = useSyncExternalStore(subscribe, () => !!window.lhVoice, () => true);
	const [choice, setChoice] = useState<boolean>();
	return [choice ?? mac, setChoice];
}
