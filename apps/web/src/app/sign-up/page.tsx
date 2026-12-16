"use client";

import { useEffect, useId, useRef, useState, type FormEvent } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";

import { BrandMark } from "../../components/BrandMark";
import { Button } from "../../components/ui/Button";
import { Input } from "../../components/ui/Input";
import { signUp, useSession } from "../../lib/auth-client";
import {
  buildAuthSwitchHref,
  hasSignedOAuthQuery,
  resolvePostAuthRedirect,
} from "../../lib/oauth-continuation";

const BASIC_EMAIL_REGEX = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const MIN_SIGNUP_PASSWORD_LENGTH = 8;

export default function SignUpPage() {
  const router = useRouter();
  const passwordHintId = useId();
  const passwordErrorId = useId();
  const { data: session, isPending: isSessionPending } = useSession();

  const isMountedRef = useRef(true);
  const isSubmittingRef = useRef(false);
  const requestIdRef = useRef(0);
  const hasRedirectedRef = useRef(false);

  const [name, setName] = useState("");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [showPassword, setShowPassword] = useState(false);
  const [nameError, setNameError] = useState<string | null>(null);
  const [emailError, setEmailError] = useState<string | null>(null);
  const [passwordError, setPasswordError] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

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

    if (isSubmittingRef.current || loading) {
      return;
    }

    const trimmedName = name.trim();
    const nextNameError = trimmedName ? null : "Name is required.";

    const trimmedEmail = email.trim();
    let nextEmailError: string | null = null;
    if (!trimmedEmail) {
      nextEmailError = "Email is required.";
    } else if (!BASIC_EMAIL_REGEX.test(trimmedEmail)) {
      nextEmailError = "Enter a valid email address.";
    }

    let nextPasswordError: string | null = null;
    if (!password.trim()) {
      nextPasswordError = "Password is required.";
    } else if (password.length < MIN_SIGNUP_PASSWORD_LENGTH) {
      nextPasswordError = `Password must be at least ${MIN_SIGNUP_PASSWORD_LENGTH} characters.`;
    }

    setNameError(nextNameError);
    setEmailError(nextEmailError);
    setPasswordError(nextPasswordError);
    setError(null);

    if (nextNameError || nextEmailError || nextPasswordError) {
      return;
    }

    const requestId = ++requestIdRef.current;
    isSubmittingRef.current = true;
    setLoading(true);

    try {
      const response = await signUp.email({
        name: trimmedName,
        email: trimmedEmail,
        password,
      });

      if (!isMountedRef.current || requestIdRef.current !== requestId) {
        return;
      }

      if (response.error) {
        setError(
          response.error.message ||
            "Failed to create account. Please try again.",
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
      if (requestIdRef.current === requestId) {
        isSubmittingRef.current = false;
        if (isMountedRef.current) {
          setLoading(false);
        }
      }
    }
  }

  const statusMessage = isSessionPending
    ? "Checking session..."
    : !isOAuthFlow && session?.user
      ? "Redirecting to dashboard..."
      : null;

  if (statusMessage) {
    return (
      <main className="flex min-h-screen items-center justify-center bg-background px-4 py-12 text-foreground sm:px-6 lg:px-8">
        <div className="w-full max-w-md border border-border bg-surface p-8 text-center clip-angular">
          <div className="flex justify-center">
            <BrandMark />
          </div>
          <p
            role="status"
            className="mt-4 text-sm font-medium text-muted-foreground"
          >
            {statusMessage}
          </p>
        </div>
      </main>
    );
  }

  const passwordDescribedBy =
    [passwordHintId, passwordError ? passwordErrorId : undefined]
      .filter(Boolean)
      .join(" ") || undefined;

  return (
    <main className="flex min-h-screen items-center justify-center bg-background px-4 py-12 text-foreground sm:px-6 lg:px-8">
      <div className="w-full max-w-md space-y-6 border border-border bg-surface p-8 clip-angular">
        <div className="space-y-3 text-center">
          <div className="flex justify-center">
            <BrandMark />
          </div>
          <div className="space-y-1.5">
            <h1 className="font-display text-2xl font-bold tracking-tight text-foreground">
              Create an account
            </h1>
            <p className="text-sm text-muted-foreground">
              Enter your details to register for ShadowAPI
            </p>
          </div>
        </div>

        {error && (
          <div
            role="alert"
            className="border border-error/50 bg-error/10 px-4 py-3 text-sm text-error"
          >
            {error}
          </div>
        )}

        <form noValidate onSubmit={handleSubmit} className="space-y-4">
          <Input
            id="name"
            name="name"
            type="text"
            label="Name"
            required
            autoComplete="name"
            value={name}
            onChange={(e) => {
              setName(e.target.value);
              if (nameError) {
                setNameError(null);
              }
            }}
            disabled={loading}
            error={nameError ?? undefined}
            placeholder="Jane Doe"
          />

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
            disabled={loading}
            error={emailError ?? undefined}
            placeholder="jane@example.com"
          />

          <div className="w-full space-y-1.5">
            <label
              htmlFor="password"
              className="block text-sm font-medium text-foreground"
            >
              Password
              <span aria-hidden="true" className="ml-1 text-error">
                *
              </span>
            </label>

            <div className="relative flex items-center">
              <input
                id="password"
                name="password"
                type={showPassword ? "text" : "password"}
                required
                minLength={MIN_SIGNUP_PASSWORD_LENGTH}
                autoComplete="new-password"
                value={password}
                onChange={(e) => {
                  setPassword(e.target.value);
                  if (passwordError) {
                    setPasswordError(null);
                  }
                }}
                disabled={loading}
                aria-invalid={passwordError ? true : undefined}
                aria-describedby={passwordDescribedBy}
                placeholder="••••••••"
                className={`h-9 w-full border bg-surface px-3 pr-10 text-sm text-foreground placeholder:text-muted-foreground/70 transition-colors duration-150 focus:outline-none disabled:cursor-not-allowed disabled:opacity-50 ${
                  passwordError
                    ? "border-error focus:border-error"
                    : "border-border-strong focus:border-primary"
                }`}
              />

              <button
                type="button"
                onClick={() => setShowPassword((prev) => !prev)}
                disabled={loading}
                aria-label={showPassword ? "Hide password" : "Show password"}
                aria-pressed={showPassword}
                className="absolute right-2 p-1.5 text-muted-foreground transition-colors hover:text-foreground focus-visible:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary focus-visible:ring-offset-2 focus-visible:ring-offset-surface disabled:cursor-not-allowed disabled:opacity-50"
              >
                {showPassword ? (
                  <svg
                    aria-hidden="true"
                    className="h-4 w-4"
                    viewBox="0 0 24 24"
                    fill="none"
                    stroke="currentColor"
                    strokeWidth="1.75"
                    strokeLinecap="round"
                    strokeLinejoin="round"
                  >
                    <path d="M17.94 17.94A10.07 10.07 0 0 1 12 20c-7 0-11-8-11-8a18.45 18.45 0 0 1 5.06-5.94" />
                    <path d="M9.9 4.24A9.12 9.12 0 0 1 12 4c7 0 11 8 11 8a18.5 18.5 0 0 1-2.16 3.19" />
                    <path d="M14.12 14.12a3 3 0 1 1-4.24-4.24" />
                    <line x1="1" y1="1" x2="23" y2="23" />
                  </svg>
                ) : (
                  <svg
                    aria-hidden="true"
                    className="h-4 w-4"
                    viewBox="0 0 24 24"
                    fill="none"
                    stroke="currentColor"
                    strokeWidth="1.75"
                    strokeLinecap="round"
                    strokeLinejoin="round"
                  >
                    <path d="M1 12s4-8 11-8 11 8 11 8-4 8-11 8-11-8-11-8z" />
                    <circle cx="12" cy="12" r="3" />
                  </svg>
                )}
              </button>
            </div>

            <p id={passwordHintId} className="text-xs text-muted-foreground">
              Must be at least {MIN_SIGNUP_PASSWORD_LENGTH} characters.
            </p>

            {passwordError && (
              <p
                id={passwordErrorId}
                role="alert"
                className="text-xs text-error"
              >
                {passwordError}
              </p>
            )}
          </div>

          <Button
            type="submit"
            variant="primary"
            size="lg"
            loading={loading}
            loadingText="Creating account..."
            className="w-full"
          >
            Sign up
          </Button>
        </form>

        <p className="border-t border-border pt-4 text-center text-sm text-muted-foreground">
          Already have an account?{" "}
          <Link
            href={buildAuthSwitchHref(
              "/sign-in",
              typeof window !== "undefined" ? window.location.search : "",
            )}
            className="font-medium text-primary underline underline-offset-4 transition-colors hover:text-primary-hover"
          >
            Sign in
          </Link>
        </p>
      </div>
    </main>
  );
}
