import type { RequestDto } from '@marketplace/shared';
import { roomSnapshotAttachment } from '@/components/configurator/room-snapshot';
import { coverRooms } from '@/components/media/room-cover';
import type { OwnPicture } from './request-cover';

// Modelul 3D facut de client, ca poza a cererii (RequestCover `own`). Sta separat de RequestCover fiindca regula din
// roomSnapshotAttachment aduce tot pachetul comun, de care pagina „acasă” si lista nu au nevoie.
//
// Doar cand cererea e pentru piese: la o bucatarie cu o biblioteca langa ea, fata cererii ramane bucataria, ca in lista.
// Dintre piese castiga prima (in ordinea copertii) care chiar are o poza.
export function ownPicture(request: Pick<RequestDto, 'rooms' | 'attachments'>): OwnPicture | null {
  const order = coverRooms(request.rooms.map((r) => r.roomType));
  if (!order[0]?.startsWith('PIECE_')) return null;
  for (const type of order) {
    for (const room of request.rooms) {
      if (room.roomType !== type) continue;
      const url = roomSnapshotAttachment(room, request.attachments)?.downloadUrl;
      if (url) return { url, roomType: room.roomType, roomId: room.id };
    }
  }
  return null;
}
