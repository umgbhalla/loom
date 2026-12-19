import { workspaceSlug } from "@avazal/schema/workspace-slug";
import { authClient } from "@/lib/auth/auth-client";
import { AuthRequestError, unwrap } from "@/lib/auth/auth-result";
import { activateWorkspace } from "@/lib/auth/auth-session-actions";

export const localSignInEnabled = import.meta.env.VITE_LOCAL_SIGN_IN === "true";

const NOT_HANDLE = /[^a-z0-9]+/g;
const EDGE_DASHES = /^-+|-+$/g;

const localHandle = (name: string) =>
  name.trim().toLowerCase().replace(NOT_HANDLE, "-").replace(EDGE_DASHES, "");

const credentials = (handle: string) => ({
  email: `${handle}@local.avazal`,
  password: `avazal-local-${handle}`,
});

const listWorkspaces = () => unwrap(authClient.organization.list());

const WORKSPACE_POLLS = 20;
const WORKSPACE_POLL_MS = 250;

const ensureWorkspace = async (name: string) => {
  for (let attempt = 0; attempt < WORKSPACE_POLLS; attempt++) {
    const [first] = await listWorkspaces();
    if (first) {
      await activateWorkspace(first.id);
      return;
    }
    await new Promise((resolve) => setTimeout(resolve, WORKSPACE_POLL_MS));
  }
  const workspace = `${name}'s workspace`;
  const created = await unwrap(
    authClient.organization.create({
      name: workspace,
      slug: workspaceSlug(workspace),
    })
  );
  await activateWorkspace(created.id);
};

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
  await ensureWorkspace(display);
};
