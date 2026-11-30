import { Global, Module } from '@nestjs/common';
import { MongooseModule } from '@nestjs/mongoose';
import { ImpersonationSession, ImpersonationSessionSchema } from './impersonation-session.schema';

@Global()
@Module({
  imports: [MongooseModule.forFeature([{ name: ImpersonationSession.name, schema: ImpersonationSessionSchema }])],
  exports: [MongooseModule],
})
export class ImpersonationSessionModule {}
