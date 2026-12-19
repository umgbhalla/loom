import { Button } from "@avazal/ui/components/buttons/button";
import { cn } from "@avazal/ui/lib/utils";
import { useMutation } from "@tanstack/react-query";
import { type FormEvent, useState } from "react";
import { INLINE_ERRORS } from "@/errors/error-policy";
import { signInWithUsername } from "@/lib/auth/local-sign-in";

export function LocalSignInForm({
  className,
  returnTo,
}: {
  readonly className?: string;
  readonly returnTo?: string;
}) {
  const [name, setName] = useState("");
  const signIn = useMutation({
    mutationFn: signInWithUsername,
    meta: INLINE_ERRORS,
    onSuccess: () =>
      window.location.assign(
        returnTo ?? `${window.location.pathname}${window.location.search}`
      ),
  });
  const submit = (event: FormEvent) => {
    event.preventDefault();
    signIn.mutate(name);
  };
  return (
    <form
      className={cn("flex w-full flex-col gap-2", className)}
      onSubmit={submit}
    >
      <input
        aria-label="Username"
        autoComplete="username"
        autoFocus
        className="h-9 w-full rounded-md border border-input bg-transparent px-3 text-sm outline-none focus-visible:ring-2 focus-visible:ring-ring"
        onChange={(event) => setName(event.target.value)}
        placeholder="Username"
        value={name}
      />
      <Button
        className="h-9 w-full justify-center"
        disabled={signIn.isPending || name.trim().length === 0}
        type="submit"
      >
        {signIn.isPending ? "Signing in…" : "Continue"}
      </Button>
      {signIn.error ? (
        <p className="text-destructive text-xs">{signIn.error.message}</p>
      ) : null}
    </form>
  );
}
