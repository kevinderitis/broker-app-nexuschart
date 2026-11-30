import { Prop, Schema, SchemaFactory } from '@nestjs/mongoose';
import { HydratedDocument, Types } from 'mongoose';

export type ImpersonationSessionDocument = HydratedDocument<ImpersonationSession>;

export type ImpersonationEndReason = 'MANUAL' | 'REVOKED' | 'EXPIRED' | 'SESSION_INVALID';

@Schema({ timestamps: true, collection: 'impersonation_sessions' })
export class ImpersonationSession {
  @Prop({ type: Types.ObjectId, required: true, ref: 'User', index: true }) adminId!: Types.ObjectId;
  @Prop({ type: Types.ObjectId, required: true, ref: 'User', index: true }) customerId!: Types.ObjectId;

  // Motivo obligatorio y trazable.
  @Prop({ required: true, trim: true, minlength: 3, maxlength: 500 }) reason!: string;

  // No se expone ni reutiliza la contraseña del cliente. La sesión permite todo lo que el cliente puede hacer.
  @Prop({ required: true, default: false, immutable: true }) readOnly!: boolean;

  @Prop({ required: true, index: true }) startedAt!: Date;
  @Prop({ required: true, index: true }) expiresAt!: Date;
  @Prop({ index: true }) endedAt?: Date;
  @Prop({ type: Types.ObjectId, ref: 'User' }) endedBy?: Types.ObjectId;
  @Prop({ enum: ['MANUAL', 'REVOKED', 'EXPIRED', 'SESSION_INVALID'] }) endReason?: ImpersonationEndReason;

  // Código de handoff de un solo uso para pasar la sesión al portal sin exponer el token en la URL.
  @Prop({ select: false }) handoffHash?: string;
  @Prop({ select: false }) handoffExpiresAt?: Date;
  @Prop({ select: false }) handoffUsedAt?: Date;

  // Token version del administrador al iniciar; se revalida en cada request.
  @Prop({ required: true, default: 0 }) adminTokenVersion!: number;
  // Token version del cliente al iniciar; se revalida en cada request.
  @Prop({ required: true, default: 0 }) customerTokenVersion!: number;

  @Prop() lastActionAt?: Date;
  @Prop({ default: 0 }) actionCount!: number;

  @Prop() adminIp?: string;
  @Prop({ maxlength: 500 }) userAgent?: string;
}

export const ImpersonationSessionSchema = SchemaFactory.createForClass(ImpersonationSession);

ImpersonationSessionSchema.index({ adminId: 1, customerId: 1, endedAt: 1 });
ImpersonationSessionSchema.index({ 'handoffHash': 1 });
