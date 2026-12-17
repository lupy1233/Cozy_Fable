import { Controller, Get } from '@nestjs/common';
import { UserRole } from '@prisma/client';
import { Roles } from '../../auth/decorators/roles.decorator';
import { RequestEstimateService } from './request-estimate.service';

// OR-8a (docs/20 §OR-8, livrabilul 5) — Admin → Marime proiect: volumul si orele de referinta langa scorul de azi, pe
// ultimele 200 de cereri publicate. Doar citire (scrie numai volumele lipsa in request_size_estimates); fara lei.
@Controller('admin/sizing')
@Roles(UserRole.ADMIN)
export class AdminEstimateReportController {
  constructor(private readonly estimates: RequestEstimateService) {}

  @Get('estimate-report')
  report() {
    return this.estimates.report();
  }
}
