"use client";

import {
  useCallback,
  useEffect,
  useId,
  useRef,
  useState,
  type FormEvent,
  type ReactNode,
} from "react";
import { useRouter } from "next/navigation";
import {
  Check,
  KeyRound,
  Monitor,
  Moon,
  ShieldCheck,
  Sun,
  TriangleAlert,
} from "lucide-react";

import { DeleteAccountDialog } from "../../../components/account/DeleteAccountDialog";
import { Button } from "../../../components/ui/Button";
import { Input } from "../../../components/ui/Input";
import { useTheme } from "../../../components/theme/ThemeProvider";
import {
  changePassword,
  listAccounts,
  signOut,
  useSession,
} from "../../../lib/auth-client";
import {
  ACTIVE_PROJECT_STORAGE_KEY,
} from "../../../components/shell/ProjectProvider";
import { SIDEBAR_STORAGE_KEY } from "../../../components/shell/Sidebar";
import {
  THEME_STORAGE_KEY,
  type ThemePreference,
} from "../../../lib/theme";
import { getUserInitials } from "../../../lib/user-initials";

function clearFrontendState(): void {
  try {
    window.localStorage.removeItem(ACTIVE_PROJECT_STORAGE_KEY);
  } catch {
    // Ignore storage access failures (e.g. private browsing or quota limits).
  }
  try {
    window.localStorage.removeItem(SIDEBAR_STORAGE_KEY);
  } catch {
    // Ignore storage access failures (e.g. private browsing or quota limits).
  }
  // The theme preference is a browser preference, not account state. It is
  // intentionally kept so the sign-in page keeps the chosen appearance.
}

async function attemptSignOut(): Promise<void> {
  try {
    await signOut();
  } catch {
    // The session may already be gone after deletion. The redirect below is
    // the cleanup step; a sign-out failure must not block it.
  }
}

function SectionCard({
  id,
  title,
  description,
  children,
  className = "",
}: {
  id: string;
  title: string;
  description?: string;
  children: ReactNode;
  className?: string;
}) {
  return (
    <section
      id={id}
      aria-labelledby={`${id}-heading`}
      className={`clip-angular scroll-mt-24 border border-border bg-surface ${className}`}
    >
      <div className="border-b border-border px-5 py-4 sm:px-6">
        <h2
          id={`${id}-heading`}
          className="font-display text-base font-semibold text-foreground"
        >
          {title}
        </h2>
        {description ? (
          <p className="mt-1 max-w-3xl text-sm text-muted-foreground">
            {description}
          </p>
        ) : null}
      </div>
      {children}
    </section>
  );
}

// Matches the Endpoints page container so Settings uses the same horizontal
// alignment and left padding as the other main pages.
const SETTINGS_PAGE_CLASS = "space-y-6";

interface ThemeOption {
  value: ThemePreference;
  label: string;
  description: string;
  icon: ReactNode;
}

const THEME_OPTIONS: ThemeOption[] = [
  {
    value: "light",
    label: "Light",
    description: "Always use the light theme.",
    icon: <Sun aria-hidden="true" className="h-5 w-5" strokeWidth={1.5} />,
  },
  {
    value: "dark",
    label: "Dark",
    description: "Always use the dark theme.",
    icon: <Moon aria-hidden="true" className="h-5 w-5" strokeWidth={1.5} />,
  },
  {
    value: "system",
    label: "System",
    description: "Follow your device preference.",
    icon: (
      <Monitor aria-hidden="true" className="h-5 w-5" strokeWidth={1.5} />
    ),
  },
];

function AppearanceSection() {
  const { preference, resolvedTheme, mounted, setPreference } = useTheme();
  const groupId = useId();

  return (
    <SectionCard
      id="appearance"
      title="Appearance"
      description="Choose how ShadowAPI looks. Your choice applies everywhere and is saved on this device."
    >
      <div className="px-5 py-4 sm:px-6">
        <div
          role="radiogroup"
          aria-labelledby={`${groupId}-label`}
          className="grid gap-3 sm:grid-cols-3"
        >
          <span id={`${groupId}-label`} className="sr-only">
            Theme
          </span>
          {THEME_OPTIONS.map((option) => {
            const selected = mounted && preference === option.value;
            return (
              <button
                key={option.value}
                type="button"
                role="radio"
                aria-checked={selected}
                disabled={!mounted}
                onClick={() => setPreference(option.value)}
                className={`clip-angular-sm relative flex flex-col items-start gap-3 border px-4 py-3.5 text-left transition-colors duration-150 motion-reduce:transition-none focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary disabled:cursor-not-allowed disabled:opacity-60 ${
                  selected
                    ? "border-primary bg-primary/10 dark:bg-primary/10"
                    : "border-border bg-surface-elevated hover:border-border-strong hover:bg-surface dark:hover:bg-surface"
                }`}
              >
                <span
                  aria-hidden="true"
                  className={
                    selected ? "text-primary" : "text-muted-foreground"
                  }
                >
                  {option.icon}
                </span>
                <span>
                  <span
                    className={`block text-sm font-semibold ${
                      selected ? "text-primary" : "text-foreground"
                    }`}
                  >
                    {option.label}
                  </span>
                  <span className="mt-0.5 block text-xs text-muted-foreground">
                    {option.description}
                  </span>
                </span>
                {selected ? (
                  <span
                    aria-hidden="true"
                    className="absolute top-3 right-3 inline-flex items-center justify-center rounded-full bg-primary p-0.5 text-background"
                  >
                    <Check className="h-3 w-3" strokeWidth={2.5} />
                  </span>
                ) : null}
              </button>
            );
          })}
        </div>
        <p role="status" className="mt-3 text-xs text-muted-foreground">
          {mounted
            ? `Current appearance: ${resolvedTheme === "dark" ? "Dark" : "Light"}`
            : "Loading appearance preference..."}
        </p>
      </div>
    </SectionCard>
  );
}

interface LinkedAccount {
  id: string;
  providerId: string;
}

const MIN_PASSWORD_LENGTH = 8;

function SecuritySection() {
  const [currentPassword, setCurrentPassword] = useState("");
  const [newPassword, setNewPassword] = useState("");
  const [confirmPassword, setConfirmPassword] = useState("");
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [successMessage, setSuccessMessage] = useState<string | null>(null);

  const [accounts, setAccounts] = useState<LinkedAccount[] | null>(null);
  const [accountsError, setAccountsError] = useState<string | null>(null);

  useEffect(() => {
    let cancelled = false;

    async function loadAccounts() {
      try {
        const result = await listAccounts();
        if (cancelled) {
          return;
        }
        if (result.error) {
          setAccountsError(
            "Connected sign-in methods are unavailable right now.",
          );
          return;
        }
        const data = (result.data ?? []) as LinkedAccount[];
        setAccounts(data);
      } catch {
        if (!cancelled) {
          setAccountsError(
            "Connected sign-in methods are unavailable right now.",
          );
        }
      }
    }

    void loadAccounts();
    return () => {
      cancelled = true;
    };
  }, []);

  const passwordsMatch = newPassword === confirmPassword;
  const newPasswordTooShort =
    newPassword.length > 0 && newPassword.length < MIN_PASSWORD_LENGTH;
  const canSubmit =
    !isSubmitting &&
    currentPassword.length > 0 &&
    newPassword.length >= MIN_PASSWORD_LENGTH &&
    passwordsMatch;

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!canSubmit) {
      return;
    }

    setIsSubmitting(true);
    setErrorMessage(null);
    setSuccessMessage(null);

    try {
      const result = await changePassword({
        currentPassword,
        newPassword,
        revokeOtherSessions: false,
      });

      if (result.error) {
        setErrorMessage(
          result.error.message ||
            "We could not change your password. Check your current password and try again.",
        );
        return;
      }

      setCurrentPassword("");
      setNewPassword("");
      setConfirmPassword("");
      setSuccessMessage("Your password was changed.");
    } catch {
      setErrorMessage(
        "We could not change your password. Check your connection and try again.",
      );
    } finally {
      setIsSubmitting(false);
    }
  }

  const hasCredentialAccount = accounts?.some(
    (account) => account.providerId === "credential",
  );
  const googleAccount = accounts?.find(
    (account) => account.providerId === "google",
  );
  const emailSignInLabel = hasCredentialAccount
    ? "available"
    : accounts === null
      ? "checking"
      : "not available";

  return (
    <SectionCard
      id="security"
      title="Security"
      description="Security options that ShadowAPI supports for your account."
    >
      <div className="space-y-5 px-5 py-4 sm:px-6">
        <div>
          <h3 className="flex items-center gap-2 font-display text-sm font-semibold text-foreground">
            <KeyRound
              aria-hidden="true"
              className="h-4 w-4 text-muted-foreground"
              strokeWidth={1.5}
            />
            Password
          </h3>
          <p className="mt-1 max-w-xl text-sm text-muted-foreground">
            Change the password you use to sign in with your email.
          </p>

          <form onSubmit={handleSubmit} className="mt-3.5 max-w-md space-y-3.5">
            <Input
              id="current-password"
              label="Current password"
              type="password"
              autoComplete="current-password"
              required
              value={currentPassword}
              disabled={isSubmitting}
              onChange={(event) => setCurrentPassword(event.target.value)}
            />
            <Input
              id="new-password"
              label="New password"
              type="password"
              autoComplete="new-password"
              required
              minLength={MIN_PASSWORD_LENGTH}
              description={`Use at least ${MIN_PASSWORD_LENGTH} characters.`}
              error={newPasswordTooShort ? "Password is too short." : undefined}
              value={newPassword}
              disabled={isSubmitting}
              onChange={(event) => setNewPassword(event.target.value)}
            />
            <Input
              id="confirm-password"
              label="Confirm new password"
              type="password"
              autoComplete="new-password"
              required
              error={
                confirmPassword.length > 0 && !passwordsMatch
                  ? "Passwords do not match."
                  : undefined
              }
              value={confirmPassword}
              disabled={isSubmitting}
              onChange={(event) => setConfirmPassword(event.target.value)}
            />

            {errorMessage ? (
              <p
                role="alert"
                className="border border-error/40 bg-error/10 px-3 py-2 text-sm text-error"
              >
                {errorMessage}
              </p>
            ) : null}
            {successMessage ? (
              <p
                role="status"
                className="border border-success/40 bg-success/10 px-3 py-2 text-sm text-success"
              >
                {successMessage}
              </p>
            ) : null}

            <Button
              type="submit"
              variant="secondary"
              loading={isSubmitting}
              loadingText="Changing password..."
              disabled={!canSubmit}
            >
              Change Password
            </Button>
          </form>
        </div>

        <div className="border-t border-border pt-5">
          <h3 className="flex items-center gap-2 font-display text-sm font-semibold text-foreground">
            <ShieldCheck
              aria-hidden="true"
              className="h-4 w-4 text-muted-foreground"
              strokeWidth={1.5}
            />
            Sign-in methods
          </h3>
          <p className="mt-1 max-w-xl text-sm text-muted-foreground">
            Methods linked to this account. You can only use methods shown
            here.
          </p>

          {accountsError ? (
            <p
              role="alert"
              className="mt-3.5 max-w-xl border border-border bg-surface-elevated px-3 py-2 text-sm text-muted-foreground"
            >
              {accountsError}
            </p>
          ) : (
            <dl className="w-full divide-y divide-border border-y border-border">
              <div className="flex items-center justify-between gap-4 py-3">
                <div className="min-w-0">
                  <dt className="text-sm font-medium text-foreground">
                    Email and password
                  </dt>
                  <dd className="mt-0.5 text-sm text-muted-foreground">
                    Sign in with your email address and a password.
                  </dd>
                </div>
                <dd className="shrink-0 text-sm font-medium text-muted-foreground">
                  {emailSignInLabel === "available"
                    ? "Available"
                    : emailSignInLabel === "checking"
                      ? "Checking..."
                      : "Not available"}
                </dd>
              </div>
              <div className="flex items-center justify-between gap-4 py-3">
                <div className="min-w-0">
                  <dt className="text-sm font-medium text-foreground">
                    Google sign-in
                  </dt>
                  <dd className="mt-0.5 text-sm text-muted-foreground">
                    {accounts === null
                      ? "Checking your sign-in methods..."
                      : googleAccount
                        ? "Connected to this account."
                        : "Not connected to this account."}
                  </dd>
                </div>
                <dd className="shrink-0 text-sm font-medium text-muted-foreground">
                  {accounts === null
                    ? "Checking..."
                    : googleAccount
                      ? "Connected"
                      : "Not connected"}
                </dd>
              </div>
            </dl>
          )}
        </div>
      </div>
    </SectionCard>
  );
}

function SettingsHeader() {
  return (
    <header className="border-b border-border pb-4">
      <p className="font-mono text-[11px] font-semibold uppercase tracking-[0.14em] text-primary">
        Settings
      </p>
      <h1 className="mt-1 font-display text-2xl font-bold tracking-tight text-foreground sm:text-3xl">
        Account Settings
      </h1>
      <p className="mt-1.5 max-w-2xl text-sm text-muted-foreground">
        Manage your account, appearance, and security preferences.
      </p>
    </header>
  );
}

export default function SettingsPage() {
  const router = useRouter();
  const { data: session, isPending } = useSession();
  const [isDeleteDialogOpen, setIsDeleteDialogOpen] = useState(false);
  const cleanupStartedRef = useRef(false);

  const user = session?.user ?? null;
  const email = user?.email ?? null;
  const displayName = user?.name?.trim() || email;
  const initials = email ? getUserInitials(user?.name ?? null, email) : "?";

  const finishAfterDeletion = useCallback(async () => {
    if (cleanupStartedRef.current) {
      return;
    }
    cleanupStartedRef.current = true;
    clearFrontendState();
    setIsDeleteDialogOpen(false);
    await attemptSignOut();
    router.replace("/sign-in");
  }, [router]);

  if (isPending) {
    return (
      <div className={SETTINGS_PAGE_CLASS}>
        <SettingsHeader />
        <section className="clip-angular border border-border bg-surface p-5 sm:p-6">
          <div
            role="status"
            className="text-sm font-medium text-muted-foreground"
          >
            Loading account...
          </div>
        </section>
      </div>
    );
  }

  if (!user || !email) {
    return (
      <div className={SETTINGS_PAGE_CLASS}>
        <SettingsHeader />
        <section className="clip-angular border border-border bg-surface p-5 sm:p-6">
          <p className="text-sm text-muted-foreground">
            Account information is unavailable. Sign in again to manage your
            account.
          </p>
        </section>
      </div>
    );
  }

  return (
    <div className={SETTINGS_PAGE_CLASS}>
      <SettingsHeader />

      <div className="space-y-6">
        <SectionCard
          id="general"
          title="General"
          description="Your account information."
        >
          <div className="flex items-center gap-4 px-5 py-5 sm:px-6">
            <div
              aria-hidden="true"
              className="flex h-12 w-12 shrink-0 items-center justify-center rounded-full border border-primary/30 bg-surface-elevated font-display text-base font-bold text-primary"
            >
              {initials}
            </div>
            <div className="min-w-0">
              <p className="truncate font-display text-lg font-semibold leading-tight text-foreground">
                {displayName}
              </p>
              <p className="mt-1 min-w-0 break-all font-mono text-sm text-muted-foreground">
                {email}
              </p>
            </div>
          </div>
        </SectionCard>

        <AppearanceSection />

        <SecuritySection />

        <section
          id="danger-zone"
          aria-labelledby="danger-zone-heading"
          className="clip-angular scroll-mt-24 border border-error/35 bg-error/[0.04] px-5 py-5 sm:px-6"
        >
          <div className="flex flex-col gap-4 md:flex-row md:items-center md:justify-between">
            <div className="min-w-0 max-w-2xl">
              <h2
                id="danger-zone-heading"
                className="flex items-center gap-2 font-display text-base font-semibold text-error"
              >
                <TriangleAlert
                  aria-hidden="true"
                  className="h-4 w-4 shrink-0"
                  strokeWidth={1.5}
                />
                Danger Zone
              </h2>
              <p className="mt-2 text-sm leading-relaxed text-muted-foreground">
                Deleting your account permanently removes your account and all
                associated projects and resources. This includes projects,
                endpoints, routes, conditional scenarios, API keys, CORS
                rules, usage records, and request history. This action cannot
                be undone.
              </p>
            </div>
            <Button
              variant="destructive"
              className="w-full shrink-0 whitespace-nowrap md:w-auto"
              onClick={() => setIsDeleteDialogOpen(true)}
            >
              Delete Account
            </Button>
          </div>
        </section>
      </div>

      <DeleteAccountDialog
        email={email}
        open={isDeleteDialogOpen}
        onOpenChange={setIsDeleteDialogOpen}
        onAccountDeleted={() => void finishAfterDeletion()}
        onSessionStale={() => void finishAfterDeletion()}
      />
    </div>
  );
}
