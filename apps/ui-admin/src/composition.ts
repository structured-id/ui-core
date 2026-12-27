/**
 * What a console is composed from, apart from any console's own pages and
 * API clients: the layout, and the routes and menu built from one selection
 * of sections. An application with a session of its own imports this entry
 * (`@structured-id/ui-admin/composition`) and brings its own sections.
 */
import type { RouteRecordRaw } from "vue-router";

/** A part of a console: its pages and the menu entry that opens them. */
export interface ConsoleSection {
  /**
   * The section's pages, relative to the console's base. The menu entry
   * opens the first one, so it takes no parameters.
   */
  pages: [RouteRecordRaw, ...RouteRecordRaw[]];
  /** The menu entry's icon and label. */
  icon: string;
  label: string;
  /** The heading the entry is listed under; "Administration" without one. */
  group?: string;
}

/** A menu entry; `to` is relative to the console's base. */
export interface ConsoleNavLink {
  to: string;
  icon: string;
  label: string;
}

/** Menu entries under one heading. */
export interface ConsoleNavGroup {
  label: string;
  links: ConsoleNavLink[];
}

/**
 * The pages and the menu of exactly the `sections` selected. Entries keep
 * the order of the sections, headings the order they first appear in.
 */
export function composeConsole(sections: ConsoleSection[]): {
  pages: RouteRecordRaw[];
  nav: ConsoleNavGroup[];
} {
  const groups = new Map<string, ConsoleNavLink[]>();
  for (const { pages, icon, label, group = "Administration" } of sections) {
    const link = { to: `/${pages[0].path}`, icon, label };
    const links = groups.get(group);
    if (links) links.push(link);
    else groups.set(group, [link]);
  }
  return {
    pages: sections.flatMap((section) => section.pages),
    nav: [...groups].map(([label, links]) => ({ label, links })),
  };
}

export { default as ConsoleLayout } from "./layouts/ConsoleLayout.vue";
