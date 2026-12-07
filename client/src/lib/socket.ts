import { io, type Socket } from "socket.io-client";
import { getAccessToken, PRODUCTION_API_BASE_URL, refreshAccessToken } from "./api";

let socket: Socket | null = null;

function getSocketURL(): string {
  if (import.meta.env.DEV) return "http://localhost:5113";
  const target = (import.meta.env.VITE_API_URL as string | undefined) || PRODUCTION_API_BASE_URL;
  return new URL(target, window.location.origin).origin;
}

/** Consecutive auth rejections tolerated before giving up until the next page load. */
const MAX_AUTH_RETRIES = 3;

export function connectSocket(): Socket {
  // An existing socket reconnects by itself. Replacing it while it is between
  // connections would orphan every listener already registered on it.
  if (socket) return socket;
  if (!getAccessToken()) throw new Error("No access token for socket");

  const created = io(getSocketURL(), {
    path: "/socket.io",
    transports: ["websocket", "polling"],
    // A function, not a value: it runs on every (re)connect, so a reconnect
    // presents the current access token instead of the one captured when the
    // socket was first opened — which expires after 15 minutes.
    auth: (cb) => cb({ token: getAccessToken() ?? "" }),
    withCredentials: true,
    reconnection: true,
    reconnectionAttempts: Infinity,
    reconnectionDelay: 2000,
  });

  let authRetries = 0;
  created.on("connect", () => {
    authRetries = 0;
  });
  created.on("connect_error", (err) => {
    // Transport failures leave the socket active and it retries on its own. An
    // auth rejection from the server is final in Socket.IO v4, so refresh the
    // token (through the shared single-flight refresh) and reconnect manually.
    if (created.active || !/token|auth/i.test(err.message)) return;
    if (authRetries >= MAX_AUTH_RETRIES) return;
    authRetries++;
    refreshAccessToken()
      // Skip if this socket was closed meanwhile (logout or account switch)
      .then(() => {
        if (socket === created) created.connect();
      })
      .catch(() => {
        // Refresh failed: the session itself is over, and the HTTP client's
        // session-expired handling takes the user back to sign in.
      });
  });

  socket = created;
  return socket;
}

export function disconnectSocket(): void {
  if (socket) {
    socket.disconnect();
    socket = null;
  }
}

export function getSocket(): Socket | null {
  return socket;
}
