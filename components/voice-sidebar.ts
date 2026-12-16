import { useCallback, useEffect, useRef, useState, type Dispatch, type SetStateAction } from "react";
import { usePathname } from "next/navigation";

export function useSidebarWindow(desktop: boolean, threshold: number, key: string, setOpen: Dispatch<SetStateAction<boolean>>) {
	const [narrow, setNarrow] = useState(false);
	const [drawer, setDrawer] = useState(false);
	const route = usePathname();
	useEffect(()=>setDrawer(false),[route]);
	// Narrow-window auto-close/auto-restore (see threshold note):
	// fires only on actual resizes — a boolean compare, no layout work.
	// Both this and the mount effect land before the first paint, so a
	// narrow window never flashes the open sidebar on load.
	useEffect(() => {
		const onResize = () => {
			const compact = window.innerWidth < (desktop ? threshold : 680);
			if (!compact) setDrawer(false);
			setNarrow(compact);
		};
		onResize();
		window.addEventListener("resize", onResize);
		return () => window.removeEventListener("resize", onResize);
	}, [desktop, threshold]);

	const toggle = useCallback(() => {
		// Opening while narrow (auto-closed, or the user's own closed-at-
		// narrow): ask the shell to widen to the threshold — the resize
		// listener flips `narrow` and the sidebar appears. The preference
		// persists like any other open, so a restart at a narrow width
		// still auto-restores when widened.
		// When auto-hidden, the preference may already be open. Either
		// way the visible control says "Open sidebar".
		if (narrow) {
			if (!desktop) {
				setDrawer(visible=>!visible);
				return;
			}
			localStorage.setItem(key, "1");
			setOpen(true);
			// Request the threshold in CSS pixels, so a zoomed window
			// grows enough for the sidebar to appear.
			window.lh?.expandWindow(threshold);
			return;
		}
		setOpen((v) => {
			localStorage.setItem(key, v ? "0" : "1");
			return !v;
		});
	}, [desktop, key, narrow, setOpen, threshold]);

	return { narrow, drawer, toggle };
}

export function useDrawerFocus(drawer: boolean, open: boolean) {
	const drawerFocus = useRef(false);
	const closeButton = useRef<HTMLButtonElement>(null);
	useEffect(()=>{
		if (drawer) closeButton.current?.focus({preventScroll:true});
		else if (drawerFocus.current && !open && (document.activeElement === document.body || document.activeElement?.closest("aside.sidebar-motion"))) {
			document.querySelector<HTMLButtonElement>('[aria-label="Open sidebar"]')?.focus({preventScroll:true});
		}
		drawerFocus.current = drawer;
	},[drawer,open]);
	return closeButton;
}
