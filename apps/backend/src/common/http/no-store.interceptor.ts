import { Injectable, type CallHandler, type ExecutionContext, type NestInterceptor } from '@nestjs/common';
import type { Response } from 'express';
import type { Observable } from 'rxjs';

// OR-4 (engine-snapshot-http-disk-cache): raspunsurile /quoting poarta costurile firmei (fotografia de pret, regulile,
// liniile extra cu pret, versiunile). Fara antet, browserul le poate tine in cache-ul HTTP de pe disc si le reda dupa
// deconectare (fetch cu cache: 'force-cache' pe un calculator folosit de mai multi oameni, SEC2-12). `no-store` le tine
// in afara oricarui cache. Antetul se pune INAINTE de handler, ca sa ramana si pe erorile aruncate de serviciu (filtrul
// global nu il sterge); refuzurile din garzi (inainte de interceptori) nu poarta date.
export const NO_STORE = 'no-store';

@Injectable()
export class NoStoreInterceptor implements NestInterceptor {
  intercept(context: ExecutionContext, next: CallHandler): Observable<unknown> {
    if (context.getType() === 'http') {
      const res = context.switchToHttp().getResponse<Response>();
      res.setHeader('Cache-Control', NO_STORE);
      // proxy-uri HTTP/1.0
      res.setHeader('Pragma', 'no-cache');
    }
    return next.handle();
  }
}
