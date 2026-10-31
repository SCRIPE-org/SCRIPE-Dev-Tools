const LOOPBACK_HOSTS = new Set(["localhost", "127.0.0.1", "[::1]"]);

/** Restrict the local engine-token endpoint to the Studio loopback origin. */
export function isAllowedStudioTokenRequest(hostHeader: string | null, originHeader: string | null): boolean {
  if (!hostHeader) return false;

  let requestUrl: URL;
  try {
    requestUrl = new URL(`http://${hostHeader}`);
  } catch {
    return false;
  }

  if (
    requestUrl.username ||
    requestUrl.password ||
    requestUrl.pathname !== "/" ||
    requestUrl.search ||
    requestUrl.hash ||
    !LOOPBACK_HOSTS.has(requestUrl.hostname.toLowerCase())
  ) {
    return false;
  }

  if (originHeader === null) return true;

  let originUrl: URL;
  try {
    originUrl = new URL(originHeader);
  } catch {
    return false;
  }

  return (
    originUrl.protocol === "http:" &&
    !originUrl.username &&
    !originUrl.password &&
    LOOPBACK_HOSTS.has(originUrl.hostname.toLowerCase()) &&
    originUrl.host.toLowerCase() === requestUrl.host.toLowerCase()
  );
}
