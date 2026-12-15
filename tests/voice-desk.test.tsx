import React, { act } from "react";
(globalThis as Record<string, unknown>).React = React;
import assert from "node:assert/strict";
import { it } from "node:test";
import { renderToString } from "react-dom/server";
import { PathnameContext } from "next/dist/shared/lib/hooks-client-context.shared-runtime.js";
import { Home } from "../components/home.tsx";
import { SettingsDialogProvider } from "../components/settings/settings-dialog.tsx";
import { useVoiceDesk } from "../components/voice-desk.ts";
import { findCurrentSurfaceBoundary } from "../components/plugin-surface-targets.ts";
import { mountPluginChrome } from "./helpers/plugin-chrome.tsx";
import type { MacSpeech } from "../components/voice-capture.ts";

async function withHome(mac: boolean, run: (document: Document) => Promise<void>) {
	const observer = Object.getOwnPropertyDescriptor(globalThis, "ResizeObserver");
	Object.defineProperty(globalThis, "ResizeObserver", { configurable: true, writable: true, value: class { observe() {} unobserve() {} disconnect() {} } });
	try {
		const f = await mountPluginChrome({ activate() {} }, <PathnameContext.Provider value="/"><SettingsDialogProvider>
			<main data-page-main="" className="relative isolate"><Home initialConfigured rendering /></main>
		</SettingsDialogProvider></PathnameContext.Provider>, {
			// linkedom's window forwards to globalThis, so remove the bridge afterwards.
			prepareDom: () => {
				if (!mac) return;
				window.lhVoice = { listen: () => () => {} } as unknown as MacSpeech;
				return () => { delete window.lhVoice; };
			},
		});
		try { await run(f.document as unknown as Document); } finally { await f.close(); }
	} finally {
		if (observer) Object.defineProperty(globalThis, "ResizeObserver", observer);
		else Reflect.deleteProperty(globalThis, "ResizeObserver");
	}
}

it("the server renders the voice desk first", () => {
	function Probe() { const [desk] = useVoiceDesk(); return <i>{desk ? "desk" : "graph"}</i>; }
	assert.match(renderToString(<Probe />), /desk/);
});

it("the Mac build opens Home on the voice desk and the toggle shows the graph", async () => withHome(true, async document => {
	assert.ok(document.querySelector(".voice-home"));
	assert.equal(document.querySelector("main.absolute.inset-0"), null);
	// Page surfaces cover the desk's launcher like the graph they replace.
	assert.ok(findCurrentSurfaceBoundary(document)?.body.querySelector(".voice-launch"));
	await act(async () => document.querySelector<HTMLButtonElement>(".voice-view-toggle")!.click());
	assert.ok(document.querySelector("main.absolute.inset-0"));
	assert.equal(document.querySelector(".voice-home"), null);
}));

it("a build without the voice bridge opens Home on the graph", async () => withHome(false, async document => {
	assert.ok(document.querySelector("main.absolute.inset-0"));
	assert.equal(document.querySelector(".voice-home"), null);
}));
