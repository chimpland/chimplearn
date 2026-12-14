import assert from "node:assert/strict";
import { test } from "node:test";
import { createRequire } from "node:module";
import { parseHTML } from "linkedom";
import React, { act } from "react";
import { createRoot } from "react-dom/client";

const { expandAppWindow } = createRequire(import.meta.url)("../electron/window-expansion.cjs");
const SIDEBAR_AUTOCLOSE = 928;

test("a single toggle reopens an auto-hidden or manually closed sidebar and persists the visible choice", async () => {
	const { window, document } = parseHTML("<html><body></body></html>");
	const values = new Map<string, string>();
	let expansions = 0;
	Object.defineProperty(globalThis, "navigator", { value: { userAgent: "Electron" }, configurable: true });
	const { SidebarProvider, useSidebar } = await import("../components/sidebar.tsx");
	Object.assign(globalThis, {
		React, window, document, HTMLElement: window.HTMLElement, IS_REACT_ACT_ENVIRONMENT: true,
		localStorage: { getItem: (key: string) => values.get(key) ?? null, setItem: (key: string, value: string) => values.set(key, value) },
	});
	Object.assign(window, { innerWidth: 1200, lh: { expandWindow: () => { expansions++; } } });
	const root = createRoot(document.body);
	function Status() { return <div>{useSidebar().open ? "shown" : "hidden"}</div>; }
	const toggle = () => act(async () => { window.dispatchEvent(new window.Event("lh:kbd-toggle-sidebar")); });
	const resize = (innerWidth: number) => act(async () => {
		Object.assign(window, { innerWidth });
		window.dispatchEvent(new window.Event("resize"));
	});
	try {
		await act(async () => { root.render(<SidebarProvider><Status/></SidebarProvider>); });
		assert.equal(document.body.textContent, "shown");
		for (const preference of [undefined, "0"]) {
			await resize(900);
			assert.equal(document.body.textContent, "hidden");
			assert.equal(values.get("lh:sidebar-open"), preference, "automatic close doesn't change the preference");
			await toggle();
			assert.equal(expansions, preference === undefined ? 1 : 2);
			assert.equal(values.get("lh:sidebar-open"), "1");
			await resize(928);
			assert.equal(document.body.textContent, "shown");
			await toggle();
			assert.equal(values.get("lh:sidebar-open"), "0");
			assert.equal(document.body.textContent, "hidden");
		}
	} finally { await act(async () => root.unmount()); }
});

test("the desktop uses the zoomed content width, preserves the origin and never shrinks a wide window", () => {
	// The sidebar asks for its threshold in CSS pixels. The desktop helper
	// converts it with the zoom factor and keeps any native frame inset.
	const origin = "http://127.0.0.1:3210";
	for (const [zoom, current, expected] of [[1.25, 1030, 1160], [1.1, 800, 1021], [0.75, 640, 696], [1, 960, null]] as const) {
		let width: number | null = null;
		const mainFrame = { url: origin + "/chat" };
		const contents = { mainFrame, getZoomFactor: () => zoom };
		const win = {
			webContents: contents,
			getContentBounds: () => ({ width: current }),
			getBounds: () => ({ x: 12, y: 56, height: 760, width: current + 4 }),
			setBounds: (next: { x: number; y: number; height: number; width: number }) => {
				assert.deepEqual([next.x, next.y, next.height], [12, 56, 760]);
				width = next.width - 4;
			},
		};
		expandAppWindow({ sender: contents, senderFrame: mainFrame }, SIDEBAR_AUTOCLOSE, {
			BrowserWindow: { fromWebContents: (sender: unknown) => sender === contents ? win : null },
			screen: { getDisplayMatching: () => ({ workArea: { width: 4000 } }) },
			trustedAppWindows: new Set([win]), origin, sidebarThreshold: SIDEBAR_AUTOCLOSE,
		});
		assert.equal(width, expected);
	}
});
