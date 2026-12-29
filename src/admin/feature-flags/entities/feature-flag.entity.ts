import { Column, Entity, Index } from 'typeorm';
import { AuditedEntity } from '../../../common/entities/base.entity.js';
import { FeatureFlagState } from '../../../common/enums.js';

// Feature flag untuk rollout bertahap. Hanya key di app-features.ts yang memengaruhi
// aplikasi. Kill switch = set state=OFF.
@Entity({ name: 'feature_flags' })
export class FeatureFlag extends AuditedEntity {
  @Index({ unique: true, where: '"deleted_at" IS NULL' })
  @Column({ type: 'varchar', length: 80 })
  key: string;

  @Column({ type: 'varchar', length: 120 })
  label: string;

  @Column({ type: 'text', nullable: true })
  description: string | null;

  @Column({ type: 'enum', enum: FeatureFlagState, default: FeatureFlagState.OFF })
  state: FeatureFlagState;

  // bucket rollout 0..100. Hanya dipakai saat state = PARTIAL.
  @Column({ name: 'rollout_percent', type: 'int', default: 0 })
  rolloutPercent: number;

  // belum dievaluasi; rencana audience override, mis. { "brands": ["uuid1","uuid2"], "emails": ["x@y"] }
  @Column({ type: 'jsonb', default: () => "'{}'::jsonb" })
  audience: Record<string, unknown>;

  // badge yang ditampilkan di UI: "Beta", "Early access", null
  @Column({ type: 'varchar', length: 20, nullable: true })
  badge: string | null;
}
