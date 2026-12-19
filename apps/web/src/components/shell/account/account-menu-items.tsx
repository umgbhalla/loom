import { isLocalUsernameEmail } from "@avazal/schema/local-username";
import {
  DropdownMenuGroup,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuShortcut,
} from "@avazal/ui/components/overlays/dropdown-menu";
import { useMetaKeyLabel } from "@avazal/ui/hooks/keyboard/use-meta-key-label";
import { MENU_HINT, MENU_ICON } from "@avazal/ui/lib/popup";
import { KeyboardIcon } from "@phosphor-icons/react";
import { useNavigate } from "@tanstack/react-router";
import {
  AccountBellIcon,
  AccountSignOutIcon,
  AccountSlidersIcon,
} from "@/components/shell/account/account-menu-icons";
import {
  AccountSwitcher,
  type SwitcherOpenState,
} from "@/components/shell/account/account-switcher";
import { startSignOut } from "@/errors/show-error-toast";
import { hintOf } from "@/keyboard/keyboard-store";
import { useOpenTab } from "@/tabs/navigation/use-open-tab";
import { isSettingsTab, settingsTab } from "@/tabs/store/tab-schema";
import { openTabs } from "@/tabs/store/tab-store";

export interface SidebarUserInfo {
  readonly email: string;
  readonly image?: string | null | undefined;
  readonly name: string;
}

export function AccountMenuItems({
  switcher,
  user,
}: {
  readonly switcher?: SwitcherOpenState;
  readonly user: SidebarUserInfo | null;
}) {
  const openTab = useOpenTab();
  const navigate = useNavigate();
  const mod = useMetaKeyLabel();
  return (
    <>
      <DropdownMenuGroup>
        <DropdownMenuItem
          onClick={() =>
            openTab(openTabs().find(isSettingsTab) ?? settingsTab("profile"))
          }
        >
          <AccountSlidersIcon />
          <span className="flex-1">Settings</span>
          <DropdownMenuShortcut>
            {hintOf("settings.open", mod)}
          </DropdownMenuShortcut>
        </DropdownMenuItem>
        <DropdownMenuItem
          onClick={() => {
            navigate({ to: "/w/settings/notifications" }).catch(
              () => undefined
            );
          }}
        >
          <AccountBellIcon />
          <span className="flex-1">Notifications</span>
        </DropdownMenuItem>
        <DropdownMenuItem
          onClick={() => {
            navigate({ to: "/w/settings/keyboard" }).catch(() => undefined);
          }}
        >
          <KeyboardIcon className={MENU_ICON} />
          <span className="flex-1">Keyboard shortcuts</span>
          <DropdownMenuShortcut>
            {hintOf("help.toggle", mod)}
          </DropdownMenuShortcut>
        </DropdownMenuItem>
        <AccountSwitcher
          currentEmail={user?.email ?? null}
          openState={switcher}
        />
      </DropdownMenuGroup>
      <DropdownMenuSeparator />
      <DropdownMenuItem onClick={startSignOut}>
        <AccountSignOutIcon />
        <span className="shrink-0">Sign out</span>
        {user === null || isLocalUsernameEmail(user.email) ? null : (
          <span className={MENU_HINT}>{user.email}</span>
        )}
      </DropdownMenuItem>
    </>
  );
}
