import { Controller } from '@nestjs/common';
import { DisputesService } from './disputes.service';

/**
 * REST endpoints for opening and tracking escrow disputes.
 * TODO: Implement endpoints for dispute creation, evidence uploads, and status queries.
 */
@Controller('disputes')
export class DisputesController {
  constructor(private readonly disputesService: DisputesService) {}
}
