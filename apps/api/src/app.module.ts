import { Module } from '@nestjs/common';
import { ConfigModule } from '@nestjs/config';
import { ArbitrationModule } from './modules/arbitration/arbitration.module';
import { DisputesModule } from './modules/disputes/disputes.module';
import { HealthModule } from './modules/health/health.module';
import { RealtimeModule } from './modules/realtime/realtime.module';
import { StellarModule } from './modules/stellar/stellar.module';
import { TransactionsModule } from './modules/transactions/transactions.module';

@Module({
  imports: [
    ConfigModule.forRoot({
      isGlobal: true,
    }),
    HealthModule,
    TransactionsModule,
    DisputesModule,
    ArbitrationModule,
    RealtimeModule,
    StellarModule,
  ],
})
export class AppModule {}
