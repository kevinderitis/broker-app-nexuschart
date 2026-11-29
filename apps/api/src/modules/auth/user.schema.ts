import { Prop, Schema, SchemaFactory } from '@nestjs/mongoose';
import { HydratedDocument } from 'mongoose';
import { Role } from './roles';

export type UserDocument = HydratedDocument<User>;

@Schema({ timestamps: true, collection: 'users' })
export class User {
  @Prop({ required: true, unique: true, lowercase: true, trim: true, index: true }) email!: string;
  @Prop({ required: true, select: false }) passwordHash!: string;
  @Prop({ required: true, enum: Role }) role!: Role;
  @Prop({ unique: true, sparse: true, select: false }) bootstrapMarker?: string;
  @Prop({ trim: true, maxlength: 80 }) firstName?: string;
  @Prop({ trim: true, maxlength: 80 }) lastName?: string;
  @Prop({ trim: true, maxlength: 40 }) phone?: string;
  @Prop({ required: true, default: 'ACTIVE', enum: ['PROVISIONING', 'ACTIVE', 'SUSPENDED', 'CLOSED'] }) status!: string;
  @Prop({ default: 0 }) tokenVersion!: number;
  @Prop() lastLoginAt?: Date;
}

export const UserSchema = SchemaFactory.createForClass(User);
