import { io, type Socket } from "socket.io-client";
import { getAccessToken, PRODUCTION_API_BASE_URL } from "./api";

let socket: Socket | null = null;

function getSocketURL(): string {
  if (import.meta.env.DEV) return "http://localhost:5113";
  const target = (import.meta.env.VITE_API_URL as string | undefined) || PRODUCTION_API_BASE_URL;
  return new URL(target, window.location.origin).origin;
}

export function connectSocket(): Socket {
  if (socket && socket.connected) return socket;
  const token = getAccessToken();
  if (!token) throw new Error("No access token for socket");

  socket = io(getSocketURL(), {
    path: "/socket.io",
    transports: ["websocket", "polling"],
    auth: { token },
    withCredentials: true,
    reconnection: true,
    reconnectionAttempts: Infinity,
    reconnectionDelay: 2000,
  });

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
