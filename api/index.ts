// Entry point untuk Vercel Serverless Function.
// Vercel otomatis compile file ini + semua import-nya. NestJS app di-init
// sekali per lambda instance, lalu di-cache (serverless warm start).
//
// Semua route Nest tetap pakai prefix `/api`, Vercel routing: GET /api/foo
// → file ini → Nest menerima `/api/foo`.
import { NestFactory } from '@nestjs/core';
import { ExpressAdapter } from '@nestjs/platform-express';
import { ValidationPipe } from '@nestjs/common';
import express, { type Request, type Response } from 'express';
import { AppModule } from '../src/app.module.js';
import { TransformResponseInterceptor } from '../src/interceptors/transform-response/transform-response.interceptor.js';
import { AllExceptionsFilter } from '../src/filters/http-exception.filter.js';

let cachedServer: express.Express | null = null;

async function bootstrap(): Promise<express.Express> {
  if (cachedServer) return cachedServer;
  const server = express();
  const app = await NestFactory.create(AppModule, new ExpressAdapter(server), {
    logger: ['error', 'warn', 'log'],
  });

  app.setGlobalPrefix('api');
  app.enableCors({
    origin: process.env.FRONTEND_URL ?? true,
    credentials: true,
  });
  app.useGlobalPipes(
    new ValidationPipe({
      whitelist: true,
      forbidNonWhitelisted: true,
      transform: true,
      transformOptions: { enableImplicitConversion: true },
    }),
  );
  app.useGlobalInterceptors(new TransformResponseInterceptor());
  app.useGlobalFilters(new AllExceptionsFilter());
  await app.init();

  cachedServer = server;
  return server;
}

export default async function handler(req: Request, res: Response): Promise<void> {
  const server = await bootstrap();
  server(req, res);
}
