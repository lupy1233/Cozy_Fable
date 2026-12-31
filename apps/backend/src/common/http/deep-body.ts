import { BadRequestException } from '@nestjs/common';
import { ERROR_CODES, jsonTooDeep } from '@marketplace/shared';
import type { NextFunction, Request, Response } from 'express';

// Un corp cu mii de obiecte unul in altul, oricat de mic, umple stiva la prima parcurgere (validarea globala, amprenta
// idempotentei) si ar iesi 500. Se refuza o singura data, imediat dupa ce a fost citit.
export function refuseDeepBody(req: Request, _res: Response, next: NextFunction): void {
  next(jsonTooDeep(req.body) ? new BadRequestException({ code: ERROR_CODES.VALIDATION_ERROR, message: 'The request body is nested too deep' }) : undefined);
}
