"use client";
import { useActionState } from "react";
import { acceptInviteAction, type AcceptInviteResult } from "@/app/actions/team/acceptInvite";
import { Button } from "@/components/ui/button";

export function AcceptInviteForm({ token, label, failureLabel, pendingLabel }: { token: string; label: string; failureLabel: string; pendingLabel: string }) {
  const [result, submit, pending] = useActionState<AcceptInviteResult | null, FormData>(
    async () => acceptInviteAction(token), null,
  );
  return (
    <form action={submit} className="mt-5 space-y-3">
      {result && !result.ok && (
        <p role="alert" className="rounded-md border border-destructive/30 bg-destructive/10 px-3 py-2 text-sm text-destructive">
          {failureLabel}
        </p>
      )}
      <Button type="submit" disabled={pending}>
        {pending ? pendingLabel : label}
      </Button>
    </form>
  );
}
