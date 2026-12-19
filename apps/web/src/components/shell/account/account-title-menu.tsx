import { isLocalUsernameEmail } from "@avazal/schema/local-username";
import { ChevronIcon } from "@avazal/ui/components/icons/menu-icons";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuTrigger,
} from "@avazal/ui/components/overlays/dropdown-menu";
import { FOCUS_RING } from "@avazal/ui/lib/keyboard/focus";
import { cn } from "@avazal/ui/lib/utils";
import {
  AccountMenuItems,
  type SidebarUserInfo,
} from "@/components/shell/account/account-menu-items";

export function AccountTitleMenu({
  user,
}: {
  readonly user: SidebarUserInfo | null;
}) {
  if (user === null) {
    return <span aria-hidden className="h-7" />;
  }
  return (
    <DropdownMenu>
      <DropdownMenuTrigger
        className={cn(
          "flex h-7 min-w-0 items-center gap-1.5 rounded-control px-2 outline-none hover:bg-chip",
          FOCUS_RING,
          "data-popup-open:bg-chip"
        )}
        data-design="account-title"
      >
        <span className="truncate font-semibold text-ink text-label leading-4">
          {isLocalUsernameEmail(user.email) ? user.name : user.email}
        </span>
        <ChevronIcon className="size-3 shrink-0 text-ink-faint" />
      </DropdownMenuTrigger>
      <DropdownMenuContent align="start" className="w-60">
        <AccountMenuItems user={user} />
      </DropdownMenuContent>
    </DropdownMenu>
  );
}
