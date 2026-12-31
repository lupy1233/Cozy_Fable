import { Loader2 } from 'lucide-react';

// Locul editorului pana poate fi desenat: cat se incarca codul scenei (dynamic.tsx) si cat o piesa
// noua isi primeste configuratia de pornire. Are inaltimile editorului (editor-stage.tsx), si cu telefonul
// tinut pe lat: fara el pagina s-ar scurta o clipa, iar derularea facuta de formular pana la ecranul piesei s-ar pierde.
export function EditorPlaceholder() {
  return (
    <div data-testid="editor-placeholder" className="flex flex-col gap-2">
      <div className="grid h-[clamp(7.25rem,calc(100svh-28.75rem),46svh)] w-full place-items-center rounded-xl border border-border-2 bg-surface-2 lg:h-[clamp(20rem,calc(100svh-28.5rem),34rem)] sm:[@media(max-height:479px)]:h-[clamp(9rem,calc(100svh-9.5rem),20rem)]">
        <Loader2 aria-hidden className="h-6 w-6 animate-spin text-muted-foreground motion-reduce:animate-none" />
      </div>
      <div aria-hidden className="h-[3.25rem] rounded-xl bg-surface-2" />
      <div aria-hidden className="h-[5.5rem] rounded-xl bg-surface-2" />
    </div>
  );
}
