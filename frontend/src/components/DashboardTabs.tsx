import { Menu, MenuButton, MenuItem, MenuItems } from "@headlessui/react";
import { Menu as MenuIcon } from "lucide-react";
import { type KeyboardEvent, type MouseEvent, useLayoutEffect, useRef, useState } from "react";
import { visibleTabs } from "./tabLayout";

type Tab = readonly [string, string];

/** Keep the selected tab visible as other tabs move into the overflow menu. */
export function DashboardTabs({
  tabs,
  selected,
  reviewCount,
  onSelect,
}: {
  tabs: readonly Tab[];
  selected: string;
  reviewCount: number;
  onSelect: (id: string) => void;
}) {
  const measure = useRef<HTMLDivElement>(null);
  const focusSelection = useRef(false);
  const current = tabs.findIndex(([id]) => id === selected);
  const [layout, setLayout] = useState<{
    widths: number[];
    available: number;
    menu: number;
    gap: number;
  }>();
  const label = ([id, text]: Tab) => (id === "review" ? `${text} (${reviewCount})` : text);

  useLayoutEffect(() => {
    const row = measure.current;
    if (!row) {
      return;
    }
    const items = Array.from(row.children);
    /** Measure the full labels independently of the current overflow menu. */
    const measureTabs = () => {
      setLayout({
        widths: items.slice(0, tabs.length).map((item) => item.getBoundingClientRect().width),
        available: row.getBoundingClientRect().width,
        menu: items[tabs.length].getBoundingClientRect().width,
        gap: parseFloat(getComputedStyle(row).columnGap),
      });
    };
    measureTabs();
    // Observe label changes, including the review count, as well as available width.
    const observer = new ResizeObserver(measureTabs);
    observer.observe(row);
    for (const item of items) {
      observer.observe(item);
    }
    return () => observer.disconnect();
  }, [tabs.length]);

  useLayoutEffect(() => {
    // The destination might have been in the menu before this keyboard action.
    if (focusSelection.current) {
      focusSelection.current = false;
      document.getElementById(`tab-${selected}`)?.focus({ preventScroll: true });
    }
  }, [selected]);

  function navigate(event: KeyboardEvent) {
    const moves: Record<string, number> = {
      ArrowLeft: (current + tabs.length - 1) % tabs.length,
      ArrowRight: (current + 1) % tabs.length,
      Home: 0,
      End: tabs.length - 1,
      " ": current,
    };
    const index = moves[event.key];
    if (index == null) {
      return;
    }
    event.preventDefault();
    const id = tabs[index][0];
    focusSelection.current = id !== selected;
    onSelect(id);
  }

  function activate(event: MouseEvent, id: string) {
    if (event.ctrlKey || event.altKey || event.shiftKey || event.metaKey) {
      return;
    }
    event.preventDefault();
    onSelect(id);
  }

  const visible = layout
    ? visibleTabs(layout.widths, current, layout.available, layout.menu, layout.gap)
    : new Set([current]);
  const overflow = tabs.filter((_, index) => !visible.has(index));
  return (
    <div className="relative flex gap-1 text-sm font-semibold">
      {/* Measure natural label widths independently of the current overflow selection. */}
      <div
        ref={measure}
        aria-hidden="true"
        className="invisible absolute inset-x-0 flex h-0 gap-1 overflow-hidden whitespace-nowrap"
      >
        {tabs.map((tab) => (
          <span key={tab[0]} className="shrink-0 px-3">
            {label(tab)}
          </span>
        ))}
        <span className="w-11 shrink-0" />
      </div>
      <div
        role="tablist"
        aria-label="Dashboard sections"
        onKeyDown={navigate}
        className="flex min-w-0 flex-1 gap-1"
      >
        {tabs.map((tab, index) => {
          const id = tab[0];
          return (
            <a
              key={id}
              id={`tab-${id}`}
              href={`#${id}`}
              role="tab"
              aria-controls={id}
              hidden={!visible.has(index)}
              aria-selected={selected === id}
              tabIndex={selected === id ? 0 : -1}
              onClick={(event) => activate(event, id)}
              className={
                (visible.size === 1 ? "truncate " : "") +
                "flex-1 rounded-lg px-3 py-2.5 text-center whitespace-nowrap text-muted hover:bg-paper aria-selected:bg-brand aria-selected:text-white"
              }
            >
              {label(tab)}
            </a>
          );
        })}
      </div>
      {overflow.length > 0 && (
        <Menu>
          <MenuButton
            aria-label="More dashboard sections"
            title="More sections"
            className="flex w-11 shrink-0 items-center justify-center rounded-lg text-brand hover:bg-paper data-open:bg-emerald-50"
          >
            <MenuIcon size={21} aria-hidden />
          </MenuButton>
          <MenuItems
            anchor={{ to: "bottom end", gap: 6, padding: 10 }}
            modal={false}
            className="z-30 w-64 max-w-[calc(100vw-1.25rem)] overflow-y-auto rounded-xl border border-line bg-white p-1.5 shadow-lg focus:outline-none"
          >
            {overflow.map((tab) => (
              <MenuItem key={tab[0]}>
                {({ close }) => (
                  <a
                    href={`#${tab[0]}`}
                    onClick={(event) => {
                      close();
                      activate(event, tab[0]);
                    }}
                    className="block rounded-lg px-3 py-3 text-sm text-ink data-focus:bg-emerald-50 data-focus:text-brand"
                  >
                    {label(tab)}
                  </a>
                )}
              </MenuItem>
            ))}
          </MenuItems>
        </Menu>
      )}
    </div>
  );
}
