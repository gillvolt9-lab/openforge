/**
 * IPC hardening helpers. Only the app's own renderer page may call privileged handlers;
 * anything else (a navigated frame, a webview, devtools-injected iframe) is refused.
 */
export function isTrustedSender(frameUrl: string | undefined, trusted: { fileUrl?: string; devUrl?: string }): boolean {
  if (!frameUrl) return false;
  if (trusted.devUrl && new URL(frameUrl).origin === new URL(trusted.devUrl).origin) return true;
  if (!trusted.fileUrl) return false;
  const strip = (u: string) => u.split("#")[0]!.split("?")[0]!;
  return strip(frameUrl) === strip(trusted.fileUrl);
}

/** Remove personal paths and obvious credentials from text written to crash logs. */
export function sanitizeForLog(text: string, home: string): string {
  return text
    .split(home).join("~")
    .replace(/\/Users\/[^/\s)]+/g, "/Users/<user>")
    .replace(/(sk-[A-Za-z0-9_-]{8,})/g, "[redacted]")
    .replace(/(Bearer\s+)[A-Za-z0-9._-]+/gi, "$1[redacted]");
}
