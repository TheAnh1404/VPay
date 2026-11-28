import { Module } from '@nestjs/common';
import { ArbitrationController } from './arbitration.controller';
import { ArbitrationService } from './arbitration.service';

@Module({
  controllers: [ArbitrationController],
  providers: [ArbitrationService],
  exports: [ArbitrationService],
})
export class ArbitrationModule {}
