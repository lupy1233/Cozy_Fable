// Caseta in care intra orice poza (RoomCover, SafeRender, RenderPicture, PhotoCollage): poza umple caseta, fara coltul ei.
// Inaltimea sau raportul le da caseta. <picture> are display: contents, deci acolo se aseaza direct <img>-ul din el.
export const pictureSlot =
  'relative overflow-hidden bg-surface-3 [&>*]:absolute [&>*]:inset-0 [&>*]:h-full [&>*]:w-full [&>*]:rounded-none [&>picture>img]:absolute [&>picture>img]:inset-0 [&>picture>img]:h-full [&>picture>img]:object-cover';
