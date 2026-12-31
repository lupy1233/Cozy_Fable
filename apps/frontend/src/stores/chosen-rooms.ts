import type { RoomType } from '@marketplace/shared';
import { create } from 'zustand';

// Camerele alese pe prima pagina, pana ajung intr-o cerere. Traiesc doar in memoria paginii (nicio cheie noua in browser):
// tin la trecerea spre formular si inapoi, se pierd la reincarcare. Le scrie casa (landing/room-choice.tsx); le ia
// predarea (landing/room-handover.ts) sau, cand exista deja o cerere inceputa, „Începe o cerere nouă” din formular.
type ChosenRooms = {
  rooms: readonly RoomType[];
  toggle: (type: RoomType) => void;
};

export const useChosenRooms = create<ChosenRooms>()((set) => ({
  rooms: [],
  toggle: (type) => set(({ rooms }) => ({ rooms: rooms.includes(type) ? rooms.filter((r) => r !== type) : [...rooms, type] })),
}));

/** camerele alese, o singura data: cine le ia le pune in cerere (sau le uita) */
export function takeChosenRooms(): readonly RoomType[] {
  const { rooms } = useChosenRooms.getState();
  if (rooms.length > 0) useChosenRooms.setState({ rooms: [] });
  return rooms;
}
