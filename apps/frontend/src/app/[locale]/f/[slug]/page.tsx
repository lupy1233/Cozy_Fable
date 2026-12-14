'use client';

import { use } from 'react';
import { BrandedFormLanding } from './branded-form-landing';

// PL-3 (D-OR-36): /f/<slug> — formularul de cerere cu brandul unei firme Platinum. Doar link (fara iframe /
// script): antetele X-Frame-Options DENY din next.config raman si aici.
export default function BrandedFormPage({ params }: { params: Promise<{ slug: string }> }) {
  const { slug } = use(params);
  return <BrandedFormLanding slug={slug} />;
}
