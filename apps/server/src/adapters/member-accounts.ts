import { AuthConfig } from "@avazal/auth/config";
import {
  MemberAccounts,
  type MemberRef,
} from "@avazal/auth/membership/member-lifecycle";
import { ChatStoreLive } from "@avazal/chat/repositories/chat-store";
import { connectedChatAccounts } from "@avazal/chat-sync/repositories/member-chat-accounts";
import { ChatDisconnect } from "@avazal/chat-sync/services/connections/chat-disconnect";
import { Database } from "@avazal/db/client";
import { MailAccounts } from "@avazal/mail/repositories/accounts/mail-accounts";
import { DisconnectMailbox } from "@avazal/mail/services/mailboxes/disconnect-mailbox";
import { Effect, Layer } from "effect";
import { makeLocalMembers } from "../chat/local/local-members";

export const MemberAccountsLive = Layer.effect(
  MemberAccounts,
  Effect.gen(function* () {
    const db = yield* Database;
    const mailboxes = yield* MailAccounts;
    const disconnects = yield* DisconnectMailbox;
    const chat = yield* ChatDisconnect;
    const { chatLocal } = yield* AuthConfig;
    const provision = chatLocal ? yield* makeLocalMembers : undefined;

    const deactivate = Effect.fn("MemberAccounts.deactivate")(
      function* (member: MemberRef) {
        const mail = yield* mailboxes.sendingMailboxes(member);
        yield* Effect.forEach(mail, (mailbox) =>
          disconnects.disconnect(mailbox.id)
        );
        const chatAccounts = yield* connectedChatAccounts(member).pipe(
          Effect.provideService(Database, db)
        );
        yield* Effect.forEach(chatAccounts, chat.disconnect);
        yield* Effect.logInfo("member accounts deactivated").pipe(
          Effect.annotateLogs({
            mailboxes: mail.length,
            chatAccounts: chatAccounts.length,
          })
        );
      },
      (effect, member) =>
        Effect.annotateLogs(effect, {
          organizationId: member.organizationId,
          userId: member.userId,
        })
    );

    return MemberAccounts.of({
      deactivate,
      ...(provision ? { provision } : {}),
    });
  })
).pipe(Layer.provide(ChatStoreLive));
