"use client";

import { useEffect, useId, useState } from "react";
import { ChevronDown } from "lucide-react";
import { MODEL_SLOTS, type ModelCatalogResponse, type ModelsSettings, type UserSettings } from "@/src/core";
import { notifySettingsSaved } from "./settings-signal";
import { ZeroKeysPill } from "./setup-cta";

/** Optional shortcut for an empty Voice profile. Existing model choices,
 * including a partially configured profile, belong to the normal picker. */
export async function connectNeon(request = fetch) {
	const read = async () => {
		const response = await request("/api/settings", { cache: "no-store" });
		if (!response.ok) throw new Error("Couldn’t check your current model choices.");
		const body = await response.json() as { settings: UserSettings | null };
		if (body.settings === undefined || MODEL_SLOTS.some(name => body.settings?.models?.[name])) {
			throw new Error("Open model setup to review your existing choices.");
		}
		return body.settings;
	};
	const put = async (section: string, value: unknown) => {
		const response = await request("/api/settings/" + section, {
			method: "PUT", headers: { "Content-Type": "application/json" }, body: JSON.stringify(value),
		});
		if (!response.ok) throw new Error("Couldn’t save your " + section + " settings. Try model setup.");
	};
	const settings = await read();
	if (!settings?.antigravity?.enabled) await put("antigravity", { enabled: true });
	const status = await request("/api/antigravity", {
		cache: "no-store", headers: { "x-learnharness-antigravity": "1" },
	});
	if (!status.ok || (await status.json()).state !== "meets-minimum") {
		throw new Error("Install or update Antigravity CLI and sign in with agy, or choose another provider.");
	}
	await read();
	const slot = { model: { provider: "antigravity", id: "gemini-4-neon" }, thinkingLevel: "low" } as const;
	await put("models", { strong: slot, cheap: slot, vision: slot } satisfies ModelsSettings);
}

export function VoiceSetup({ catalog, zeroKeys, configured, open }: {
	catalog?: ModelCatalogResponse; zeroKeys: boolean; configured: boolean; open: () => void;
}) {
	const [mac, setMac] = useState(false);
	const [expanded, setExpanded] = useState(false);
	const setupId = useId();
	const [saving, setSaving] = useState(false);
	const [error, setError] = useState("");
	useEffect(() => { setMac(!!window.lhVoice); }, []);
	async function connect() {
		setSaving(true);
		setError("");
		try {
			await connectNeon();
			notifySettingsSaved("models");
		} catch (e) {
			setError(e instanceof Error ? e.message : "Couldn’t connect to Antigravity.");
		} finally {
			notifySettingsSaved("antigravity");
			setSaving(false);
		}
	}
	if (mac && !configured && (saving || (!!catalog && MODEL_SLOTS.every(name => !catalog.slots[name])))) {
		return <div className="cl-tutor-setup">
			<button type="button" className="cl-setup-toggle" aria-controls={setupId}
				aria-expanded={expanded || saving} disabled={saving} onClick={event => {
					const group = event.currentTarget.parentElement;
					setExpanded(!expanded);
					if (!expanded) requestAnimationFrame(() => group?.scrollIntoView({ block: "nearest" }));
				}}>
				Tutor setup <ChevronDown size={16} aria-hidden/>
			</button>
			<div id={setupId} className="voice-setup">
				<button type="button" onClick={() => { setExpanded(true); void connect(); }} disabled={saving}>
					{saving ? "Checking Antigravity…" : "Use Gemini 4 Neon"}
				</button>
				<button type="button" onClick={open} disabled={saving}>Other providers</button>
				<span>Gemini enables Antigravity for all three model slots. Local dictation and math work without an account.</span>
				{error && <span className="voice-error" role="alert">{error}</span>}
			</div>
		</div>;
	}
	if (zeroKeys) return <ZeroKeysPill inline onOpen={open}/>;
	if (configured) return null;
	return <button type="button" data-testid="setup-cta" onClick={open}
		className="rounded-sm border border-border bg-card px-3 py-1.5 font-ui text-xs text-foreground transition-colors hover:border-muted-foreground/50 hover:bg-accent cursor-pointer">
		Set up your models
	</button>;
}
