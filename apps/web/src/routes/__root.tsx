/// <reference types="vite/client" />

import { legacyWorkspaceHref } from "@avazal/schema/public/workspace-path";
import { THEME_BOOT_SCRIPT } from "@avazal/ui/lib/theme/themes";
import { createRootRouteWithContext, redirect } from "@tanstack/react-router";
import "@fontsource-variable/fraunces";
import { RouteError } from "@/components/errors/route-error";
import { RouteNotFound } from "@/components/errors/route-not-found";
import { RootDocument } from "@/components/layout/root-document";
import { showLedgerInbox } from "@/ledger/components/shell/dashboard-pages";
import { leavePendingBoard } from "@/ledger/lib/pending-boards";
import { hasSessionCookie } from "@/lib/auth/session-cookie";
import { FONT_FACES, FONT_PRELOADS } from "@/lib/fonts";
import { leaveDemo } from "@/lib/site/demo-site";
import { ICON_LINKS } from "@/lib/site/icon-links";
import { enterLocalApp, localApp } from "@/lib/site/local-app";
import { PRODUCT_DESCRIPTION } from "@/lib/site/public-site";
import { reloadOnStaleChunk } from "@/lib/stale-chunk-reload";
import "../styles/globals.css";

if (typeof window !== "undefined") {
  reloadOnStaleChunk(window);
}

export const Route = createRootRouteWithContext<{
  isInitialLoad: () => boolean;
}>()({
  beforeLoad: ({ location, matches }) => {
    const routeIds = matches.map(({ routeId }) => routeId);
    enterLocalApp(location.pathname, routeIds);
    leaveDemo(location.href, routeIds);
    leavePendingBoard(location.pathname);
    const moved = legacyWorkspaceHref(
      location.pathname,
      location.searchStr,
      showLedgerInbox
    );
    if (moved !== null) {
      throw redirect({
        href: location.hash ? `${moved}#${location.hash}` : moved,
        replace: true,
      });
    }
  },
  loader: () => ({ sessionCookie: hasSessionCookie() }),
  shouldReload: false,
  head: () => ({
    meta: [
      { charSet: "utf-8" },
      { name: "viewport", content: "width=device-width, initial-scale=1" },
      { title: localApp ? "Loom" : "Avazal" },
      ...(localApp
        ? []
        : [{ name: "description", content: PRODUCT_DESCRIPTION }]),
    ],
    links: [...FONT_PRELOADS, ...ICON_LINKS],
    scripts: [{ children: THEME_BOOT_SCRIPT }],
    styles: [{ children: FONT_FACES }],
  }),
  shellComponent: RootDocument,
  errorComponent: RouteError,
  notFoundComponent: RouteNotFound,
});
