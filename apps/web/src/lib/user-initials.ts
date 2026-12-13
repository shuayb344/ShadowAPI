/**
 * Derive up to two initials for a circular user avatar from the display
 * name, falling back to the email address when there is no name.
 */
export function getUserInitials(name: string | null, email: string): string {
  const source = name?.trim() ? name.trim() : email;
  const parts = source
    .split(/[\s@._-]+/)
    .filter(Boolean)
    .slice(0, 2);

  if (parts.length === 0) {
    return "?";
  }

  return parts
    .map((part) => part.charAt(0).toUpperCase())
    .join("")
    .slice(0, 2);
}
