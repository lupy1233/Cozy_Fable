import type { ReactNode } from 'react';

// Bara fixa de jos pentru modificari nesalvate: ce s-a schimbat in stanga, actiunile in dreapta.
// Spatiul de sub continut (ca bara sa nu acopere ultimele campuri) vine din console.css, prin :has.
export function ActionBar({ title, note, children }: { title: ReactNode; note?: ReactNode; children: ReactNode }) {
  return (
    <div className="adm-bar" role="status">
      <div className="adm-between">
        <div className="adm-grow">
          <b>{title}</b>
          {note && <small>{note}</small>}
        </div>
        <div className="adm-flex">{children}</div>
      </div>
    </div>
  );
}
