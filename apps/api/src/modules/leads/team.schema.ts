import { Prop, Schema, SchemaFactory } from '@nestjs/mongoose';
import { HydratedDocument, Schema as MongooseSchema, Types } from 'mongoose';

export type TeamDocument = HydratedDocument<Team>;

@Schema({ timestamps: true, collection: 'teams' })
export class Team {
  @Prop({ required: true, unique: true, trim: true, maxlength: 80 }) name!: string;
  @Prop({ type: Types.ObjectId, ref: 'DemoSession', default: null, index: true }) demoSessionId?: Types.ObjectId | null;
  @Prop({ trim: true, maxlength: 500 }) description?: string;
  @Prop({ type: MongooseSchema.Types.ObjectId, required: true, ref: 'User', index: true }) leaderId!: Types.ObjectId;
  @Prop({ type: [MongooseSchema.Types.ObjectId], ref: 'User', default: [] }) memberIds!: Types.ObjectId[];
  @Prop({ default: true, index: true }) active!: boolean;
}

export const TeamSchema = SchemaFactory.createForClass(Team);
TeamSchema.index({ leaderId: 1, active: 1 });

