import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import { runInNewContext } from "node:vm";
import { parseHTML } from "linkedom";
import React, { act } from "react";
import { createRoot } from "react-dom/client";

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
	// Run just the window sizing helper. Decline the instance lock so
	// Electron, the profile and the app server are never started.
	const context = {
		require: (id: string) => id === "electron"
			? { app: { setName() {}, requestSingleInstanceLock: () => false, quit() {} } }
			: { normalizeAppearance: () => ({}) },
		process: { argv: [], env: {}, on() {} },
	};
	runInNewContext(readFileSync(new URL("../electron/main.cjs", import.meta.url), "utf8"), context);
	const expand = runInNewContext("expandForSidebar", context);
	for (const [zoom, current, expected] of [[1.25, 1030, 1160], [1.1, 800, 1021], [0.75, 640, 696], [1, 960, null]] as const) {
		let width: number | null = null;
		expand({
			webContents: { getZoomFactor: () => zoom },
			getContentBounds: () => ({ width: current }),
			getBounds: () => ({ x: 12, y: 56, height: 760, width: current + 4 }),
			setBounds: (next: { x: number; y: number; height: number; width: number }) => {
				assert.deepEqual([next.x, next.y, next.height], [12, 56, 760]);
				width = next.width - 4;
			},
		});
		assert.equal(width, expected);
	}
});
