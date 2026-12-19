import {
  type OrganizationRole,
  parseOrganizationRole,
} from "@avazal/schema/access/org-permissions";
import { isLocalUsernameEmail } from "@avazal/schema/local-username";
import { List } from "@avazal/ui/components/list/list";
import { SettingsLane } from "@/components/settings/layout/settings-lane";
import { MemberRoleSelect } from "@/components/settings/members/member-role-select";
import { RemoveMemberButton } from "@/components/settings/members/remove-member-button";
import { ContactAvatar } from "@/contacts/contact-avatar";
import type { OrganizationMember } from "@/settings/api/settings-queries";
import { memberAccess } from "@/settings/members/member-access";
import type { MemberActions } from "@/settings/members/use-members";

export function MemberRow({
  actions,
  me,
  member,
  myRole,
  removeLane,
}: {
  readonly actions: MemberActions;
  readonly me: string;
  readonly member: OrganizationMember;
  readonly myRole: OrganizationRole;
  readonly removeLane: boolean;
}) {
  const role = parseOrganizationRole(member.role);
  const access = memberAccess({
    me,
    myRole,
    target: { role, userId: member.userId },
  });
  const local = isLocalUsernameEmail(member.user.email);
  const name = local ? member.user.name : member.user.name || member.user.email;
  return (
    <List.Row>
      <ContactAvatar
        className="size-7.5"
        email={member.user.email}
        image={member.user.image}
        name={name}
        size={28}
      />
      <List.Content>
        <List.Title>
          <span className="font-medium text-ink">{name}</span>
          {member.userId === me ? (
            <span className="pl-1.5 text-ink-faint text-xs leading-4">You</span>
          ) : null}
        </List.Title>
        {local ? null : (
          <List.Description>
            <span className="block truncate text-ink-muted">
              {member.user.email}
            </span>
          </List.Description>
        )}
      </List.Content>
      <SettingsLane kind="control">
        <div className="flex items-center gap-1">
          <MemberRoleSelect
            label={`Role for ${name}`}
            onChange={(next) =>
              actions.changeRole(member.id, next).catch(() => undefined)
            }
            options={access.roleOptions}
            value={role}
          />
          {access.canRemove ? (
            <RemoveMemberButton
              name={name}
              onRemove={() => actions.remove(member.id)}
            />
          ) : null}
          {removeLane && !access.canRemove ? (
            <span aria-hidden="true" className="size-7" />
          ) : null}
        </div>
      </SettingsLane>
    </List.Row>
  );
}
