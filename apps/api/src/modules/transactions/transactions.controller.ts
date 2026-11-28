import { Controller } from '@nestjs/common';
import { TransactionsService } from './transactions.service';

/**
 * REST endpoints for VPay escrow transactions.
 * TODO: Implement endpoints for listing, creating, funding (VietQR), and confirming delivery.
 */
@Controller('transactions')
export class TransactionsController {
  constructor(private readonly transactionsService: TransactionsService) {}
}
