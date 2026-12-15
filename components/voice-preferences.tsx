"use client";

import { useCallback, useLayoutEffect, useRef, useState, type FocusEvent, type KeyboardEvent } from "react";
import { watchPreferenceFrame } from "./voice-dialog";
import { Search, X } from "lucide-react";
import { formatBinding } from "@/src/core";
import { Illustration, Lake } from "./study/study-art";

export function PreferenceLandscape() {
	return <span className="pref-landscape" aria-hidden="true"><Lake/></span>;
}

// Hiding a focused sidebar (or compact selector) on resize sends focus
// to the document. Transfer it only for that specific loss of visibility.
export function keepSectionFocus(event: FocusEvent<HTMLElement>) {
	const source = event.target;
	if (event.relatedTarget || !source.matches('.settings-jump, [data-testid="settings-nav"] button') || source.getClientRects().length) return;
	const frame = event.currentTarget;
	const replacement = source.matches(".settings-jump") ? '[data-testid="settings-nav"] [aria-current="true"]' : ".settings-jump";
	queueMicrotask(() => {
		if (frame.isConnected && document.activeElement === document.body && !frame.closest("[inert]"))
			frame.querySelector<HTMLElement>(replacement)?.focus();
	});
}

export function walkSections(event: KeyboardEvent<HTMLElement>) {
	if (event.metaKey || event.ctrlKey || event.altKey || !["ArrowUp","ArrowDown","Home","End"].includes(event.key)) return;
	const tabs = [...event.currentTarget.querySelectorAll<HTMLButtonElement>("button")];
	if (!tabs.length) return;
	event.preventDefault();
	event.stopPropagation();
	if (event.key === "ArrowUp" || event.key === "End") tabs.reverse();
	const current = tabs.indexOf(event.target as HTMLButtonElement);
	tabs[event.key === "Home" || event.key === "End" ? 0 : (current + 1) % tabs.length]?.focus();
}

export function usePreferencePage(section: string) {
	const ref = useRef<HTMLDivElement>(null);
	const attach = useCallback((node: HTMLDivElement | null) => {
		ref.current = node;
		const stop = watchPreferenceFrame(node);
		return () => { ref.current = null; stop?.(); };
	}, []);
	useLayoutEffect(() => {
		if (ref.current) ref.current.scrollTop = 0;
	}, [section]);
	return [ref, attach] as const;
}

const chapters = {
	keys: [["provider-keys","API keys"], ["subscriptions","Subscriptions"], ["external-cli","CLI"], ["dictation","Dictation"], ["search","Search"]],
	agent: [["models","Models"], ["tools","Tools"], ["context","Context"], ["prompts","Prompts"]],
	appearance: [["row-theme","Themes"], ["group-colors","Colors"], ["row-font","Reading font"], ["row-transcript-width","Lesson width"]],
} as const;

export function PreferenceLinks({ page }: { page: keyof typeof chapters }) {
	return <nav aria-label="On this page" className="pref-links">
		{chapters[page].map(([target,label]) => <button type="button" key={target} onClick={event => {
			const id = page === "appearance" ? target : "group-" + target;
			const block = event.currentTarget.closest("section")?.querySelector<HTMLElement>(`[data-testid="${id}"]`);
			if (!block) return;
			const heading = block.querySelector<HTMLElement>(":scope > p") ?? block;
			heading.tabIndex = -1;
			heading.focus({ preventScroll:true });
			block.scrollIntoView({ block:"start" });
		}}>{label}</button>)}
	</nav>;
}

// Focus the stable scroll region before replacing a Retry button. The next
// Tab continues inside the dialog even if the new data arrives later.
export function ModelRetry({ message, retry }: { message: string; retry: () => void }) {
	return <div role="alert" className="pref-read-error">
		<span>{message}</span>
		<button type="button" onClick={event => {
			const menu = event.currentTarget.closest<HTMLElement>("[data-lh-menu]");
			(menu?.querySelector("input") ?? menu)?.focus({ preventScroll: true });
			retry();
		}}>Retry</button>
	</div>;
}

export function ProviderRetry({ retry }: { retry: () => void }) {
	return <div role="alert" className="pref-read-error">
		<span>Couldn’t load providers.</span>
		<button type="button" data-testid="retry-providers" onClick={event => {
			event.currentTarget.closest<HTMLElement>('[data-testid="settings-content"], .pref-setup-body')?.focus({preventScroll:true});
			retry();
		}}>Retry</button>
	</div>;
}

export function PreferenceRetry({ retry }: { retry: () => void }) {
	return <div role="alert" className="pref-retry">
		<Illustration kind="desk"/>
		<h3>Settings could not be loaded.</h3>
		<p>Try again or close Settings to keep working.</p>
		<button type="button" data-testid="retry-settings" onClick={retry}>Retry</button>
	</div>;
}

export function PreferenceAbout() {
	return <div className="pref-about">
		<Illustration kind="teach"/>
		<div><strong>Chimplearn</strong><p>Open the worked lesson in Sessions or explore the Study room offline.</p></div>
	</div>;
}

function searchText(text: string) {
	return text.toLowerCase().replace(/command|cmd|control|ctrl|⌘|⌃/g,"mod")
		.replace(/⇧/g,"shift").replace(/option|⌥/g,"alt").replace(/[+\s]/g,"");
}

export function useShortcutFilter() {
	const [query,setQuery] = useState("");
	const field = useRef<HTMLInputElement>(null);
	const needle = searchText(query);
	const matches = (name: string, binding: string, scope: string) =>
		!needle || [name, scope, binding, binding ? formatBinding(binding) : "Unbound"].some(text => searchText(text).includes(needle));
	function clear() {
		setQuery("");
		field.current?.focus();
	}
	const search = (empty: boolean) => <>
		<div className="pref-shortcut-search">
			<Search size={17} aria-hidden/>
			<input type="text" ref={field} aria-label="Find a shortcut" placeholder="Search keys" value={query}
				onChange={e => setQuery(e.currentTarget.value)}
				onKeyDown={e => {
					if (e.key === "Escape" && query && !e.nativeEvent.isComposing) {
						e.preventDefault(); e.stopPropagation(); clear();
					}
				}}/>
			{query && <button type="button" aria-label="Clear shortcut search" onClick={clear}><X size={16}/></button>}
		</div>
		{empty && <p role="status">No matching shortcuts. Try an action or a key combination.</p>}
	</>;
	return { matches, search, filtered: !!needle };
}
