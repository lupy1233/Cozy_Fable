import { retargetOpenTween, sampleOpenTween, type OpenTween } from '@/components/configurator/piece3d/open-tween';

/* Productie — deschiderea usilor si a sertarelor in timp, fara scena: unde e fiecare acum si daca mai e ceva de desenat. */
export class DoorMotion {
  private tweens: OpenTween[] = [];
  private owner: string | null = null;
  private pending = false;

  /** `open` = deschiderea ceruta a fiecarei miscari. Corp nou sau scena refacuta: usile stau direct cum se cere */
  aim(cabinetId: string, open: readonly number[], now: number, ms: number): void {
    const old = this.owner === cabinetId ? this.tweens : [];
    this.owner = cabinetId;
    this.tweens = open.map((target, i) => {
      const from = old[i];
      if (!from) return { from: target, to: target, startedAt: now, duration: 0 };
      return from.to === target ? from : { ...retargetOpenTween(from, target > 0, now, ms), to: target };
    });
    this.pending = true;
  }

  at(now: number): number[] {
    return this.tweens.map((t) => sampleOpenTween(t, now));
  }

  /** pozitiile de pus in cadrul de acum; null = nu s-a schimbat nimic. Pozitia de la capat se da mereu o data, si cand primul
      cadru vine dupa sfarsitul miscarii (telefon lent) */
  next(now: number): number[] | null {
    if (!this.pending) return null;
    this.pending = this.tweens.some((t) => now < t.startedAt + t.duration);
    return this.at(now);
  }
}
