import type { Socket } from 'socket.io-client';

// Conexiunea live a paginii: una singura, pornita de useRealtimeSync si oprita la deconectare.
// Fisier separat de hooks/use-socket.ts (2026-12-28): curatenia de la deconectare (lib/session-cleanup) e pe fiecare
// pagina publica, iar prin use-socket aducea si socket.io-client, de care vizitatorul nu are nevoie. Aici intra doar tipul.
let socket: Socket | null = null;

export function realtimeSocket(open: () => Socket): Socket {
  socket ??= open();
  return socket;
}

// logout: nicio conexiune ramasa pe camerele userului anterior; urmatorul
// useRealtimeSync creeaza un socket nou cu cookie-urile noi
export function disconnectRealtime(): void {
  socket?.disconnect();
  socket = null;
}
