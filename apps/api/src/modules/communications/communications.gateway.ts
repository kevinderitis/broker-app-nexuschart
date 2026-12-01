import { Logger } from '@nestjs/common';
import { JwtService } from '@nestjs/jwt';
import { OnGatewayConnection, OnGatewayDisconnect, WebSocketGateway, WebSocketServer, SubscribeMessage, MessageBody, ConnectedSocket } from '@nestjs/websockets';
import { Server, Socket } from 'socket.io';
import { CommunicationsService } from './communications.service';
import { Role } from '../auth/roles';

@WebSocketGateway({ namespace: '/chat', cors: { origin: '*' } })
export class CommunicationsGateway implements OnGatewayConnection, OnGatewayDisconnect {
  private readonly logger = new Logger(CommunicationsGateway.name);
  @WebSocketServer() server!: Server;

  constructor(private readonly comms: CommunicationsService, private readonly jwt: JwtService) {}

  async handleConnection(client: Socket) {
    const token = (client.handshake.auth as { token?: string })?.token || (client.handshake.query?.token as string);
    if (!token) { client.disconnect(); return; }
    const payload = await this.comms.verifyToken(token);
    if (!payload) { client.disconnect(); return; }
    // En impersonación se permite lo mismo que el cliente; la auditoría sigue atribuyendo al administrador.
    (client.data as { user: { sub: string; role: Role; imp?: unknown } }).user = payload;
    client.join(`user:${payload.sub}`);
  }

  handleDisconnect(client: Socket) {
    this.logger.log(`Client disconnected: ${client.id}`);
  }

  @SubscribeMessage('join')
  async handleJoin(@ConnectedSocket() client: Socket, @MessageBody() data: { conversationId: string }) {
    const user = (client.data as { user?: { sub: string; role: Role } }).user;
    if (!user || !data?.conversationId) return;
    try {
      await this.comms.getConversation(data.conversationId, user);
      client.join(`conv:${data.conversationId}`);
    } catch {
      // ignore
    }
  }

  emitPosition(customerId: string, position: unknown) { if (!this.server) return; this.server.to(`user:${customerId}`).emit('position', position); }

  notifyConversationStatus(conversationId: string, status: string, customerId?: string | null, assignedToId?: string | null) {
    if (!this.server) return;
    const payload = { conversationId, status };
    this.server.to(`conv:${conversationId}`).emit('notification', payload);
    if (customerId) this.server.to(`user:${customerId}`).emit('notification', payload);
    if (assignedToId) this.server.to(`user:${assignedToId}`).emit('notification', payload);
  }

  broadcastMessage(conversationId: string, message: unknown) {
    this.server.to(`conv:${conversationId}`).emit('message', message);
  }

  @SubscribeMessage('message')
  async handleMessage(@ConnectedSocket() client: Socket, @MessageBody() data: { conversationId: string; body: string; internal?: boolean }) {
    const user = (client.data as { user?: { sub: string; role: Role } }).user;
    if (!user || !data?.conversationId || !data?.body) return;
    try {
      const message = await this.comms.sendMessage(data.conversationId, user, data.body, data.internal ?? false);
      this.server.to(`conv:${data.conversationId}`).emit('message', message);
      // notify assigned operator / customer
      const conv = await this.comms.getConversation(data.conversationId, user);
      if (conv.assignedTo?.id) this.server.to(`user:${conv.assignedTo.id}`).emit('notification', { conversationId: data.conversationId, message });
      if (conv.customer?.id) this.server.to(`user:${conv.customer.id}`).emit('notification', { conversationId: data.conversationId, message });
    } catch (error) {
      client.emit('error', { message: (error as Error).message });
    }
  }
}
