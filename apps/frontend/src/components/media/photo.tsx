'use client';

import { useState, type ImgHTMLAttributes, type ReactNode } from 'react';

/** fisierul din spatele unei adrese semnate, ca doua raspunsuri ale serverului sa nu para doua poze */
export const photoFile = (url: string) => url.split('?')[0];

type PhotoProps = Omit<ImgHTMLAttributes<HTMLImageElement>, 'src' | 'alt' | 'onError'> & {
  src: string;
  alt: string;
  /** ce se vede daca poza nu se incarca (link expirat, fisier sters) */
  fallback?: ReactNode;
  onFail?: (src: string) => void;
};

// Poza unui client sau a unei firme (adresa vine de la server si poate expira): la eroare arata `fallback`,
// niciodata iconita de imagine rupta a browserului. Serverul da la fiecare raspuns alta semnatura (partea de dupa „?”) pentru
// acelasi fisier: o poza deja incarcata ramane pe adresa ei, altfel s-ar descarca din nou la fiecare reimprospatare.
export function Photo({ src: latest, alt, fallback = null, onFail, onLoad, ...props }: PhotoProps) {
  const [seen, setSeen] = useState<string | null>(null);
  const [failed, setFailed] = useState<string | null>(null);
  const src = seen && photoFile(seen) === photoFile(latest) ? seen : latest;
  const fail = () => {
    setSeen(null);
    setFailed(src);
    onFail?.(src);
  };
  if (failed === src) return <>{fallback}</>;
  return (
    // eslint-disable-next-line @next/next/no-img-element -- originale servite cu adresa semnata, nu trec prin optimizator
    <img
      {...props}
      src={src}
      alt={alt}
      // o poza rupta in HTML-ul de pe server da eroare inainte sa asculte React: o verificam la montare
      ref={(el) => {
        if (el?.complete && el.naturalWidth === 0 && el.currentSrc) fail();
      }}
      onLoad={(e) => {
        setSeen(src);
        onLoad?.(e);
      }}
      onError={fail}
    />
  );
}
