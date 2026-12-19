import { findMember } from "@avazal/accounts/organizations/member-rows";
import { advisoryXactLock } from "@avazal/db/advisory-lock";
import { organization, user } from "@avazal/db/schema";
import { isLocalUsernameEmail } from "@avazal/schema/local-username";
import { eq } from "drizzle-orm";
import { type MembershipApi, withLockSlot } from "./ensure-membership";
import { type Db, findUser, type Reader } from "./member-queries";

const LOCAL_SLUG = "local";

const localOrganization = async (db: Reader) => {
  const [row] = await db
    .select({ id: organization.id, name: organization.name })
    .from(organization)
    .where(eq(organization.slug, LOCAL_SLUG));
  return row;
};

export const makeLocalMemberResolver =
  (db: Db, api: () => MembershipApi, name: string) =>
  async (userId: string) => {
    const person = await findUser(db, userId);
    if (!(person && isLocalUsernameEmail(person.email))) {
      return;
    }
    if (!person.emailVerified) {
      await db
        .update(user)
        .set({ emailVerified: true })
        .where(eq(user.id, userId));
    }
    const local = await localOrganization(db);
    if (local && local.name !== name) {
      await db
        .update(organization)
        .set({ name })
        .where(eq(organization.id, local.id));
    }
    const existing = local && (await findMember(db, userId, local.id));
    if (existing) {
      return existing;
    }
    return withLockSlot(() =>
      db.transaction(async (tx) => {
        await advisoryXactLock(tx, "membership:local", "hashtext");
        const shared = await localOrganization(tx);
        if (!shared) {
          const created = await api().createOrganization({
            body: { name, slug: LOCAL_SLUG, userId },
          });
          return created?.members[0];
        }
        return (
          (await findMember(tx, userId, shared.id)) ??
          (await api().addMember({
            body: { organizationId: shared.id, userId, role: "member" },
          })) ??
          undefined
        );
      })
    );
  };
