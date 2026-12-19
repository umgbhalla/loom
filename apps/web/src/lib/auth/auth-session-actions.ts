import { SIGN_IN_RESULT_PATH } from "@avazal/schema/errors";
import { wipeDeviceCache } from "@/data/device-cache/open-device-cache";
import { forgetUser } from "@/data/device-cache/remembered-user";
import { authClient, currentPath } from "@/lib/auth/auth-client";
import { unwrap } from "@/lib/auth/auth-result";
import { signOutAccount } from "@/lib/auth/device-accounts";
import { desktop } from "@/lib/desktop/desktop";

interface SocialSignIn {
  readonly signIn: Pick<(typeof authClient)["signIn"], "social">;
}

export const signInWithGoogle = (
  callbackURL = currentPath(),
  { signIn }: SocialSignIn = authClient
) => {
  if (import.meta.env.VITE_LOCAL_SIGN_IN === "true") {
    window.location.assign("/w/chat");
    return Promise.resolve();
  }
  if (desktop) {
    return desktop.invoke("signIn", { flow: "signIn", returnTo: callbackURL });
  }
  return unwrap(
    signIn.social({
      provider: "google",
      callbackURL,
      errorCallbackURL: SIGN_IN_RESULT_PATH,
    })
  );
};

export const addAccount = () =>
  desktop
    ? desktop.invoke("signIn", { flow: "addAccount" })
    : signInWithGoogle("/");

export const listDeviceSessions = () =>
  unwrap(authClient.multiSession.listDeviceSessions());

const forgetDevice = () => {
  forgetUser();
  return wipeDeviceCache();
};

export const switchAccount = async (sessionToken: string) => {
  await unwrap(authClient.multiSession.setActive({ sessionToken }));
  forgetUser();
  window.location.assign("/");
};

export const activateWorkspace = async (organizationId: string) => {
  await unwrap(authClient.organization.setActive({ organizationId }));
  await wipeDeviceCache();
};

export const switchWorkspace = async (organizationId: string) => {
  await activateWorkspace(organizationId);
  window.location.assign("/");
};

export const signOut = async (returnTo = "/") => {
  await signOutAccount({
    current: () => unwrap(authClient.getSession()),
    listed: listDeviceSessions,
    revoke: (sessionToken) =>
      unwrap(authClient.multiSession.revoke({ sessionToken })),
    signOutDevice: () => unwrap(authClient.signOut()),
  });
  await forgetDevice();
  window.location.assign(returnTo);
};

export const signOutAll = async () => {
  await unwrap(authClient.signOut());
  await forgetDevice();
  window.location.assign("/");
};

export const useSessionUser = () => authClient.useSession().data?.user ?? null;
