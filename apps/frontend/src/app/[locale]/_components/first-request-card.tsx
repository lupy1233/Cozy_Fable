'use client';

import { Plus } from 'lucide-react';
import { useTranslations } from 'next-intl';
import type { ReactNode } from 'react';
import { PictureHeader } from '@/components/media/picture-header';
import { SafeRender } from '@/components/media/render-picture';
import { RoomCover } from '@/components/media/room-cover';
import { Button } from '@/components/ui/button';
import { Link } from '@/i18n/routing';

/** Primul lucru de facut intr-un cont nou: o poza mare, ce urmeaza si „Cerere nouă”. Pe „acasă” si in lista goala. */
export function FirstRequestCard({ title, body, picture }: { title: ReactNode; body: ReactNode; picture: string | readonly string[] }) {
  const t = useTranslations('Nav');
  return (
    <PictureHeader
      variant="card"
      titleAs="h2"
      pictureClassName="h-[203px] lg:min-h-[400px]"
      picture={
        <SafeRender
          name={picture}
          alt=""
          priority
          sizes="(min-width: 1152px) 640px, (min-width: 1024px) 58vw, 100vw"
          className="object-[50%_62%]"
          fallback={<RoomCover roomTypes={['KITCHEN']} size="hero" ratio="fill" priority />}
        />
      }
      title={title}
      subtitle={<span className="text-ink-2">{body}</span>}
      actions={
        <Button asChild variant="walnut" size="xl" className="w-full sm:w-auto">
          <Link href="/requests/new">
            <Plus aria-hidden />
            {t('newRequest')}
          </Link>
        </Button>
      }
    />
  );
}
