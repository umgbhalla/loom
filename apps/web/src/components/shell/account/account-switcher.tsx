import { isLocalUsernameEmail } from "@avazal/schema/local-username";
import {
  DropdownMenuGroup,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuSub,
  DropdownMenuSubContent,
  DropdownMenuSubTrigger,
} from "@avazal/ui/components/overlays/dropdown-menu";
import { MENU_ICON } from "@avazal/ui/lib/popup";
import { cn } from "@avazal/ui/lib/utils";
import {
  CheckIcon,
  PlusIcon,
  SignOutIcon,
  UserSwitchIcon,
} from "@phosphor-icons/react";
import type { KeyboardEvent } from "react";
import { ContactAvatar } from "@/contacts/contact-avatar";
import {
  startAddAccount,
  startSignOutAll,
  startSwitchAccount,
} from "@/errors/show-error-toast";
import type { DeviceAccount } from "@/lib/auth/device-accounts";
import { useDeviceAccounts } from "@/lib/auth/use-device-accounts";

const MAX_NUMBERED_ACCOUNTS = 9;

const switchTo = (account: DeviceAccount) => {
  if (!account.active) {
    startSwitchAccount(account.token);
  }
};

export interface SwitcherOpenState {
  readonly onOpenChange: (open: boolean) => void;
  readonly open: boolean;
}

export function AccountSwitcher({
  className,
  currentEmail = null,
  openState,
  rowClassName,
}: {
  readonly className?: string;
  readonly currentEmail?: string | null;
  readonly openState?: SwitcherOpenState | undefined;
  readonly rowClassName?: string;
}) {
  const accounts = useDeviceAccounts();
  const isCurrent = (account: DeviceAccount) =>
    account.active || account.email === currentEmail;
  const switchByNumber = (event: KeyboardEvent<HTMLDivElement>) => {
    const index = Number.parseInt(event.key, 10) - 1;
    const account = accounts[index];
    if (index >= MAX_NUMBERED_ACCOUNTS || !account) {
      return;
    }
    event.preventDefault();
    switchTo(account);
  };
  return (
    <DropdownMenuSub
      onOpenChange={openState?.onOpenChange}
      open={openState?.open}
    >
      <DropdownMenuSubTrigger className={rowClassName}>
        <UserSwitchIcon className={MENU_ICON} />
        <span className="flex-1">Switch account</span>
      </DropdownMenuSubTrigger>
      <DropdownMenuSubContent
        className={cn("w-64", className)}
        data-design="accounts-menu"
        onKeyDown={switchByNumber}
      >
        <DropdownMenuGroup>
          {accounts.map((account) => (
            <DropdownMenuItem
              className={cn(rowClassName, isCurrent(account) && "text-ink")}
              key={account.token}
              onClick={() => switchTo(account)}
            >
              <ContactAvatar
                className="rounded-xs"
                email={account.email}
                image={account.image}
                name={account.name}
                owner={isCurrent(account)}
                size={16}
              />
              <span className="min-w-0 flex-1 truncate">
                {isLocalUsernameEmail(account.email)
                  ? account.name
                  : account.email}
              </span>
              {isCurrent(account) ? (
                <CheckIcon aria-label="Signed in" className={MENU_ICON} />
              ) : null}
            </DropdownMenuItem>
          ))}
        </DropdownMenuGroup>
        {accounts.length > 0 ? <DropdownMenuSeparator /> : null}
        <DropdownMenuItem
          className={cn(rowClassName, "text-ink-muted")}
          onClick={startAddAccount}
        >
          <PlusIcon className={MENU_ICON} />
          Add account
        </DropdownMenuItem>
        {accounts.length > 1 ? (
          <DropdownMenuItem
            className={cn(rowClassName, "text-ink-muted")}
            onClick={startSignOutAll}
          >
            <SignOutIcon className={MENU_ICON} />
            Sign out of all accounts
          </DropdownMenuItem>
        ) : null}
      </DropdownMenuSubContent>
    </DropdownMenuSub>
  );
}
