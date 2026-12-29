import {
  Body,
  Controller,
  Delete,
  Get,
  HttpCode,
  HttpStatus,
  Param,
  ParseUUIDPipe,
  Post,
  UploadedFile,
  UseInterceptors,
} from '@nestjs/common';
import { FileInterceptor } from '@nestjs/platform-express';
import 'multer';
import { RequireFeature } from '../admin/feature-flags/feature.guard.js';
import type { AuthUser } from '../common/decorators/current-user.decorator.js';
import { CurrentUser } from '../common/decorators/current-user.decorator.js';
import { ChatService } from './chat.service.js';
import { SendChatMessageDto } from './dto/chat.dto.js';

const MAX_CHAT_IMAGE_BYTES = 5 * 1024 * 1024;

@Controller('chat')
export class ChatController {
  constructor(private readonly chatService: ChatService) {}

  @RequireFeature('ai_chat')
  @Post()
  @HttpCode(HttpStatus.OK)
  // JSON biasa, atau multipart/form-data kalau menyertakan gambar
  @UseInterceptors(FileInterceptor('image', { limits: { fileSize: MAX_CHAT_IMAGE_BYTES } }))
  send(
    @CurrentUser() user: AuthUser,
    @Body() dto: SendChatMessageDto,
    @UploadedFile() image?: Express.Multer.File,
  ) {
    return this.chatService.send(user.id, dto, image?.buffer);
  }

  @Get('conversations')
  listConversations(@CurrentUser() user: AuthUser) {
    return this.chatService.listConversations(user.id);
  }

  @Get('conversations/:id/messages')
  getMessages(@CurrentUser() user: AuthUser, @Param('id', ParseUUIDPipe) id: string) {
    return this.chatService.getMessages(user.id, id);
  }

  @Delete('conversations/:id')
  deleteConversation(@CurrentUser() user: AuthUser, @Param('id', ParseUUIDPipe) id: string) {
    return this.chatService.deleteConversation(user.id, id);
  }
}
