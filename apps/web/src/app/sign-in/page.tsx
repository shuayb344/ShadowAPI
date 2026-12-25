"use client";

import { useEffect, useRef, useState, type FormEvent } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { Mail } from "lucide-react";

import { AuthSplitShell } from "../../components/auth/AuthSplitShell";
import { PasswordField } from "../../components/auth/PasswordField";
import { Alert } from "../../components/ui/Alert";
import { Button } from "../../components/ui/Button";
import { Input } from "../../components/ui/Input";
import { signIn, useSession } from "../../lib/auth-client";
import {
  buildAuthSwitchHref,
  hasSignedOAuthQuery,
  resolvePostAuthRedirect,
} from "../../lib/oauth-continuation";

const BASIC_EMAIL_REGEX = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

export default function SignInPage() {
  const router = useRouter();
  const { data: session, isPending: isSessionPending } = useSession();

  const isMountedRef = useRef(true);
  const isSubmittingRef = useRef(false);
  const requestIdRef = useRef(0);
  const hasRedirectedRef = useRef(false);

  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [emailError, setEmailError] = useState<string | null>(null);
  const [passwordError, setPasswordError] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);
  const [googleLoading, setGoogleLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const isBusy = loading || googleLoading;

  useEffect(() => {
    isMountedRef.current = true;
    return () => {
      isMountedRef.current = false;
      requestIdRef.current += 1;
      isSubmittingRef.current = false;
    };
  }, []);

  const isOAuthFlow =
    typeof window !== "undefined" &&
    hasSignedOAuthQuery(window.location.search);

  useEffect(() => {
    if (
      !isOAuthFlow &&
      !isSessionPending &&
      session?.user &&
      !hasRedirectedRef.current
    ) {
      hasRedirectedRef.current = true;
      router.replace("/dashboard");
    }
  }, [isOAuthFlow, isSessionPending, session, router]);

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();

    if (isSubmittingRef.current || isBusy) {
      return;
    }

    const trimmedEmail = email.trim();
    let nextEmailError: string | null = null;
    if (!trimmedEmail) {
      nextEmailError = "Email is required.";
    } else if (!BASIC_EMAIL_REGEX.test(trimmedEmail)) {
      nextEmailError = "Enter a valid email address.";
    }

    const nextPasswordError = password.trim()
      ? null
      : "Password is required.";

    setEmailError(nextEmailError);
    setPasswordError(nextPasswordError);
    setError(null);

    if (nextEmailError || nextPasswordError) {
      return;
    }

    const requestId = ++requestIdRef.current;
    isSubmittingRef.current = true;
    setLoading(true);

    try {
      const response = await signIn.email({
        email: trimmedEmail,
        password,
      });

      if (!isMountedRef.current || requestIdRef.current !== requestId) {
        return;
      }

      if (response.error) {
        setError(
          response.error.message ||
            "Failed to sign in. Please check your credentials and try again.",
        );
        return;
      }

      const search =
        typeof window !== "undefined" ? window.location.search : "";
      const next = resolvePostAuthRedirect(response.data, search);
      if (next.kind === "oauth") {
        window.location.assign(next.url);
        return;
      }
      if (next.kind === "missing_continuation") {
        setError(
          "Unable to continue OAuth authorization. Please restart from the application.",
        );
        return;
      }

      router.push("/dashboard");
    } catch {
      if (!isMountedRef.current || requestIdRef.current !== requestId) {
        return;
      }
      setError("Network error. Please check your connection and try again.");
    } finally {
      isSubmittingRef.current = false;
      if (isMountedRef.current && requestIdRef.current === requestId) {
        setLoading(false);
      }
    }
  }

  async function handleGoogleSignIn() {
    if (isSubmittingRef.current || isBusy) {
      return;
    }

    setEmailError(null);
    setPasswordError(null);
    setError(null);

    const requestId = ++requestIdRef.current;
    isSubmittingRef.current = true;
    setGoogleLoading(true);

    try {
      const origin = window.location.origin;
      const search = window.location.search;
      const hasOAuthQuery = hasSignedOAuthQuery(search);
      const callbackPath = hasOAuthQuery
        ? buildAuthSwitchHref("/consent", search)
        : "/dashboard";
      const errorCallbackPath = hasOAuthQuery
        ? buildAuthSwitchHref("/sign-in", search)
        : "/sign-in";
      const response = await signIn.social({
        provider: "google",
        callbackURL: `${origin}${callbackPath}`,
        errorCallbackURL: `${origin}${errorCallbackPath}`,
      });

      if (!isMountedRef.current || requestIdRef.current !== requestId) {
        return;
      }

      if (response.error) {
        setError(
          response.error.message ||
            "Failed to start Google sign-in. Please try again.",
        );
      }
    } catch {
      if (!isMountedRef.current || requestIdRef.current !== requestId) {
        return;
      }
      setError("Network error. Please check your connection and try again.");
    } finally {
      isSubmittingRef.current = false;
      if (isMountedRef.current && requestIdRef.current === requestId) {
        setGoogleLoading(false);
      }
    }
  }

  const statusMessage = isSessionPending
    ? "Checking session..."
    : !isOAuthFlow && session?.user
      ? "Redirecting to dashboard..."
      : null;

  return (
    <AuthSplitShell
      title="Sign in"
      subtitle="Enter your credentials to access your account"
      brandHeadline="Deterministic APIs, on demand."
      brandDescription="Inspect payloads, simulate timeouts and 5xx failures, and verify client resilience before production."
      specimenVariant="sign-in"
      statusMessage={statusMessage}
      footer={
        <p className="text-center text-sm text-muted-foreground">
          Don&apos;t have an account?{" "}
          <Link
            href={buildAuthSwitchHref(
              "/sign-up",
              typeof window !== "undefined" ? window.location.search : "",
            )}
            className="font-medium text-accent underline underline-offset-4 transition-colors hover:text-primary-hover"
          >
            Sign up
          </Link>
        </p>
      }
    >
      {error && <Alert variant="error">{error}</Alert>}

      <form noValidate onSubmit={handleSubmit} className="space-y-4">
        <Input
          id="email"
          name="email"
          type="email"
          label="Email"
          required
          autoComplete="email"
          value={email}
          onChange={(e) => {
            setEmail(e.target.value);
            if (emailError) {
              setEmailError(null);
            }
          }}
          disabled={isBusy}
          error={emailError ?? undefined}
          placeholder="jane@example.com"
          leadingIcon={
            <Mail
              aria-hidden="true"
              focusable="false"
              className="h-4 w-4"
              strokeWidth={1.75}
            />
          }
        />

        <PasswordField
          id="password"
          name="password"
          label="Password"
          required
          autoComplete="current-password"
          value={password}
          onChange={(e) => {
            setPassword(e.target.value);
            if (passwordError) {
              setPasswordError(null);
            }
          }}
          disabled={isBusy}
          error={passwordError ?? undefined}
        />

        <Button
          type="submit"
          variant="primary"
          size="lg"
          disabled={isBusy}
          loading={loading}
          loadingText="Signing in..."
          className="w-full"
        >
          Sign in
        </Button>
      </form>

      <div className="relative flex items-center py-1" aria-hidden="true">
        <div className="flex-grow border-t border-border" />
        <span className="mx-3 shrink-0 type-technical-label">or</span>
        <div className="flex-grow border-t border-border" />
      </div>

      <Button
        type="button"
        variant="secondary"
        size="lg"
        disabled={isBusy}
        loading={googleLoading}
        loadingText="Redirecting to Google..."
        onClick={() => void handleGoogleSignIn()}
        className="w-full"
      >
        <svg
          aria-hidden="true"
          focusable="false"
          className="h-4 w-4 shrink-0"
          viewBox="0 0 24 24"
        >
          <path
            fill="#4285F4"
            d="M22.56 12.25c0-.78-.07-1.53-.2-2.25H12v4.26h5.92c-.26 1.37-1.04 2.53-2.21 3.31v2.77h3.57c2.08-1.92 3.28-4.74 3.28-8.09z"
          />
          <path
            fill="#34A853"
            d="M12 23c2.97 0 5.46-.98 7.28-2.66l-3.57-2.77c-.98.66-2.23 1.06-3.71 1.06-2.86 0-5.29-1.93-6.16-4.53H2.18v2.84C3.99 20.53 7.7 23 12 23z"
          />
          <path
            fill="#FBBC05"
            d="M5.84 14.09c-.22-.66-.35-1.36-.35-2.09s.13-1.43.35-2.09V7.07H2.18C1.43 8.55 1 10.22 1 12s.43 3.45 1.18 4.93l2.85-2.22.81-.62z"
          />
          <path
            fill="#EA4335"
            d="M12 5.38c1.62 0 3.06.56 4.21 1.64l3.15-3.15C17.45 2.09 14.97 1 12 1 7.7 1 3.99 3.47 2.18 7.07l3.66 2.84c.87-2.6 3.3-4.53 6.16-4.53z"
          />
        </svg>
        Continue with Google
      </Button>
    </AuthSplitShell>
  );
}
