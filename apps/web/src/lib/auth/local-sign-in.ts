import { LOCAL_USERNAME_DOMAIN } from "@avazal/schema/local-username";
import { authClient } from "@/lib/auth/auth-client";
import { AuthRequestError, unwrap } from "@/lib/auth/auth-result";

export const localSignInEnabled = import.meta.env.VITE_LOCAL_SIGN_IN === "true";

const NOT_HANDLE = /[^a-z0-9]+/g;
const EDGE_DASHES = /^-+|-+$/g;

const localHandle = (name: string) =>
  name.trim().toLowerCase().replace(NOT_HANDLE, "-").replace(EDGE_DASHES, "");

const credentials = (handle: string) => ({
  email: `${handle}@${LOCAL_USERNAME_DOMAIN}`,
  password: `avazal-local-${handle}`,
});

export const signInWithUsername = async (name: string) => {
  const display = name.trim();
  const handle = localHandle(display);
  if (handle.length === 0) {
    throw new Error("Pick a username with at least one letter or number.");
  }
  const { email, password } = credentials(handle);
  try {
    await unwrap(authClient.signIn.email({ email, password }));
  } catch (error) {
    if (!(error instanceof AuthRequestError)) {
      throw error;
    }
    await unwrap(authClient.signUp.email({ email, password, name: display }));
  }
};
