import { isLocalUsernameEmail } from "@avazal/schema/local-username";
import { AccountMenuHeader } from "@/components/shell/account/account-menu-header";
import type { SidebarUserInfo } from "@/components/shell/account/account-menu-items";
import { useWorkspaces } from "@/components/shell/account/use-workspaces";

export function UserMenuHeader({
  user,
}: {
  readonly user: SidebarUserInfo | null;
}) {
  const workspace = useWorkspaces().active?.name ?? null;
  if (user === null) {
    return null;
  }
  return (
    <AccountMenuHeader
      detail={workspace}
      email={user.email}
      image={user.image ?? null}
      name={
        isLocalUsernameEmail(user.email) ? user.name : user.name || user.email
      }
    />
  );
}
