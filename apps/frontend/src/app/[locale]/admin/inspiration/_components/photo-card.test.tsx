import { fireEvent, render, screen } from '@testing-library/react';
import type { InspirationPhotoDto } from '@marketplace/shared';
import { NextIntlClientProvider } from 'next-intl';
import { describe, expect, it, vi } from 'vitest';
import ro from '../../../../../messages/ro.json';
import { PhotoCard } from './photo-card';

vi.mock('@/i18n/routing', () => ({
  Link: ({ children, href }: { children: React.ReactNode; href: string }) => <a href={href}>{children}</a>,
}));

// PL-3: verificarea pozelor trimise de firme din portofoliu (aprobare / respingere cu motiv)

const a = ro.AdminInspiration;

function photo(over: Partial<InspirationPhotoDto> = {}): InspirationPhotoDto {
  return {
    id: 'ph1',
    title: 'Bucătărie de probă',
    roomType: 'KITCHEN',
    colors: [],
    materials: [],
    systems: [],
    imageUrl: 'https://storage/get/k1',
    sourceUrl: null,
    featured: false,
    published: false,
    company: { id: 'c1', name: 'Firma de probă' },
    source: 'COMPANY',
    reviewStatus: 'PENDING',
    rejectionReason: null,
    companyHasPortfolioFeature: true,
    ...over,
  } as unknown as InspirationPhotoDto;
}

function renderCard(p: InspirationPhotoDto, onReview = vi.fn()) {
  render(
    <NextIntlClientProvider locale="ro" messages={ro} timeZone="Europe/Bucharest">
      <PhotoCard photo={p} onToggle={vi.fn()} onDelete={vi.fn()} onUpload={vi.fn()} onEdit={vi.fn()} uploading={false} onReview={onReview} />
    </NextIntlClientProvider>,
  );
  return onReview;
}

describe('PhotoCard — poze trimise de firme (PL-3)', () => {
  it('in asteptare: aproba direct; publicarea manuala si inlocuirea pozei nu exista', () => {
    const onReview = renderCard(photo());
    expect(screen.getByText(a.review.status.PENDING)).toBeInTheDocument();
    expect(screen.queryByLabelText(a.published)).not.toBeInTheDocument();
    expect(screen.getByLabelText(a.featured)).toBeInTheDocument();
    expect(screen.queryByText(a.replaceImage)).not.toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: a.review.approve }));
    expect(onReview).toHaveBeenCalledWith('approve');
  });

  it('respingerea cere un motiv de minimum 3 caractere', () => {
    const onReview = renderCard(photo());
    fireEvent.click(screen.getByRole('button', { name: a.review.reject }));
    const confirm = screen.getAllByRole('button', { name: a.review.rejectConfirm }).at(-1) as HTMLButtonElement;
    expect(confirm).toBeDisabled();
    fireEvent.change(screen.getByLabelText(a.review.rejectReasonLabel), { target: { value: '  Poza e neclară ' } });
    fireEvent.click(confirm);
    expect(onReview).toHaveBeenCalledWith('reject', 'Poza e neclară', null);
  });

  it('revizia PL-3: respingerea trimite versiunea vazuta la deschiderea dialogului, nu una reincarcata intre timp', () => {
    const onReview = vi.fn();
    const card = (p: InspirationPhotoDto) => (
      <NextIntlClientProvider locale="ro" messages={ro} timeZone="Europe/Bucharest">
        <PhotoCard photo={p} onToggle={vi.fn()} onDelete={vi.fn()} onUpload={vi.fn()} onEdit={vi.fn()} uploading={false} onReview={onReview} />
      </NextIntlClientProvider>
    );
    const { rerender } = render(card(photo({ submittedAt: '2026-12-14T10:00:00.000Z' } as Partial<InspirationPhotoDto>)));
    fireEvent.click(screen.getByRole('button', { name: a.review.reject }));
    // lista se reincarca in spatele dialogului: firma a trimis o versiune noua
    rerender(card(photo({ submittedAt: '2026-12-14T10:05:00.000Z' } as Partial<InspirationPhotoDto>)));
    fireEvent.change(screen.getByLabelText(a.review.rejectReasonLabel), { target: { value: 'Poza e neclară' } });
    fireEvent.click(screen.getAllByRole('button', { name: a.review.rejectConfirm }).at(-1) as HTMLButtonElement);
    expect(onReview).toHaveBeenCalledWith('reject', 'Poza e neclară', '2026-12-14T10:00:00.000Z');
  });

  it('firma fara plan: nota ca poza nu se vede public', () => {
    renderCard(photo({ reviewStatus: 'APPROVED', companyHasPortfolioFeature: false } as Partial<InspirationPhotoDto>));
    expect(screen.getByText(a.review.planMissing)).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: a.review.approve })).not.toBeInTheDocument();
  });

  it('poza adaugata din Admin: fara butoane de verificare', () => {
    renderCard(photo({ source: 'ADMIN', reviewStatus: null } as Partial<InspirationPhotoDto>));
    expect(screen.queryByRole('button', { name: a.review.approve })).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: a.review.reject })).not.toBeInTheDocument();
  });
});
