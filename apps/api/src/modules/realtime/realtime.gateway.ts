import { WebSocketGateway, WebSocketServer } from '@nestjs/websockets';
import { Server } from 'socket.io';

/**
 * WebSocket gateway for real-time escrow status, VietQR payment confirmation,
 * and Stellar/Soroban ledger event notifications.
 * TODO: Add room subscriptions (e.g., `transaction:<id>`) and event emitters.
 */
@WebSocketGateway({
  cors: {
    origin: process.env.CORS_ORIGIN ?? '*',
    credentials: true,
  },
})
export class RealtimeGateway {
  @WebSocketServer()
  server!: Server;
}
