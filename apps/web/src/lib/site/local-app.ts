import { redirect } from "@tanstack/react-router";

export const localApp = import.meta.env.VITE_LOCAL_APP === "true";

const SITE_ROUTES = new Set([
  "/",
  "/about",
  "/contact",
  "/developers",
  "/download",
  "/home",
  "/pricing",
  "/privacy",
  "/terms",
  "/_dashboard",
  "/settings",
]);

export const enterLocalApp = (
  pathname: string,
  routeIds: readonly string[]
) => {
  if (
    localApp &&
    (routeIds.some((id) => SITE_ROUTES.has(id)) ||
      pathname === "/desktop" ||
      pathname.startsWith("/desktop/"))
  ) {
    throw redirect({ to: "/w", replace: true });
  }
};
