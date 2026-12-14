import { useMutation, useQueryClient } from "@tanstack/react-query";
import { createFileRoute, Link, useNavigate } from "@tanstack/react-router";
import { Lock, Mail } from "lucide-react";
import { useState } from "react";
import { api, ApiError, errorMessage, unwrap } from "../../api/client";
import { AuthShell } from "../../components/auth-shell";
import { Button, Field, Input, Notice, PasswordInput } from "../../components/ui";
import { meQuery } from "../../features/admin/queries";

export const Route = createFileRoute("/admin/login")({
  validateSearch: (search: Record<string, unknown>): { redirect?: string } =>
    typeof search.redirect === "string" && search.redirect.startsWith("/admin") ? { redirect: search.redirect } : {},
  component: Login,
});

function Login() {
  const { redirect } = Route.useSearch();
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");

  const login = useMutation({
    mutationFn: () => unwrap(api.POST("/api/v1/admin/auth/login", { body: { email: email.trim(), password } })),
    onSuccess: (profile) => {
      queryClient.setQueryData(meQuery.queryKey, profile);
      void navigate({ to: redirect ?? "/admin" });
    },
  });

  const fieldError = (field: string) => (login.error instanceof ApiError && login.error.field === field ? login.error.message : null);

  return (
    <AuthShell backTo="/" title="Masuk" subtitle="Halaman supervisor kebersihan. Masuk untuk melihat dan menangani laporan.">
      <form
        className="flex flex-col gap-4"
        onSubmit={(e) => {
          e.preventDefault();
          login.mutate();
        }}
      >
        <Field label="E-mail" error={fieldError("email")}>
          {({ id, describedBy, invalid }) => (
            <Input
              id={id}
              aria-describedby={describedBy}
              invalid={invalid}
              icon={Mail}
              type="email"
              autoComplete="username"
              inputMode="email"
              required
              value={email}
              onChange={(e) => setEmail(e.target.value)}
              placeholder="nama@upi.edu"
            />
          )}
        </Field>
        <Field label="Kata sandi" error={fieldError("password")}>
          {({ id, describedBy, invalid }) => (
            <PasswordInput
              id={id}
              aria-describedby={describedBy}
              invalid={invalid}
              icon={Lock}
              autoComplete="current-password"
              required
              value={password}
              onChange={(e) => setPassword(e.target.value)}
            />
          )}
        </Field>
        <p className="text-xs text-muted">Lupa kata sandi? Hubungi administrator sistem.</p>
        {login.isError && !fieldError("email") && !fieldError("password") && <Notice tone="danger">{errorMessage(login.error)}</Notice>}
        <Button type="submit" loading={login.isPending} className="mt-1">
          Masuk
        </Button>
        <p className="text-center text-sm text-muted">
          Belum punya akun?{" "}
          <Link to="/admin/register" className="font-medium text-primary-pressed underline-offset-4 hover:underline">
            Buat akun
          </Link>
        </p>
      </form>
    </AuthShell>
  );
}
