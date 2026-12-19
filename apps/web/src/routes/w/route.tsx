import {
  SIGN_IN_ERROR_PARAM,
  WORKSPACE_PATHS,
} from "@avazal/schema/public/workspace-path";
import {
  PaneScopeContext,
  usePaneScope,
} from "@avazal/ui/lib/state/pane-scope";
import {
  createFileRoute,
  Outlet,
  useLocation,
  useMatch,
} from "@tanstack/react-router";
import { lazy, Suspense } from "react";
import { useSlackLinks } from "@/chat/connect/use-slack-links";
import { DesktopSignIn } from "@/components/auth/desktop-sign-in";
import { WorkspaceUnavailable } from "@/components/auth/workspace-unavailable";
import { SlackStep } from "@/components/onboarding/slack-step";
import { SignInCard } from "@/components/shared/sign-in-card";
import { AppCommandMenu } from "@/components/shell/command-menu/app-command-menu";
import { AppKeys } from "@/keyboard/app-keys";
import { authClient } from "@/lib/auth/auth-client";
import { currentSession } from "@/lib/auth/get-session";
import { useRefreshAfterLink } from "@/lib/auth/use-refresh-after-link";
import { desktop } from "@/lib/desktop/desktop";
import { useDesktopBadge } from "@/lib/desktop/use-desktop-badge";
import { useDesktopTabKeys } from "@/lib/desktop/use-desktop-tab-keys";
import { useDownloadToasts } from "@/lib/desktop/use-download-toasts";
import { usePressNavigation } from "@/lib/input/use-press-navigation";
import { localApp } from "@/lib/site/local-app";
import { useNotices } from "@/notices/use-notices";
import { validatePaneSearch } from "@/objects/object-pane-search";
import { useNeedsSlack } from "@/onboarding/use-needs-slack";
import { PaneDrag } from "@/panes/drag/pane-drag";
import { LinkMenu } from "@/panes/link-menu";
import { PaneKeys } from "@/panes/pane-keys";
import { MAIN_SCOPE } from "@/panes/pane-scopes";
import { useTransferNotices } from "@/settings/agents/use-transfer-notices";
import { useRememberTimeZone } from "@/settings/scheduling/use-remember-time-zone";
import { useForgetHiddenAppTabs } from "@/tabs/navigation/use-forget-hidden-app-tabs";
import { useLaunchNewTab } from "@/tabs/navigation/use-launch-new-tab";
import { useTabNavigation } from "@/tabs/navigation/use-tab-navigation";
import { ViewableNoAccess } from "@/viewables/viewable-access";

const DemoOverlay = import.meta.env.DEV
  ? lazy(() => import("@/components/dev/demo/demo-overlay"))
  : null;

const SIGN_IN_TITLE = localApp ? "Sign in to Loom" : "Sign in to Avazal";

export const Route = createFileRoute("/w")({
  validateSearch: validatePaneSearch,
  beforeLoad: () => currentSession(),
  component: AuthedLayout,
});

function AuthedLayout() {
  return usePaneScope().inPane ? <Outlet /> : <WindowLayout />;
}

function WindowLayout() {
  const { session } = Route.useRouteContext();
  const live = authClient.useSession();
  const invitation = useMatch({
    from: "/w/accept-invite/$invitationId",
    shouldThrow: false,
    select: (match) => match.params.invitationId,
  });
  const viewableId = useMatch({
    from: "/w/$workspace/v/$id",
    shouldThrow: false,
    select: (match) => match.params.id,
  });
  const workspaceReady = session === "signedIn" && Boolean(live.data);
  const memberUserId = session === "noOrganization" ? null : live.data?.user.id;
  useRememberTimeZone(memberUserId ?? undefined);
  useSlackLinks();
  useDesktopBadge();
  useDownloadToasts();
  useNotices(memberUserId ?? null);
  useTransferNotices(memberUserId ?? null);
  useDesktopTabKeys();
  usePressNavigation();
  useTabNavigation();
  useForgetHiddenAppTabs();
  useRefreshAfterLink();
  useLaunchNewTab(workspaceReady);
  const isChatEntry = useLocation({
    select: ({ pathname, search, hash }) =>
      !localApp &&
      (pathname === WORKSPACE_PATHS.chat ||
        pathname === `${WORKSPACE_PATHS.chat}/`) &&
      hash === "" &&
      Object.keys(search).every((key) => key === SIGN_IN_ERROR_PARAM),
  });
  const needsSlack = useNeedsSlack(workspaceReady && isChatEntry);
  const endedHere = !(live.isPending || live.error || live.data);
  if (session === "signedOut" || endedHere) {
    if (desktop !== null) {
      return <DesktopSignIn />;
    }
    return viewableId === undefined ? (
      <SignInCard
        body="You’ll land back here after signing in."
        title={SIGN_IN_TITLE}
      />
    ) : (
      <SignInCard
        body="Only people it’s shared with can open it. You’ll land back here after signing in."
        title="Sign in to view this"
      />
    );
  }
  if (session === "noOrganization") {
    if (invitation !== undefined) {
      return <Outlet />;
    }
    return viewableId === undefined ? (
      <WorkspaceUnavailable />
    ) : (
      <div className="flex h-dvh flex-col">
        <ViewableNoAccess id={viewableId} />
      </div>
    );
  }
  if (needsSlack) {
    return <SlackStep />;
  }
  return (
    <>
      <PaneScopeContext value={MAIN_SCOPE}>
        <Outlet />
      </PaneScopeContext>
      <AppKeys />
      <PaneKeys />
      <LinkMenu />
      <PaneDrag />
      <AppCommandMenu />
      {DemoOverlay === null ? null : (
        <Suspense>
          <DemoOverlay />
        </Suspense>
      )}
    </>
  );
}
