import { usePathname, useSearchParams } from "next/navigation";
import type { ComponentProps } from "react";

/** The page's address, and the same page with some of its query changed. */
export function useHere() {
  const pathname = usePathname();
  const search = useSearchParams();
  function at(changes: Record<string, string | null>, path = pathname) {
    const query = new URLSearchParams(path === pathname ? search : undefined);
    for (const [name, value] of Object.entries(changes)) {
      if (value === null) query.delete(name);
      else query.set(name, value);
    }
    return path + (query.size ? `?${query}` : "");
  }
  return { pathname, search, at };
}

/** Changes the query without leaving the page or its scroll position. */
export function swap(href: string, replace = false) {
  window.history[replace ? "replaceState" : "pushState"](null, "", href);
}

/** A link to the same page with another query. */
export function Swap({ href, onClick, ...props }: ComponentProps<"a"> & { href: string }) {
  return (
    <a
      href={href}
      {...props}
      onClick={(event) => {
        onClick?.(event);
        const { defaultPrevented, button, metaKey, ctrlKey, shiftKey, altKey } = event;
        if (defaultPrevented || button || metaKey || ctrlKey || shiftKey || altKey) return;
        event.preventDefault();
        swap(href);
      }}
    />
  );
}

/**
 * Keeps an open entry open after a change to one of its items, which can give
 * that item an entry of its own. Does nothing once the person opened another.
 */
export function follow(items: string[], changed: string) {
  const { pathname, search } = window.location;
  const query = new URLSearchParams(search);
  if (!items.includes(query.get("item") ?? "")) return;
  query.set("item", changed);
  swap(`${pathname}?${query}`, true);
}
