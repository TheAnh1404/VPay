import { Controller } from '@nestjs/common';
import { ArbitrationService } from './arbitration.service';

/**
 * REST endpoints for the Arbitrator portal and case resolution.
 * TODO: Implement endpoints for queue inspection, evidence review, and verdicts.
 */
@Controller('arbitration')
export class ArbitrationController {
  constructor(private readonly arbitrationService: ArbitrationService) {}
}
