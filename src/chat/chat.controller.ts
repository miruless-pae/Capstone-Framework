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
} from '@nestjs/common';
import { RequireFeature } from '../admin/feature-flags/feature.guard.js';
import type { AuthUser } from '../common/decorators/current-user.decorator.js';
import { CurrentUser } from '../common/decorators/current-user.decorator.js';
import { ChatService } from './chat.service.js';
import { SendChatMessageDto } from './dto/chat.dto.js';

@Controller('chat')
export class ChatController {
  constructor(private readonly chatService: ChatService) {}

  @RequireFeature('ai_chat')
  @Post()
  @HttpCode(HttpStatus.OK)
  send(@CurrentUser() user: AuthUser, @Body() dto: SendChatMessageDto) {
    return this.chatService.send(user.id, dto);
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
