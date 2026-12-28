import { useMutation } from "@tanstack/react-query";
import { useState } from "react";
import { useTranslation } from "react-i18next";
import { api, call } from "../api";
import { Dialog } from "./Confirm";
import { ErrorNote, Field } from "./ui";
import { PasswordInput } from "./PasswordInput";
import { useToast } from "./Toast";

/** Owner/admin sets a new password for staff who forgot theirs; the server ends that person's sessions. */
export default function ResetPassword({ user, onClose }: { user: { id: string; email: string }; onClose: () => void }) {
  const { t } = useTranslation();
  const toast = useToast();
  const [pw, setPw] = useState("");
  const reset = useMutation({
    mutationFn: () => call(api.POST("/users/{id}/password", { params: { path: { id: user.id } }, body: { newPassword: pw } })),
    onSuccess: () => { toast({ text: t("users.resetDone", { email: user.email }) }); onClose(); },
  });
  return (
    <Dialog title={`${t("users.resetPassword")}: ${user.email}`} onClose={onClose}
      actions={<button disabled={pw.length < 10 || reset.isPending} onClick={() => reset.mutate()}>{reset.isPending ? t("common.saving") : t("common.save")}</button>}>
      <Field label={t("users.newPassword")} htmlFor="reset-password" hint={t("auth.passwordHint")}><PasswordInput id="reset-password" value={pw} onChange={setPw} autoComplete="new-password" /></Field>
      <ErrorNote error={reset.error} />
    </Dialog>
  );
}
