import { Column, Entity, Index, JoinColumn, ManyToOne } from 'typeorm';
import type { Relation } from 'typeorm';
import { AppBaseEntity } from '../../common/entities/base.entity.js';
import { User } from '../../users/entities/user.entity.js';

@Entity({ name: 'notification_device_tokens' })
@Index(['userId'])
export class NotificationDeviceToken extends AppBaseEntity {
  @Column({ name: 'user_id', type: 'uuid' })
  userId: string;

  @ManyToOne(() => User, { onDelete: 'CASCADE' })
  @JoinColumn({ name: 'user_id' })
  user: Relation<User>;

  @Index({ unique: true })
  @Column({ type: 'text' })
  token: string;

  @Column({ type: 'varchar', length: 20, default: 'android' })
  platform: string;

  @Column({ name: 'publishing_alerts_enabled', type: 'boolean', default: true })
  publishingAlertsEnabled: boolean;

  @Column({ name: 'comment_alerts_enabled', type: 'boolean', default: false })
  commentAlertsEnabled: boolean;
}
