import 'reflect-metadata';
import { ValidationPipe } from '@nestjs/common';
import { NestFactory } from '@nestjs/core';
import { ConfigService } from '@nestjs/config';
import cookieParser from 'cookie-parser';
import helmet from 'helmet';
import { AppModule } from './modules/app.module';
import { DemoConfigService } from './modules/demo-environments/demo-config.service';

async function bootstrap() {
  const app = await NestFactory.create(AppModule, { cors: false });
  const config = app.get(ConfigService);
  // Fail fast on invalid demo environment configuration at startup.
  app.get(DemoConfigService).get();
  const origins = config.getOrThrow<string>('WEB_ORIGINS').split(',').map((value) => value.trim()).filter(Boolean);
  if (!origins.length) throw new Error('WEB_ORIGINS must contain at least one allowed origin');
  const jwtSecret = config.getOrThrow<string>('JWT_ACCESS_SECRET');
  if (jwtSecret.length < 32 && config.get<string>('NODE_ENV') !== 'test') throw new Error('JWT_ACCESS_SECRET must be at least 32 characters');
  app.use(helmet());
  app.use(cookieParser());
  app.enableCors({
    origin: origins,
    credentials: true,
    methods: ['GET', 'POST', 'PATCH', 'DELETE', 'OPTIONS'],
  });
  app.setGlobalPrefix('api/v1');
  app.useGlobalPipes(new ValidationPipe({ whitelist: true, forbidNonWhitelisted: true, transform: true }));
  const port = config.get<number>('PORT', 4000);
  await app.listen(port, '0.0.0.0');
}

void bootstrap();
