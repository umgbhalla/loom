import {
  hasNoticeChannel,
  type NoticeChannel,
} from "@avazal/schema/chat/notices/notice-settings";
import { Checkbox } from "@avazal/ui/components/inputs/checkbox";
import {
  type DataBlock,
  type DataColumn,
  DataTable,
} from "@avazal/ui/components/tables/data-table";
import {
  NOTICE_GROUPS,
  type NoticeRow,
} from "@/components/settings/notifications/notice-rows";
import { useNotificationPrefs } from "@/components/settings/notifications/notification-prefs-context";

const blocksOf = (showSlack: boolean): readonly DataBlock<NoticeRow>[] =>
  NOTICE_GROUPS.map(({ rows, title }) => ({
    _tag: "Group",
    key: title,
    rows,
    header: (
      <span className="flex h-8 w-full items-center bg-soft px-3 font-medium text-ink-secondary text-xs leading-4">
        {!showSlack && title === "Slack" ? "Chat" : title}
      </span>
    ),
  }));

const CHANNEL_COLUMNS: readonly {
  readonly channel: NoticeChannel;
  readonly header: string;
  readonly width: number;
}[] = [
  { channel: "desktop", header: "Desktop", width: 88 },
  { channel: "inApp", header: "In app", width: 88 },
  { channel: "slackOpen", header: "With Slack open", width: 128 },
  { channel: "slackDm", header: "Slack DM", width: 96 },
];

export function NoticesTable({ showSlack }: { readonly showSlack: boolean }) {
  const { actions, state } = useNotificationPrefs();
  const columns: readonly DataColumn<NoticeRow>[] = [
    {
      id: "label",
      header: <span className="px-3">Notify me about</span>,
      cell: (row) => (
        <span className="px-3 py-2 text-ink-body text-label leading-5">
          {row.label}
        </span>
      ),
    },
    ...CHANNEL_COLUMNS.filter(
      ({ channel }) => showSlack || channel === "desktop" || channel === "inApp"
    ).map(
      ({ channel, header, width }): DataColumn<NoticeRow> => ({
        id: channel,
        header,
        width,
        className: "justify-center",
        cell: (row) =>
          hasNoticeChannel(row.kind, channel) ? (
            <Checkbox
              aria-label={`${row.label} · ${header}`}
              checked={state.notices[row.kind][channel]}
              disabled={channel === "desktop" && !state.desktop}
              onCheckedChange={(on) => actions.setNotice(row.kind, channel, on)}
            />
          ) : (
            <span className="text-ink-ghost">—</span>
          ),
      })
    ),
  ];
  return (
    <DataTable<NoticeRow>
      body={blocksOf(showSlack)}
      columns={columns}
      label="Notifications"
      minWidth={showSlack ? 560 : 320}
      rowKey={(row) => row.kind}
      variant="contained"
    />
  );
}
