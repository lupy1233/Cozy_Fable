import { fireEvent, render, screen } from '@testing-library/react';
import { NextIntlClientProvider } from 'next-intl';
import { createRef } from 'react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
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
