import { Injectable } from '@nestjs/common';
import {
  CreateUploadIntentInput,
  PutObjectInput,
  PutObjectResult,
  StorageProvider,
  UploadIntent,
} from './storage-provider.js';

// Fasad tipis di atas StorageProvider. Kontrolernya inject ini — bukan provider
// langsung — supaya tes lebih mudah dan nanti kalau ada logika tambahan
// (quota, audit) tidak perlu edit kontroler.
@Injectable()
export class StorageService {
  constructor(private readonly provider: StorageProvider) {}

  publicUrl(storageKey: string): string {
    return this.provider.publicUrl(storageKey);
  }

  createUploadIntent(input: CreateUploadIntentInput): Promise<UploadIntent> {
    return this.provider.createUploadIntent(input);
  }

  putObject(input: PutObjectInput): Promise<PutObjectResult> {
    return this.provider.putObject(input);
  }

  delete(storageKey: string): Promise<void> {
    return this.provider.delete(storageKey);
  }
}
