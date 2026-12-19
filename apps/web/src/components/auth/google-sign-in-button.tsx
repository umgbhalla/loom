import { Button } from "@avazal/ui/components/buttons/button";
import { cn } from "@avazal/ui/lib/utils";
import type { ComponentProps } from "react";
import { LocalSignInForm } from "@/components/auth/local-sign-in-form";
import { GoogleMark } from "@/components/brand/google-mark";
import { startGoogleSignIn } from "@/errors/show-error-toast";
import { localSignInEnabled } from "@/lib/auth/local-sign-in";

export function GoogleSignInButton({
  className,
  label = "Sign in with Google",
  onClick = startGoogleSignIn,
  size = null,
  variant = null,
}: Pick<ComponentProps<typeof Button>, "size" | "variant"> & {
  readonly className?: string;
  readonly label?: string;
  readonly onClick?: () => void;
}) {
  if (localSignInEnabled) {
    return <LocalSignInForm className={className} />;
  }
  return (
    <Button
      className={cn("inline-flex items-center gap-2", className)}
      onClick={onClick}
      size={size}
      variant={variant}
    >
      <GoogleMark />
      {label}
    </Button>
  );
}
