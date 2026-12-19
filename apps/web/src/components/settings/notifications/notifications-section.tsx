import { SettingsFrame } from "@avazal/ui/components/settings-frame/settings-frame";
import { SkeletonScope } from "@avazal/ui/components/ui/skeleton-scope";
import { SettingsSection } from "@/components/settings/layout/settings-section";
import { DesktopNotificationsRow } from "@/components/settings/notifications/desktop-notifications-row";
import { NoticesTable } from "@/components/settings/notifications/notices-table";
import { useNotificationPrefs } from "@/components/settings/notifications/notification-prefs-context";
import { NotificationPrefsProvider } from "@/components/settings/notifications/notification-prefs-provider";
import { NotificationsBlocked } from "@/components/settings/notifications/notifications-blocked";
import { ReminderTimeRow } from "@/components/settings/notifications/reminder-time-row";
import { SlackDefaultsRow } from "@/components/settings/notifications/slack-defaults-row";
import { useWorkspaceFeatures } from "@/workspace-features/use-workspace-features";

function NotificationsBody() {
  const { meta } = useNotificationPrefs();
  const { slack } = useWorkspaceFeatures();
  return (
    <SkeletonScope loading={!meta.loaded}>
      <NotificationsBlocked />
      {slack ? <SlackDefaultsRow /> : null}
      <SettingsFrame.Card>
        <DesktopNotificationsRow />
        <ReminderTimeRow />
      </SettingsFrame.Card>
      <NoticesTable />
      {slack ? (
        <p className="text-ink-faint text-xs leading-4">
          Slack DM comes from the Avazal bot and only applies to urgent asks and
          agent reports. Urgent DMs stay off until you turn them on.
        </p>
      ) : null}
    </SkeletonScope>
  );
}

export function NotificationsSection() {
  return (
    <SettingsSection section="notifications">
      <NotificationPrefsProvider>
        <NotificationsBody />
      </NotificationPrefsProvider>
    </SettingsSection>
  );
}
