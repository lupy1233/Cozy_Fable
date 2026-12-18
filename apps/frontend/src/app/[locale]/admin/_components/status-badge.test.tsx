import { render, screen } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import { StatusBadge } from './status-badge';

vi.mock('@/i18n/routing', () => ({
  Link: ({ children, href }: { children: React.ReactNode; href: string }) => <a href={href}>{children}</a>,
}));

// etapa 12, k2: randul vizibil arata eticheta, iar codul tehnic ramane in tooltip si in data-code
describe('StatusBadge (consola)', () => {
  it('arata eticheta si tine codul in title / data-code', () => {
    render(<StatusBadge status="IN_EXECUTION" label="În execuție" />);
    const badge = screen.getByText('În execuție');
    expect(badge).toHaveAttribute('title', 'IN_EXECUTION');
    expect(badge).toHaveAttribute('data-code', 'IN_EXECUTION');
    expect(badge).toHaveClass('adm-green');
    expect(screen.queryByText('IN_EXECUTION')).not.toBeInTheDocument();
  });

  it('o stare necunoscuta ramane neutra', () => {
    render(<StatusBadge status="NOUA" label="Nouă" />);
    expect(screen.getByText('Nouă').className).toBe('adm-badge adm-dot');
  });
});
