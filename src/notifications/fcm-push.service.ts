import { Injectable, Logger } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { GoogleAuth } from 'google-auth-library';

export interface FcmPushPayload {
  title: string;
  body: string;
  channelId?: string;
  data?: Record<string, string>;
}

export interface FcmSendResult {
  sent: number;
  invalidTokens: string[];
}

const FCM_SCOPE = 'https://www.googleapis.com/auth/firebase.messaging';

@Injectable()
export class FcmPushService {
  private readonly logger = new Logger(FcmPushService.name);
  private readonly projectId: string;
  private readonly auth: GoogleAuth | null;
  private warnedDisabled = false;

  constructor(configService: ConfigService) {
    this.projectId = (configService.get<string>('FIREBASE_PROJECT_ID') ?? '').trim();
    const clientEmail = (configService.get<string>('FIREBASE_CLIENT_EMAIL') ?? '').trim();
    const rawPrivateKey = (configService.get<string>('FIREBASE_PRIVATE_KEY') ?? '').trim();

    if (this.projectId && clientEmail && rawPrivateKey) {
      const privateKey = rawPrivateKey.replace(/\\n/g, '\n');
      this.auth = new GoogleAuth({
        credentials: {
          client_email: clientEmail,
          private_key: privateKey,
        },
        scopes: [FCM_SCOPE],
      });
    } else {
      this.auth = null;
    }
  }

  get isEnabled(): boolean {
    return this.auth !== null && this.projectId.length > 0;
  }

  async sendToTokens(tokens: string[], payload: FcmPushPayload): Promise<FcmSendResult> {
    if (tokens.length === 0) {
      return { sent: 0, invalidTokens: [] };
    }

    if (!this.isEnabled || !this.auth) {
      if (!this.warnedDisabled) {
        this.logger.warn(
          'FCM push nonaktif: set FIREBASE_PROJECT_ID, FIREBASE_CLIENT_EMAIL, dan FIREBASE_PRIVATE_KEY untuk mengaktifkan push saat aplikasi ditutup.',
        );
        this.warnedDisabled = true;
      }
      return { sent: 0, invalidTokens: [] };
    }

    let accessToken: string | null | undefined;
    try {
      const client = await this.auth.getClient();
      const tokenResponse = await client.getAccessToken();
      accessToken = tokenResponse.token;
    } catch (error) {
      this.logger.error('Gagal mendapatkan OAuth2 access token FCM', error as Error);
      return { sent: 0, invalidTokens: [] };
    }

    if (!accessToken) {
      this.logger.error('FCM OAuth2 access token kosong');
      return { sent: 0, invalidTokens: [] };
    }

    const endpoint = `https://fcm.googleapis.com/v1/projects/${encodeURIComponent(this.projectId)}/messages:send`;
    const channelId = payload.channelId ?? 'vibr_publishing_alerts';
    const invalidTokens: string[] = [];
    let sent = 0;

    await Promise.all(
      tokens.map(async (token) => {
        try {
          const response = await fetch(endpoint, {
            method: 'POST',
            headers: {
              Authorization: `Bearer ${accessToken}`,
              'Content-Type': 'application/json',
            },
            body: JSON.stringify({
              message: {
                token,
                notification: {
                  title: payload.title,
                  body: payload.body,
                },
                android: {
                  priority: 'high',
                  notification: {
                    channel_id: channelId,
                    sound: 'default',
                  },
                },
                apns: {
                  payload: {
                    aps: {
                      sound: 'default',
                    },
                  },
                },
                ...(payload.data ? { data: payload.data } : {}),
              },
            }),
            signal: AbortSignal.timeout(10_000),
          });

          if (response.ok) {
            sent++;
            return;
          }

          const responseBody = await response.text();
          const isStaleToken =
            response.status === 404 ||
            responseBody.includes('UNREGISTERED') ||
            responseBody.includes('registration-token-not-registered') ||
            (response.status === 400 &&
              responseBody.includes('not a valid FCM registration token'));

          if (isStaleToken) {
            invalidTokens.push(token);
            return;
          }

          this.logger.warn(
            `FCM send gagal (HTTP ${response.status}): ${responseBody.slice(0, 300)}`,
          );
        } catch (error) {
          this.logger.warn(
            `FCM send gagal: ${error instanceof Error ? error.message : String(error)}`,
          );
        }
      }),
    );

    return { sent, invalidTokens };
  }
}
