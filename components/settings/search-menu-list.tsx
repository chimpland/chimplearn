"use client";

import { useEffect, useId, useRef, useState, type ReactNode, type RefObject } from "react";
import { fuzzyScore } from "@/src/core";

/** The model picker's search, arrow-walk, row styling and scrolling machine.
 * Models and dictation languages supply only their catalog and row content.
 * The caller owns the shared MenuShell and dismissal behavior. */
export function SearchMenuList<T>({
	items, itemKey, searchTerms, compare, prioritize, isSelected, onPick, renderItem,
	searchTestid, listTestid, optionTestid, placeholder, ariaLabel, loading, empty, emptyAction,
	disabled = false, group,
}: {
	items: readonly T[] | undefined;
	itemKey: (item: T) => string;
	searchTerms: (item: T) => string[];
	compare?: (a: T, b: T) => number;
	/** Optional grouping key: items it answers true for sort ahead of the
	 *  rest, fuzzy rank still deciding within each group (a stable partition,
	 *  never a filter — nothing is hidden). */
	prioritize?: (item: T) => boolean;
	isSelected: (item: T) => boolean;
	onPick: (item: T) => void;
	renderItem: (item: T) => ReactNode;
	searchTestid: string;
	listTestid: string;
	optionTestid: (item: T) => string;
	placeholder: string;
	ariaLabel?: string;
	loading?: string;
	empty: string;
	/** Optional button under the no-match line. Down enters it and the
	 *  caller can return focus to search without a native Tab traversal. */
	emptyAction?: (buttonRef: RefObject<HTMLButtonElement | null>, focusSearch: () => void) => ReactNode;
	disabled?: boolean;
	/** A scope change restarts keyboard navigation without losing the query. */
	group?: string;
}) {
	const listId = useId();
	const [query, setQuery] = useState("");
	const [menuIdx, setMenuIdx] = useState<number | null>(null);
	const searchRef = useRef<HTMLInputElement>(null);
	const emptyActionRef = useRef<HTMLButtonElement>(null);
	const listRef = useRef<HTMLUListElement>(null);
	const focusSearch = () => searchRef.current?.focus();

	useEffect(() => { searchRef.current?.focus(); }, []);
	useEffect(() => {
		setMenuIdx(null);
		if (listRef.current) listRef.current.scrollTop = 0;
	}, [group, query]);
	useEffect(() => {
		if (menuIdx === null) return;
		listRef.current?.querySelector(`[data-idx="${menuIdx}"]`)?.scrollIntoView({ block: "nearest" });
	}, [menuIdx]);

	const results = (items ?? [])
		.map((item) => ({ item, score: fuzzyScore(query, ...searchTerms(item)) }))
		.filter((result) => result.score !== null)
		.sort(
			(a, b) =>
				(prioritize ? Number(prioritize(b.item)) - Number(prioritize(a.item)) : 0) ||
				b.score! - a.score! ||
				(compare?.(a.item, b.item) ?? 0),
		)
		.map(({ item }) => item);

	return <>
		<input
			type="text"
			ref={searchRef}
			data-testid={searchTestid}
			role="combobox"
			aria-label={ariaLabel ?? placeholder}
			aria-expanded="true"
			aria-controls={listId}
			aria-autocomplete="list"
			aria-activedescendant={menuIdx !== null && results[menuIdx] !== undefined ? `${listId}-${menuIdx}` : undefined}
			value={query}
			disabled={disabled}
			onChange={(event) => { setQuery(event.target.value); setMenuIdx(null); }}
			onKeyDown={(event) => {
				if (event.nativeEvent.isComposing) return;
				if (event.key === "PageDown" || event.key === "PageUp") {
					const list = listRef.current;
					if (list && list.scrollHeight > list.clientHeight) {
						event.preventDefault();
						event.stopPropagation();
						list.scrollTop += list.clientHeight * (event.key === "PageDown" ? .85 : -.85);
					}
					return;
				}
				if (event.key === "ArrowDown" || event.key === "ArrowUp") {
					event.preventDefault();
					event.stopPropagation();
					if (disabled) return;
					if (results.length === 0) {
						const action = emptyActionRef.current;
						if (event.key === "ArrowDown" && action && !action.disabled) action.focus();
						return;
					}
					setMenuIdx((i) => event.key === "ArrowDown"
						? Math.min((i ?? -1) + 1, results.length - 1)
						: Math.max((i ?? results.length) - 1, 0));
				} else if (event.key === "Enter") {
					const chosen = results[menuIdx ?? 0];
					if (!disabled && chosen !== undefined) {
						event.preventDefault();
						event.stopPropagation();
						onPick(chosen);
					}
				}
			}}
			placeholder={placeholder}
			className="lh-input mb-1.5 w-full rounded-lg border bg-background px-2 py-1.5 text-foreground outline-none focus:ring-1 focus:ring-ring"
		/>
		{!items && loading && <div role="status" className="px-2 py-3 text-center text-muted-foreground">{loading}</div>}
		{items && results.length === 0 && <div className="px-2 py-3 text-center text-muted-foreground"><span aria-live="polite">{empty}</span>{!disabled && emptyAction?.(emptyActionRef, focusSearch)}</div>}
		<ul id={listId} role="listbox" aria-label={ariaLabel ?? placeholder} ref={listRef} data-testid={listTestid} className="flex max-h-72 flex-col overflow-y-auto px-1">
			{results.map((item, i) => <li role="presentation" key={itemKey(item)}>
				<button
					type="button"
					id={`${listId}-${i}`}
					role="option"
					aria-selected={isSelected(item)}
					tabIndex={-1}
					data-highlighted={i === menuIdx || undefined}
					data-testid={optionTestid(item)}
					data-idx={i}
					disabled={disabled}
					onClick={() => onPick(item)}
					className={`flex w-full flex-col gap-0.5 rounded-lg px-2 py-1.5 text-left outline-none transition-colors hover:bg-muted ${
						i === menuIdx ? "bg-accent/40 ring-1 ring-inset ring-border" : ""
					}${isSelected(item) && i !== menuIdx ? " bg-muted/60" : ""}`}
				>{renderItem(item)}</button>
			</li>)}
		</ul>
	</>;
}
