import type { ConversationId } from "@avazal/schema/chat/ids";
import { Button } from "@avazal/ui/components/buttons/button";
import {
  Popover,
  PopoverContent,
  PopoverTrigger,
} from "@avazal/ui/components/overlays/popover";
import { PlusIcon, XIcon } from "@phosphor-icons/react";
import { useWorkspaceChannels } from "@/chat/channels/use-workspace-channels";
import { useSlackConnector } from "@/chat/connect/use-slack-connector";
import { ChannelKindIcon } from "@/components/chat/conversation/conversation-icon";
import {
  PickerList,
  type PickerOption,
} from "@/components/pickers/picker-list";
import { ChipPill } from "@/components/pills/chip-pill";

const toggled = (ids: readonly ConversationId[], id: ConversationId) =>
  ids.includes(id) ? ids.filter((existing) => existing !== id) : [...ids, id];

export function ChannelPicker({
  invalid,
  onChange,
  value,
}: {
  readonly invalid: boolean;
  readonly onChange: (ids: readonly ConversationId[]) => void;
  readonly value: readonly ConversationId[];
}) {
  const { channels, loading } = useWorkspaceChannels();
  const { showSlack } = useSlackConnector();
  const empty = showSlack
    ? "Connect Slack to pick channels."
    : "No channels available.";
  if (channels.length === 0) {
    return (
      <p className="text-ink-faint text-xs">
        {loading ? "Loading channels…" : empty}
      </p>
    );
  }
  const options = channels
    .map(
      (conversation): PickerOption<ConversationId> => ({
        id: conversation.id,
        label: conversation.name ?? "channel",
        leading: (
          <ChannelKindIcon
            className="size-3 text-ink-subtle"
            conversation={conversation}
          />
        ),
      })
    )
    .toSorted((a, b) => a.label.localeCompare(b.label));
  const selected = new Set(value);
  const chosen = options.filter((option) => selected.has(option.id));
  return (
    <div
      aria-invalid={invalid}
      className="flex min-h-8 flex-wrap items-center gap-1 rounded-lg border border-border p-0.5 pl-1 aria-invalid:border-destructive"
      data-channel-picker=""
    >
      {chosen.map((option) => (
        <ChipPill
          key={option.id}
          lead={option.leading}
          trail={
            <button
              aria-label={`Remove #${option.label}`}
              className="-mr-0.5 flex size-4 items-center justify-center rounded-sm text-ink-faint hover:bg-alpha-8 hover:text-ink"
              onClick={() => onChange(toggled(value, option.id))}
              type="button"
            >
              <XIcon className="size-2.5" weight="bold" />
            </button>
          }
        >
          {option.label}
        </ChipPill>
      ))}
      <Popover>
        <PopoverTrigger
          render={
            <Button
              className="border-transparent text-ink-muted"
              size="mail"
              type="button"
              variant="quiet"
            >
              <PlusIcon className="size-3.5" />
              {chosen.length === 0 ? "Add channels" : "Add"}
            </Button>
          }
        />
        <PopoverContent
          align="start"
          className="flex w-60 flex-col overflow-hidden p-1"
        >
          <PickerList
            onPick={(id) => onChange(toggled(value, id))}
            options={options}
            picked={value}
            placeholder="Find a channel"
          />
        </PopoverContent>
      </Popover>
    </div>
  );
}
