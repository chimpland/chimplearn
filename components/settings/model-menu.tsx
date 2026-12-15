"use client";
/**
 * The model menu (extracted 2026-09-20 from model-picker.tsx, owner ask:
 * the agent settings' role selects use the EXACT same dropdown as the
 * chat model selector — same look, same machine). The fuzzy search +
 * arrow-walk + Enter pick machine lives here once; each mount owns only
 * the popover shell (positioning, outside-click, Esc — the chat control
 * opens UP from the bottom bar, the settings rows open DOWN inside the
 * dialog).
 *
 * The appearance wave (2026-09-26) added the reading-font picker over the
 * same machine: FontMenuList (families instead of models, plus the
 * always-offerable DEFAULT row and a custom-family escape input).
 *
 * Keyboard machine (owner polish, 2026-09-17): focus STAYS in the search
 * field — ↑/↓ walk the filtered results (clamped, no wrap), Enter picks
 * the walked row (or the first result when nothing is walked).
 * In a no-match model search, ↓ can focus the explicit catalog refresh
 * button; ↑ or activation returns focus to search.
 */

import { useEffect, useId, useRef, useState } from "react";
import { RefreshCw } from "lucide-react";
import type { ModelCatalogEntry } from "@/src/core";
import { ANTIGRAVITY_PROVIDER, CLAUDE_CODE_PROVIDER, CUSTOM_PROVIDER, fuzzyScore, readingFontStack, subscriptionLabel } from "@/src/core";
import { formatTokens } from "@/components/usage-format";
import { CATALOG_REFRESH_MESSAGES, refreshRemoteModelCatalog } from "@/components/model-catalog";
import { SearchMenuList } from "./search-menu-list";

function priceLabel(cost: ModelCatalogEntry["cost"]): string {
	if (!cost) return "Unpriced";
	const fmt = (n: number) => `$${n < 1 ? n.toFixed(2).replace(/0$/, "") : n.toFixed(2)}`;
	return `${fmt(cost.input)}/${fmt(cost.output)}`;
}

/** The model dropdown body — fuzzy search + ranked list. `models ===
 *  undefined` is the catalog-loading state; an empty result list gets
 *  its own quiet line. */
export function ModelMenuList({
	models,
	effectiveId,
	effectiveProvider,
	onPick,
	footer,
	vision,
	scope,
}: {
	scope?: string;
	/** The full catalog — undefined while it loads. */
	models: ModelCatalogEntry[] | undefined;
	/** Currently effective id (the row gets the quiet highlight). */
	effectiveId: string | undefined;
	/** The effective id's provider (model-slots wave: the catalog
	 *  federates multiple providers and ids can collide across them —
	 *  the highlight must match BOTH coordinates or it lands on the
	 *  wrong row). */
	effectiveProvider?: string;
	/** Receives the chosen entry. */
	onPick: (entry: ModelCatalogEntry) => void;
	/** Quiet footer note under the list (context-specific). */
	footer?: string;
	/** Vision slot: only image-capable models are selectable — plus every
	 *  custom-endpoint model, whose capability the endpoint may not report.
	 *  Image-capable ones float to the top. */
	vision?: boolean;
}) {
	// No-match escape hatch (#1041): use the same explicit POST as Agent
	// settings. Keep the pending state for the open menu, even if the user
	// changes the query to one with matches while the check is in flight.
	const [refreshState, setRefreshState] = useState<keyof typeof CATALOG_REFRESH_MESSAGES>();
	const pending = refreshState === "pending";
	async function refresh() {
		if (pending) return;
		setRefreshState("pending");
		try { setRefreshState(await refreshRemoteModelCatalog()); }
		catch { setRefreshState("failed"); }
	}
	// Vision slot: built-ins must report image input; custom-endpoint models
	// stay selectable (the endpoint may not report a modality). Image-capable
	// ones float to the top of the list.
	const visionItems = vision
		? models?.filter((m) => m.input.includes("image") || m.provider === CUSTOM_PROVIDER.id)
		: models;
	const [filter, setFilter] = useState("");
	const providers = [...new Set(visionItems?.map(m => m.provider))].sort();
	const group = providers.includes(filter) ? filter : "";
	const selected = (m: ModelCatalogEntry) => m.id === effectiveId && (effectiveProvider === undefined || m.provider === effectiveProvider);
	return (
		<>
			{(scope || providers.length > 1) && <div className="pref-model-scope">
				{scope && <span>{scope}</span>}
				{providers.length > 1 && <select aria-label="Filter models by provider" value={group} onChange={e => setFilter(e.target.value)}>
					<option value="">All providers</option>
					{providers.map(provider => <option key={provider} value={provider}>{subscriptionLabel(provider + ":") ?? provider}</option>)}
				</select>}
			</div>}
			<SearchMenuList
				group={group}
				items={group ? visionItems?.filter(m => m.provider === group) : visionItems}
				itemKey={(m) => `${m.provider}/${m.id}`}
				searchTerms={(m) => [m.provider, m.id, m.name, subscriptionLabel(`${m.provider}:${m.id}`) ?? ""]}
				compare={(a, b) => a.id.localeCompare(b.id)}
				prioritize={vision ? (m) => m.input.includes("image") : undefined}
				isSelected={selected}
				onPick={onPick}
				searchTestid="model-search"
				listTestid="model-list"
				optionTestid={(m) => `model-option-${m.id.replace(/[^a-z0-9-]/gi, "_")}`}
				placeholder="Search models…" ariaLabel={scope ? "Search models for " + scope : "Search models"}
				loading="Loading models…"
				empty="No models match."
				emptyAction={(buttonRef, focusSearch) => <div className="mt-2 flex flex-col items-center gap-1">
					<button ref={buttonRef} type="button" data-testid="model-catalog-refresh" aria-label="Refresh model catalog" title="Refresh model catalog" aria-busy={pending} disabled={pending}
						onClick={() => { focusSearch(); void refresh(); }}
						onKeyDown={(event) => {
							if (event.key !== "ArrowUp") return;
							event.preventDefault();
							event.stopPropagation();
							focusSearch();
						}}
						className="inline-flex items-center gap-1 rounded-md px-2 py-1 text-xs text-muted-foreground hover:bg-accent focus-visible:bg-accent disabled:opacity-60">
						<RefreshCw aria-hidden="true" className={`size-3 ${pending ? "animate-spin" : ""}`} />
						Refresh
					</button>
					{refreshState && <span role="status" className={`text-xs ${refreshState === "failed" ? "text-destructive" : ""}`}>{CATALOG_REFRESH_MESSAGES[refreshState]}</span>}
				</div>}
				renderItem={(m) => {
					const cli = m.provider === CLAUDE_CODE_PROVIDER || m.provider === ANTIGRAVITY_PROVIDER;
					const subscription = subscriptionLabel(`${m.provider}:${m.id}`);
					const billing = cli ? "CLI billing" : subscription ?? priceLabel(m.cost);
					const details = cli ? "Billing depends on your CLI configuration. Chimplearn does not estimate it." : subscription ? "Subscription connection" : m.cost ? "USD per 1M tokens in/out" : "Price unavailable";
					return <>
						<span className="pref-model-name">{selected(m) && <span aria-hidden="true">✓ </span>}{m.name}</span>
						<span className="pref-model-origin"><strong>{subscription ? `${subscription} (subscription)` : m.provider}</strong> · {m.id}</span>
						<span className="pref-model-details">
							<span title={details}>{billing}</span>
							{m.contextWindow !== null && <span>{formatTokens(m.contextWindow)} context</span>}
						</span>
					</>;
				}}
			/>
			{footer && (
				<div className="mt-1 border-t px-2 pt-1.5 text-xs text-muted-foreground">{footer}</div>
			)}
		</>
	);
}

/** The thinking-level dropdown body — the levels this model actually
 *  supports, ✓ on the effective one. Same shape as the chat selector's. */
export function ThinkingMenuList({
	levels,
	effectiveLevel,
	onPick,
	empty,
	footer,
}: {
	levels: string[];
	effectiveLevel: string | undefined;
	onPick: (level: string) => void;
	/** Shown instead of the list when there are no levels. */
	empty?: string;
	footer?: string;
}) {
	return (
		<>
			{levels.length === 0 ? (
				<div className="px-2 py-3 text-center text-muted-foreground">{empty ?? "No thinking levels."}</div>
			) : (
				levels.map((level) => (
					<button
						key={level}
						type="button"
						aria-pressed={level === effectiveLevel}
						data-testid={`thinking-option-${level}`}
						onClick={() => onPick(level)}
						className={`flex items-center justify-between rounded-lg px-2 py-1.5 text-left transition-colors hover:bg-muted ${
							level === effectiveLevel ? "bg-muted/60 text-card-foreground" : "text-card-foreground"
						}`}
					>
						<span>{level}</span>
						{level === effectiveLevel && <span aria-hidden>✓</span>}
					</button>
				))
			)}
			{footer && (
				<div className="mt-1 border-t px-2 pt-1.5 text-xs text-muted-foreground">{footer}</div>
			)}
		</>
	);
}

/** The provider-picker dropdown body (keys wave-5 polish, 2026-09-21:
 *  the owner wanted the Add-provider control to match the app's dropdown
 *  language) — the same fuzzy-search + arrow-walk + Enter machine over
 *  the pi-ai provider table. Keep the environment variable below the
 *  provider name so both remain readable at large text sizes. */
export function ProviderMenuList({
	providers,
	onPick,
}: {
	providers: { id: string; envVar: string; label: string }[];
	onPick: (provider: { id: string; envVar: string; label: string }) => void;
}) {
	return <SearchMenuList
		items={providers}
		itemKey={p => p.id}
		searchTerms={p => [p.id, p.envVar, p.label]}
		compare={(a, b) => a.id.localeCompare(b.id)}
		isSelected={() => false}
		onPick={onPick}
		searchTestid="provider-search"
		listTestid="provider-list"
		optionTestid={p => `provider-option-${p.id.replace(/[^a-z0-9-]/gi, "_")}`}
		placeholder="Search providers…"
		empty="No providers match."
		renderItem={p => <>
			<span className="pref-model-name">{p.label}</span>
			<span className="pref-model-origin">{p.envVar}</span>
		</>}
	/>;
}

/** The reading-font dropdown's row set — the SAME fuzzy + arrow-walk +
 *  Enter machine over font families (appearance wave, 2026-09-26). The
 *  DEFAULT row (null) is a candidate like any family: it matches empty
 *  and "source"/"sans"/"default" queries, so an unfiltered list opens
 *  with the default first and a searched list drops it honestly — Enter
 *  can never pick a row that isn't on screen. Pure — exported for
 *  tests. */
export function fontMenuResults(query: string, families: string[], defaultFamily = "Source Sans 3"): Array<string | null> {
	const scored = families
		.map((f) => ({ f, s: fuzzyScore(query, f) }))
		.filter((r) => r.s !== null)
		.sort((a, b) => b.s! - a.s! || a.f.localeCompare(b.f))
		.map((r) => r.f);
	// The default row's searchable identity: the factory family + the
	// word "default" (the suffix it renders with).
	const defaultScore = fuzzyScore(query, defaultFamily, "default");
	if (query.trim() === "" || defaultScore !== null) return [null, ...scored];
	return scored;
}

/** The custom-family action row's decision (pure, 2026-09-26): a typed
 *  query that matches NO family becomes the "Use '<query>'" custom pick —
 *  a matching family is the better pick, so the action row only exists
 *  when there is nothing else to pick. Exported for tests. */
export function customFamilyFor(query: string, families: string[], defaultFamily = "Source Sans 3"): string | null {
	const trimmed = query.trim();
	if (trimmed === "") return null;
	return fontMenuResults(query, families, defaultFamily).length === 0 ? trimmed : null;
}

/** The reading-font dropdown body — ONE search field (owner ask
 *  2026-09-26: "why two?"): the fuzzy machine filters the families, and
 *  when nothing matches, a "Use '<query>'" action row commits the typed
 *  text as a custom family — the old separate custom input is gone, the
 *  search field absorbed its job. `families === undefined` is the
 *  enumerating state; the curated fallback arrives as plain families with
 *  a footer that says so honestly. */
export function FontMenuList({
	families,
	defaultFamily = "Source Sans 3",
	effectiveFamily,
	onPick,
	footer,
}: {
	/** Enumerated font families (already deduped/sorted by the caller);
	 *  undefined while the enumeration runs. */
	families: string[] | undefined;
	defaultFamily?: string;
	/** Null follows the selected theme. */
	effectiveFamily: string | null;
	/** Receives the pick: a family string, or null for the default. */
	onPick: (family: string | null) => void;
	/** Quiet footer note under the list. */
	footer?: string;
}) {
	const listId = useId();
	const [query, setQuery] = useState("");
	const [menuIdx, setMenuIdx] = useState<number | null>(null);
	const searchRef = useRef<HTMLInputElement>(null);
	const listRef = useRef<HTMLUListElement>(null);

	useEffect(() => {
		searchRef.current?.focus();
	}, []);

	useEffect(() => {
		if (menuIdx === null) return;
		listRef.current?.querySelector(`[data-idx="${menuIdx}"]`)?.scrollIntoView({ block: "nearest" });
	}, [menuIdx]);

	const results = fontMenuResults(query, families ?? [], defaultFamily);
	// The custom-family action row: only when a typed query matches
	// nothing (a matching family is the better pick). Enter picks it.
	const customFamily = customFamilyFor(query, families ?? [], defaultFamily);
	const walkable: Array<string | null> = customFamily !== null ? ["__custom__"] : results;

	return (
		<>
			<input
				ref={searchRef}
				data-testid="font-search"
				role="combobox"
				aria-label="Search fonts"
				aria-controls={listId}
				aria-expanded="true"
				aria-autocomplete="list"
				aria-activedescendant={menuIdx !== null && walkable[menuIdx] !== undefined ? `${listId}-${menuIdx}` : undefined}
				value={query}
				onChange={(e) => {
					setQuery(e.target.value);
					setMenuIdx(null); // new query → the walk restarts on Enter/↓
				}}
				onKeyDown={(e) => {
					if (e.nativeEvent.isComposing) return;
					if (e.key === "ArrowDown" || e.key === "ArrowUp") {
						e.preventDefault();
						e.stopPropagation();
						if (walkable.length === 0) return;
						setMenuIdx((i) =>
							e.key === "ArrowDown"
								? Math.min((i ?? -1) + 1, walkable.length - 1)
								: Math.max((i ?? walkable.length) - 1, 0),
						);
					} else if (e.key === "Enter") {
						const chosen = walkable[menuIdx ?? 0];
						if (chosen !== undefined) {
							e.preventDefault();
							e.stopPropagation();
							onPick(chosen === "__custom__" ? customFamily : chosen);
						}
					}
				}}
				placeholder="Search fonts…"
				className="lh-input mb-1.5 w-full rounded-lg border bg-background px-2 py-1.5 text-foreground outline-none focus:ring-1 focus:ring-ring"
			/>
			{!families && <div className="px-2 py-3 text-center text-muted-foreground">Loading fonts…</div>}
			<ul ref={listRef} id={listId} role="listbox" aria-label="Reading fonts" data-testid="font-list" className="flex max-h-72 flex-col overflow-y-auto px-1">
				{families &&
					results.map((family, i) => {
						const isDefault = family === null;
						const effective = isDefault ? effectiveFamily === null || effectiveFamily === defaultFamily : family === effectiveFamily;
						return (
							<li role="presentation" key={family ?? "__default"}>
								<button
									type="button"
									id={`${listId}-${i}`} role="option" aria-selected={effective} tabIndex={-1}
									data-highlighted={i === menuIdx || undefined}
									data-testid={isDefault ? "font-option-default" : `font-option-${family.replace(/[^a-z0-9-]/gi, "_")}`}
									data-idx={i}
									onClick={() => onPick(family)}
									className={`flex w-full items-center justify-between gap-3 rounded-lg px-2 py-1.5 text-left outline-none transition-colors hover:bg-muted ${
										i === menuIdx ? "bg-accent/40 ring-1 ring-inset ring-border" : ""
									}${effective && i !== menuIdx ? " bg-muted/60" : ""}`}
								>
									<span className="w-9 shrink-0 text-center text-lg leading-none" aria-hidden="true"
										style={{ fontFamily: readingFontStack(family ?? defaultFamily) }}>Aa</span>
									<span className="flex-1 truncate text-left text-card-foreground">{family ?? defaultFamily}</span>
									<span className="shrink-0 text-muted-foreground">{isDefault ? "default" : effective && <span aria-hidden>✓</span>}</span>
								</button>
							</li>
						);
					})}
				{families && customFamily !== null && (
					<li role="presentation">
						<button
							type="button"
							id={`${listId}-0`} role="option" aria-selected={false} tabIndex={-1}
							data-highlighted={menuIdx === 0 || undefined}
							data-testid="font-option-custom"
							data-idx={0}
							onClick={() => onPick(customFamily)}
							className={`flex w-full items-center justify-between gap-3 rounded-lg px-2 py-1.5 text-left outline-none transition-colors hover:bg-muted ${
								menuIdx === 0 ? "bg-accent/40 ring-1 ring-inset ring-border" : ""
							}`}
						>
							<span className="truncate text-card-foreground">Use “{customFamily}”</span>
							<span className="shrink-0 text-muted-foreground">custom</span>
						</button>
					</li>
				)}
			</ul>
			{footer && <div className="px-2 pt-1.5 text-xs text-muted-foreground">{footer}</div>}
		</>
	);
}
