// Entry point untuk Vercel Serverless Function.
// NestJS app di-init sekali per lambda instance, lalu di-cache (warm start).
// Import dari ../dist (hasil `nest build`), BUKAN ../src — biar bundling Vercel
// tidak kena masalah decorator/metadata TypeScript yang esbuild belum support penuh.
//
// Paksa import `pg` + `reflect-metadata` secara statis: TypeORM load pg via
// `require('pg')` dinamis yang di-tree-shake esbuild, dan reflect-metadata
// adalah polyfill global yang harus di-eval sebelum apa pun Nest/TypeORM.
import 'reflect-metadata';
import 'pg';
import { NestFactory } from '@nestjs/core';
import { ExpressAdapter } from '@nestjs/platform-express';
import { ValidationPipe } from '@nestjs/common';
import express, { type Request, type Response } from 'express';
import { AppModule } from '../dist/app.module.js';
import { TransformResponseInterceptor } from '../dist/interceptors/transform-response/transform-response.interceptor.js';
import { AllExceptionsFilter } from '../dist/filters/http-exception.filter.js';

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
