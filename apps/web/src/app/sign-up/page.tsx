"use client";

import { useEffect, useRef, useState, type FormEvent } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { Mail, UserRound } from "lucide-react";

import { AuthSplitShell } from "../../components/auth/AuthSplitShell";
import { PasswordField } from "../../components/auth/PasswordField";
import { Alert } from "../../components/ui/Alert";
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
  const { data: session, isPending: isSessionPending } = useSession();

  const isMountedRef = useRef(true);
  const isSubmittingRef = useRef(false);
  const requestIdRef = useRef(0);
  const hasRedirectedRef = useRef(false);

  const [name, setName] = useState("");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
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

  return (
    <AuthSplitShell
      title="Create an account"
      subtitle="Enter your details to register for ShadowAPI"
      brandHeadline="Ship resilient clients faster."
      brandDescription="Create mock endpoints, conditional scenarios, and CORS rules in seconds—no backend dependencies required."
      specimenVariant="sign-up"
      statusMessage={statusMessage}
      footer={
        <p className="text-center text-sm text-muted-foreground">
          Already have an account?{" "}
          <Link
            href={buildAuthSwitchHref(
              "/sign-in",
              typeof window !== "undefined" ? window.location.search : "",
            )}
            className="font-medium text-accent underline underline-offset-4 transition-colors hover:text-primary-hover"
          >
            Sign in
          </Link>
        </p>
      }
    >
      {error && <Alert variant="error">{error}</Alert>}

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
          leadingIcon={
            <UserRound
              aria-hidden="true"
              focusable="false"
              className="h-4 w-4"
              strokeWidth={1.75}
            />
          }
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
          hint={`Must be at least ${MIN_SIGNUP_PASSWORD_LENGTH} characters.`}
          error={passwordError ?? undefined}
        />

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
    </AuthSplitShell>
  );
}
