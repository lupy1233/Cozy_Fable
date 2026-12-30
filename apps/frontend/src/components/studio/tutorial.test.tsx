import { fireEvent, render, screen } from '@testing-library/react';
import { NextIntlClientProvider } from 'next-intl';
import { createRef } from 'react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import en from '../../messages/en.json';
import ro from '../../messages/ro.json';
import { useStudioDrag } from './studio-drag';
import { StudioTutorial, TUTORIAL_STEPS } from './tutorial';

const ORBIT = TUTORIAL_STEPS.findIndex((s) => s.key === 'orbit');

function openOrbitMission() {
  const onPhase = vi.fn(), canvasRef = createRef<HTMLDivElement>();
  const view = render(
    <NextIntlClientProvider locale="ro" messages={ro}>
      <div ref={canvasRef}><canvas /></div>
      <StudioTutorial phase={ORBIT} onPhase={onPhase} canvasRef={canvasRef} />
    </NextIntlClientProvider>,
  );
  const canvas = view.container.querySelector('canvas')!;
  const drag = () => {
    fireEvent.pointerDown(canvas, { button: 0, clientX: 100, clientY: 100 });
    fireEvent.pointerMove(window, { clientX: 150, clientY: 100 });
    fireEvent.pointerUp(window, { clientX: 150, clientY: 100 });
  };
  return { onPhase, canvas, drag };
}

describe('turul, spus pentru ecranul din mana', () => {
  const T = ro.Studio.tutorial;
  const show = (phase: number | 'finale') => render(
    <NextIntlClientProvider locale="ro" messages={ro}>
      <StudioTutorial phase={phase} onPhase={vi.fn()} canvasRef={createRef<HTMLDivElement>()} />
    </NextIntlClientProvider>,
  );
  const forFinger = '[@media(pointer:coarse)]:inline', forMouse = '[@media(pointer:coarse)]:hidden';

  it.each(['movePiece', 'rotatePiece', 'adjustOpening', 'undo'] as const)('misiunea %s are si varianta pentru deget; pe un ecran se vede doar una', (key) => {
    const { unmount } = show(TUTORIAL_STEPS.findIndex((s) => s.key === key));
    expect(screen.getByText(T.steps[key].body).className).toContain(forMouse);
    expect(screen.getByText(T.finger[key]).className).toContain(forFinger);
    unmount();
  });

  it('variantele pentru deget nu pomenesc mouse, clic, rotita sau taste', () => {
    for (const text of [...Object.values(ro.Studio.tutorial.finger), ...Object.values(en.Studio.tutorial.finger)])
      expect(text).not.toMatch(/[Mm]ouse|[Cc]lic|[Rr]otiț|wheel|săge(ț|t)ile|arrow key|Shift|Ctrl|(?<!\p{L})[RFC](?!\p{L})|„\?”|“\?”/u);
  });

  it('finalul spune pe telefon ca turul se reia de sub cele trei puncte', () => {
    show('finale');
    expect(screen.getByText(T.finaleReplay).className).toContain('max-sm:hidden');
    expect(screen.getByText(T.finger.finaleReplay).className).toContain('sm:hidden');
    // numele butonului din panoul „Mai multe”
    expect(T.finger.finaleReplay).toContain(T.replay);
    expect(en.Studio.tutorial.finger.finaleReplay).toContain(en.Studio.tutorial.replay);
  });
});

describe('fereastra de la finalul turului', () => {
  it('ia focusul si il tine inauntru; Esc inchide turul si da focusul inapoi', () => {
    vi.spyOn(HTMLElement.prototype, 'getClientRects').mockReturnValue([{}] as never);
    const onPhase = vi.fn(), outside = document.body.appendChild(document.createElement('button'));
    outside.focus();
    const { unmount } = render(
      <NextIntlClientProvider locale="ro" messages={ro}>
        <StudioTutorial phase="finale" onPhase={onPhase} canvasRef={createRef<HTMLDivElement>()} />
      </NextIntlClientProvider>,
    );
    const dialog = screen.getByRole('dialog');
    expect(dialog).toContainElement(document.activeElement as HTMLElement);
    outside.focus();
    expect(dialog).toContainElement(document.activeElement as HTMLElement);
    fireEvent.keyDown(document, { key: 'Escape' });
    expect(onPhase).toHaveBeenCalledWith(null);
    unmount();
    expect(document.activeElement).toBe(outside);
    outside.remove();
    vi.restoreAllMocks();
  });
});

describe('misiunea „plimba-te in jurul ei”', () => {
  it('butoanele vederii se numesc doar pe ecranele pe care se vad', () => {
    openOrbitMission();
    const views = screen.getByText(ro.Studio.tutorial.steps.orbit.views);
    expect(views.className).toContain('max-lg:hidden');
  });

  beforeEach(() => useStudioDrag.setState({ preview: null, openingId: null, held: false }));

  it('se bifeaza cand gestul roteste camera sau cand se apropie cu rotita', () => {
    const { onPhase, drag } = openOrbitMission();
    drag();
    expect(onPhase).toHaveBeenCalledWith(ORBIT + 1);
    const wheel = openOrbitMission();
    fireEvent.wheel(wheel.canvas);
    expect(wheel.onPhase).toHaveBeenCalledWith(ORBIT + 1);
  });

  it('mutarea unei piese nu o bifeaza, desi scena se schimba abia la eliberare', () => {
    const { onPhase, drag } = openOrbitMission();
    useStudioDrag.setState({ held: true });
    drag();
    expect(onPhase).not.toHaveBeenCalled();
  });
});
