import { Global, Module } from '@nestjs/common';
import { MongooseModule } from '@nestjs/mongoose';
import { User, UserSchema } from '../auth/user.schema';
import { DemoAccessSession, DemoAccessSessionSchema } from './demo-access-session.schema';
import { DemoLink, DemoLinkSchema } from './demo-link.schema';
import { DemoSession, DemoSessionSchema } from './demo-session.schema';
import { DemoAuthService } from './demo-auth.service';
import { DemoConfigService } from './demo-config.service';

@Global()
@Module({
  imports: [MongooseModule.forFeature([
    { name: DemoSession.name, schema: DemoSessionSchema },
    { name: DemoLink.name, schema: DemoLinkSchema },
    { name: DemoAccessSession.name, schema: DemoAccessSessionSchema },
    { name: User.name, schema: UserSchema },
  ])],
  providers: [DemoConfigService, DemoAuthService],
  exports: [MongooseModule, DemoConfigService, DemoAuthService],
})
export class DemoCoreModule {}
