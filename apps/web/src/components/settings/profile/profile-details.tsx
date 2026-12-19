import { isLocalUsernameEmail } from "@avazal/schema/local-username";
import { Badge } from "@avazal/ui/components/badge/badge";
import { Button } from "@avazal/ui/components/buttons/button";
import { SettingsFrame } from "@avazal/ui/components/settings-frame/settings-frame";
import { SignOutIcon } from "@phosphor-icons/react";
import { InlineTextRow } from "@/components/settings/forms/inline-text-row";
import { ContactAvatar } from "@/contacts/contact-avatar";
import { startSignOut } from "@/errors/show-error-toast";
import type {
  InlineSaveState,
  InlineTextForm,
} from "@/settings/forms/use-inline-text-form";

const NAME_MAX = 80;

export interface ProfileUser {
  readonly email: string;
  readonly emailVerified: boolean;
  readonly image?: string | null | undefined;
  readonly name: string;
}

function ProfileIdentity({ user }: { readonly user: ProfileUser }) {
  const local = isLocalUsernameEmail(user.email);
  return (
    <li className="flex min-h-16 items-center justify-between gap-4 px-4 py-2">
      <div className="flex min-w-0 items-center gap-3">
        <ContactAvatar
          className="size-9"
          email={user.email}
          image={user.image}
          name={user.name}
          owner
          size={40}
        />
        <div className="flex min-w-0 flex-col">
          <span className="truncate font-medium text-ink text-sm">
            {local ? user.name : user.name || user.email}
          </span>
          {local ? null : (
            <span className="truncate text-ink-muted text-xs">
              {user.email}
            </span>
          )}
        </div>
      </div>
      {local ? null : <VerifiedBadge verified={user.emailVerified} />}
    </li>
  );
}

function VerifiedBadge({ verified }: { readonly verified: boolean }) {
  return verified ? (
    <Badge variant="status">
      <Badge.Dot tone="ok" />
      Verified
    </Badge>
  ) : (
    <Badge variant="status">
      <Badge.Dot tone="warning" />
      Unverified
    </Badge>
  );
}

function SignOutStrip() {
  return (
    <li className="flex items-center justify-end gap-4 bg-fill-footer px-4 py-2.5">
      <Button
        className="gap-1.5"
        onClick={startSignOut}
        size="mail"
        type="button"
        variant="line"
      >
        <SignOutIcon className="size-3.25" />
        Sign out
      </Button>
    </li>
  );
}

export function ProfileDetails({
  form,
  saveState,
  user,
}: {
  readonly form: InlineTextForm;
  readonly saveState: InlineSaveState;
  readonly user: ProfileUser;
}) {
  return (
    <SettingsFrame.Card>
      <ProfileIdentity user={user} />
      <InlineTextRow
        form={form}
        id="profile-name"
        label="Name"
        maxLength={NAME_MAX}
        saveState={saveState}
      />
      <SignOutStrip />
    </SettingsFrame.Card>
  );
}
