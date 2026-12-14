import { useMutation, useQueryClient } from "@tanstack/react-query";
import { createFileRoute, Link, useNavigate } from "@tanstack/react-router";
import { KeyRound, Mail, Phone, User } from "lucide-react";
import { useState } from "react";
import { api, ApiError, errorMessage, unwrap, type Schemas } from "../../api/client";
import { AuthShell } from "../../components/auth-shell";
import { Button, Field, Input, Notice, PasswordInput } from "../../components/ui";
import { meQuery } from "../../features/admin/queries";

export const Route = createFileRoute("/admin/register")({
  component: Register,
});

const EMPTY: Schemas["RegisterSupervisor"] = { name: "", email: "", whatsapp: "", password: "", signup_code: "" };

function Register() {
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const [form, setForm] = useState(EMPTY);
  const set = (key: keyof typeof form) => (e: React.ChangeEvent<HTMLInputElement>) => setForm({ ...form, [key]: e.target.value });

  const register = useMutation({
    mutationFn: async () => {
      await unwrap(api.POST("/api/v1/admin/auth/register", { body: { ...form, email: form.email.trim(), name: form.name.trim() } }));
      return unwrap(api.POST("/api/v1/admin/auth/login", { body: { email: form.email.trim(), password: form.password } }));
    },
    onSuccess: (profile) => {
      queryClient.setQueryData(meQuery.queryKey, profile);
      void navigate({ to: "/admin" });
    },
  });

  const fieldError = (field: string) => (register.error instanceof ApiError && register.error.field === field ? register.error.message : null);
  const generalError = register.isError && !(register.error instanceof ApiError && register.error.field);

  return (
    <AuthShell backTo="/admin/login" title="Buat akun" subtitle="Untuk supervisor kebersihan. Minta kode pendaftaran ke administrator.">
      <form
        className="flex flex-col gap-4"
        onSubmit={(e) => {
          e.preventDefault();
          register.mutate();
        }}
      >
        <Field label="Nama lengkap" error={fieldError("name")}>
          {({ id, describedBy, invalid }) => (
            <Input id={id} aria-describedby={describedBy} invalid={invalid} icon={User} autoComplete="name" required value={form.name} onChange={set("name")} />
          )}
        </Field>
        <Field label="E-mail" error={fieldError("email")} hint="Rekap bulanan dikirim ke alamat ini.">
          {({ id, describedBy, invalid }) => (
            <Input
              id={id}
              aria-describedby={describedBy}
              invalid={invalid}
              icon={Mail}
              type="email"
              autoComplete="email"
              inputMode="email"
              required
              value={form.email}
              onChange={set("email")}
              placeholder="nama@upi.edu"
            />
          )}
        </Field>
        <Field label="Nomor HP" error={fieldError("whatsapp")} hint="Untuk kontak. Notifikasi dihubungkan lewat Telegram setelah masuk.">
          {({ id, describedBy, invalid }) => (
            <Input
              id={id}
              aria-describedby={describedBy}
              invalid={invalid}
              icon={Phone}
              type="tel"
              autoComplete="tel"
              inputMode="tel"
              required
              value={form.whatsapp}
              onChange={set("whatsapp")}
              placeholder="08xxxxxxxxxx"
            />
          )}
        </Field>
        <Field label="Kata sandi" error={fieldError("password")} hint="Minimal 10 karakter.">
          {({ id, describedBy, invalid }) => (
            <PasswordInput
              id={id}
              aria-describedby={describedBy}
              invalid={invalid}
              autoComplete="new-password"
              required
              minLength={10}
              value={form.password}
              onChange={set("password")}
            />
          )}
        </Field>
        <Field label="Kode pendaftaran" error={fieldError("signup_code")}>
          {({ id, describedBy, invalid }) => (
            <Input
              id={id}
              aria-describedby={describedBy}
              invalid={invalid}
              icon={KeyRound}
              autoComplete="off"
              autoCapitalize="none"
              autoCorrect="off"
              spellCheck={false}
              required
              value={form.signup_code}
              onChange={set("signup_code")}
            />
          )}
        </Field>
        {generalError && <Notice tone="danger">{errorMessage(register.error)}</Notice>}
        <Button type="submit" loading={register.isPending} className="mt-1">
          Buat akun
        </Button>
        <p className="text-center text-sm text-muted">
          Sudah punya akun?{" "}
          <Link to="/admin/login" className="font-medium text-primary-pressed underline-offset-4 hover:underline">
            Masuk
          </Link>
        </p>
      </form>
    </AuthShell>
  );
}
