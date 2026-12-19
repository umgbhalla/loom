import { buttonVariants } from "@avazal/ui/lib/styles/buttons/button-variants";
import { cn } from "@avazal/ui/lib/utils";
import type { ReactNode } from "react";
import { LocalSignInForm } from "@/components/auth/local-sign-in-form";
import { GoogleMark } from "@/components/brand/google-mark";
import { LandingMark } from "@/components/landing/landing-mark";
import { SharedCardFrame } from "@/components/shared/shared-card-frame";
import { continueWithGoogle } from "@/components/shared/shared-session";
import { localSignInEnabled } from "@/lib/auth/local-sign-in";

export function SignInCard({
  body,
  footer,
  title,
}: {
  readonly body: string;
  readonly footer?: ReactNode;
  readonly title: string;
}) {
  return (
    <SharedCardFrame
      actions={
        localSignInEnabled ? (
          <LocalSignInForm />
        ) : (
          <button
            className={cn(
              buttonVariants({ variant: "default" }),
              "h-9 w-full justify-center"
            )}
            onClick={continueWithGoogle}
            type="button"
          >
            <GoogleMark />
            Continue with Google
          </button>
        )
      }
      body={body}
      footer={footer}
      mark={<LandingMark className="size-7" />}
      note={
        localSignInEnabled
          ? "Local build: pick any username. It creates your account on first use."
          : "Use the Google account your team works in."
      }
      title={title}
    />
  );
}
