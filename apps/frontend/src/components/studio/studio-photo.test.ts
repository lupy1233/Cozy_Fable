import { afterEach, describe, expect, it, vi } from 'vitest';
import { lendCamera, photoFile, photoFrame, roomPicture, savePhoto } from './studio-photo';

const saveBlob = vi.hoisted(() => vi.fn());
vi.mock('@/lib/download', () => ({ saveBlob }));

const picture = (blob: Blob | null = new Blob(['x'], { type: 'image/jpeg' })) => ({ toBlob: (done: (b: Blob | null) => void) => done(blob) }) as unknown as HTMLCanvasElement;
const device = ({ touch, share }: { touch: boolean; share?: () => Promise<void> }) => {
  vi.stubGlobal('matchMedia', (query: string) => ({ matches: touch && query.includes('coarse') }));
  Object.assign(navigator, { canShare: share ? () => true : undefined, share });
};

afterEach(() => { vi.unstubAllGlobals(); saveBlob.mockClear(); });

describe('poza camerei', () => {
  it('fisierul poarta numele camerei, fara diacritice', () => {
    expect(photoFile('Camera lui Ștefăniță')).toBe('camera-lui-stefanita.jpg');
    expect(photoFile('  Living / nou ')).toBe('living-nou.jpg');
    expect(photoFile('🙂')).toBe('camera.jpg');
  });

  it('are cel putin dubla dimensiunii de pe ecran si nu trece de 3000 px', () => {
    expect(photoFrame(377, 570, 3)).toEqual({ width: 377, height: 377 / 0.8, k: 3 });
    expect(photoFrame(800, 600, 1).k).toBe(2);
    const wide = photoFrame(2500, 1200, 2);
    expect(wide.k * 2500).toBeCloseTo(3000, 6);
    expect(wide.width / wide.height).toBeLessThanOrEqual(1.6 + 1e-9);
  });

  it('fara vederea 3D pornita nu exista poza', () => {
    const words = { name: 'Living', size: '4,2 × 3,8 m' };
    expect(roomPicture(words)).toBeNull();
    const shot = {} as HTMLCanvasElement, stop = lendCamera(() => shot);
    expect(roomPicture(words)).toBe(shot);
    stop();
    expect(roomPicture(words)).toBeNull();
  });

  it('pe calculator se descarca, pe telefon se deschide foaia de trimitere', async () => {
    device({ touch: false, share: vi.fn(async () => undefined) });
    await savePhoto(picture(), 'living.jpg');
    expect(saveBlob).toHaveBeenCalledWith(expect.any(Blob), 'living.jpg');
    saveBlob.mockClear();
    const share = vi.fn(async () => undefined);
    device({ touch: true, share });
    await savePhoto(picture(), 'living.jpg');
    expect(share).toHaveBeenCalledOnce();
    expect(saveBlob).not.toHaveBeenCalled();
  });

  it('foaia inchisa de om nu descarca nimic; o foaie refuzata de telefon, da', async () => {
    device({ touch: true, share: async () => { throw new DOMException('closed', 'AbortError'); } });
    await savePhoto(picture(), 'living.jpg');
    expect(saveBlob).not.toHaveBeenCalled();
    device({ touch: true, share: async () => { throw new DOMException('no', 'NotAllowedError'); } });
    await savePhoto(picture(), 'living.jpg');
    expect(saveBlob).toHaveBeenCalledOnce();
  });

  it('o poza goala e o greseala, nu un fisier gol', async () => {
    await expect(savePhoto(picture(null), 'living.jpg')).rejects.toThrow();
    expect(saveBlob).not.toHaveBeenCalled();
  });
});
