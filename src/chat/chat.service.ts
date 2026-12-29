import {
  BadGatewayException,
  BadRequestException,
  GatewayTimeoutException,
  Injectable,
  Logger,
  NotFoundException,
  ServiceUnavailableException,
} from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import axios from 'axios';
import type { Method } from 'axios';
import { SendChatMessageDto } from './dto/chat.dto.js';

interface AgentConversation {
  id: string;
  title: string;
  created_at: string;
  updated_at: string;
}

interface AgentMessage {
  id: string;
  role: 'user' | 'assistant';
  content: string;
  image?: string | null;
  created_at: string;
}

// Perantara ke vibr-ai-agent (FastAPI). Agent hanya bisa dicapai dari jaringan
// internal; identitas pengguna selalu dari JWT, tidak pernah dari body request.
@Injectable()
export class ChatService {
  private readonly logger = new Logger(ChatService.name);
  private readonly baseUrl: string;
  private readonly apiKey: string;

  constructor(config: ConfigService) {
    this.baseUrl = (config.get<string>('VIBR_AI_BASE_URL') ?? '').replace(/\/+$/, '');
    this.apiKey = config.get<string>('VIBR_AI_INTERNAL_API_KEY') ?? '';
  }

  async send(userId: string, dto: SendChatMessageDto, image?: Buffer) {
    const data = await this.call<{ conversation_id: string; reply: string }>(
      userId,
      'POST',
      '/chat/',
      {
        message: dto.message,
        conversation_id: dto.conversationId ?? null,
        ...(image ? { image: this.toDataUrl(image) } : {}),
      },
    );
    return { conversationId: data.conversation_id, reply: data.reply };
  }

  async listConversations(userId: string) {
    const data = await this.call<{ conversations: AgentConversation[] }>(
      userId,
      'GET',
      '/chat/conversations',
    );
    return data.conversations.map((item) => ({
      id: item.id,
      title: item.title,
      createdAt: item.created_at,
      updatedAt: item.updated_at,
    }));
  }

  async getMessages(userId: string, conversationId: string) {
    const data = await this.call<{ messages: AgentMessage[] }>(
      userId,
      'GET',
      `/chat/conversations/${conversationId}/messages?limit=200`,
    );
    return data.messages.map((item) => ({
      id: item.id,
      role: item.role,
      content: item.content,
      image: item.image ?? null, // data URL
      createdAt: item.created_at,
    }));
  }

  async deleteConversation(userId: string, conversationId: string) {
    await this.call(userId, 'DELETE', `/chat/conversations/${conversationId}`);
    return { message: 'Percakapan dihapus' };
  }

  // Dipakai saat akun dihapus.
  async deleteAllConversations(userId: string): Promise<void> {
    if (!this.baseUrl || !this.apiKey) return; // asisten tidak dipasang, tidak ada riwayat
    for (const { id } of await this.listConversations(userId)) {
      try {
        await this.deleteConversation(userId, id);
      } catch (error) {
        if (!(error instanceof NotFoundException)) throw error;
      }
    }
  }

  // Jenis gambar dibaca dari isi file, bukan dari Content-Type kiriman klien.
  private toDataUrl(image: Buffer): string {
    const isPng = image.subarray(0, 8).toString('hex') === '89504e470d0a1a0a';
    const isJpeg = image.subarray(0, 3).toString('hex') === 'ffd8ff';
    const isWebp =
      image.toString('latin1', 0, 4) === 'RIFF' && image.toString('latin1', 8, 12) === 'WEBP';
    const type = isPng ? 'png' : isJpeg ? 'jpeg' : isWebp ? 'webp' : null;
    if (!type) {
      throw new BadRequestException('Format gambar harus JPG, PNG, atau WebP.');
    }
    return `data:image/${type};base64,${image.toString('base64')}`;
  }

  private async call<T>(userId: string, method: Method, path: string, body?: unknown): Promise<T> {
    if (!this.baseUrl || !this.apiKey) {
      throw new ServiceUnavailableException('Asisten AI belum dikonfigurasi.');
    }
    try {
      const response = await axios.request<T>({
        method,
        url: `${this.baseUrl}/api/v1${path}`,
        data: body,
        headers: { 'X-Internal-API-Key': this.apiKey, 'X-User-ID': userId },
        timeout: 85_000,
      });
      return response.data;
    } catch (error) {
      // Jangan log objek error utuh: config axios memuat API key.
      const err = error as { message?: string; code?: string; response?: { status?: number } };
      const status = err.response?.status;
      if (status === 404) {
        throw new NotFoundException('Percakapan tidak ditemukan');
      }
      this.logger.error(
        `vibr-ai-agent gagal. ${method} status=${status} code=${err.code} message=${err.message}`,
      );
      if (err.code === 'ECONNABORTED' || err.code === 'ETIMEDOUT') {
        throw new GatewayTimeoutException('Asisten AI tidak merespons tepat waktu.');
      }
      if (status === undefined) {
        throw new ServiceUnavailableException('Asisten AI sedang tidak tersedia.');
      }
      throw new BadGatewayException('Asisten AI gagal memproses permintaan.');
    }
  }
}
