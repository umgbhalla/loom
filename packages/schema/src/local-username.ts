export const LOCAL_USERNAME_DOMAIN = "local.avazal";

export const isLocalUsernameEmail = (email: string) =>
  email.endsWith(`@${LOCAL_USERNAME_DOMAIN}`);
