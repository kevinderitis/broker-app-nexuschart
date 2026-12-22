import { Injectable, Logger, OnModuleDestroy, OnModuleInit } from '@nestjs/common';
import { InjectConnection, InjectModel } from '@nestjs/mongoose';
import { Connection, Model, Types } from 'mongoose';
import { DemoAccessSession } from './demo-access-session.schema';
import { DemoConfigService } from './demo-config.service';
import { DemoLink } from './demo-link.schema';
import { DemoSession } from './demo-session.schema';

export const DEMO_DATA_COLLECTIONS = [
  'users', 'refresh_sessions', 'impersonation_sessions',
  'accounts', 'account_levels', 'ledger_entries', 'customer_notes', 'teams',
  'positions', 'risk_snapshots', 'risk_alerts', 'audit_events',
  'notifications', 'campaigns', 'conversations', 'messages', 'promo_banners',
  'demo_links', 'demo_access_sessions',
] as const;

const BATCH_SIZE = 500;

@Injectable()
export class DemoCleanupService implements OnModuleInit, OnModuleDestroy {
  private readonly logger = new Logger(DemoCleanupService.name);
  private timer?: ReturnType<typeof setInterval>;
  private periodicRunning = false;
  private readonly staleMs = 10 * 60_000;

  constructor(
    @InjectConnection() private readonly connection: Connection,
    private readonly demoConfig: DemoConfigService,
    @InjectModel(DemoSession.name) private readonly demos: Model<DemoSession>,
    @InjectModel(DemoLink.name) private readonly links: Model<DemoLink>,
    @InjectModel(DemoAccessSession.name) private readonly accessSessions: Model<DemoAccessSession>,
  ) {}

  onModuleInit() {
    let intervalMinutes = 5;
    try { intervalMinutes = this.demoConfig.get().cleanupIntervalMinutes; } catch { /* env validation reports this at bootstrap */ }
    this.timer = setInterval(() => { void this.tick().catch((error) => this.logger.error('Demo cleanup sweep failed', error instanceof Error ? error.stack : undefined)); }, intervalMinutes * 60_000);
    this.timer.unref?.();
  }

  onModuleDestroy() { if (this.timer) clearInterval(this.timer); }

  trigger() { setImmediate(() => { void this.tick().catch((error) => this.logger.error('Demo cleanup trigger failed', error instanceof Error ? error.stack : undefined)); }); }

  // Public for the scheduler and integration tests. Safe to call concurrently.
  async tick(): Promise<void> {
    if (this.periodicRunning) return;
    this.periodicRunning = true;
    try {
      await this.expireDue();
      for (let index = 0; index < 50; index += 1) {
        const demo = await this.claimNext();
        if (!demo) break;
        await this.cleanupClaimed(demo);
      }
    } finally { this.periodicRunning = false; }
  }

  async expireDue(): Promise<number> {
    const now = new Date();
    const due = await this.demos.find({ status: 'ACTIVE', expiresAt: { $lte: now } }).select('_id').lean();
    let count = 0;
    for (const row of due) {
      const updated = await this.demos.updateOne({ _id: row._id, status: 'ACTIVE', expiresAt: { $lte: now } }, { $set: { status: 'EXPIRED', expiredAt: now } });
      if (updated.modifiedCount === 0) continue;
      count += 1;
      await Promise.all([
        this.accessSessions.updateMany({ demoSessionId: row._id, revokedAt: null }, { $set: { revokedAt: now, endedReason: 'EXPIRED' } }),
        this.links.updateMany({ demoSessionId: row._id, revokedAt: null }, { $set: { revokedAt: now, revokedBy: null } }),
      ]);
    }
    return count;
  }

  async cleanupNow(demoId: string | Types.ObjectId): Promise<DemoSession | null> {
    if (!Types.ObjectId.isValid(String(demoId))) return null;
    const id = new Types.ObjectId(String(demoId));
    const demo = await this.claimSpecific(id);
    if (demo) { await this.cleanupClaimed(demo); }
    return this.demos.findById(id).lean();
  }

  private eligibleFilter(extra: Record<string, unknown> = {}) {
    const stale = new Date(Date.now() - this.staleMs);
    return {
      ...extra,
      $or: [
        { status: { $in: ['EXPIRED', 'REVOKED'] }, cleanupStatus: { $in: ['IDLE', 'FAILED'] } },
        { status: { $in: ['EXPIRED', 'REVOKED', 'CLEANING'] }, cleanupStatus: 'RUNNING', cleanupHeartbeatAt: { $lt: stale } },
      ],
    };
  }

  private claimUpdate() {
    const now = new Date();
    return { $set: { status: 'CLEANING' as const, cleanupStatus: 'RUNNING' as const, cleanupStartedAt: now, cleanupHeartbeatAt: now, cleanupError: null }, $inc: { cleanupAttempts: 1 } };
  }

  private async claimNext() {
    return this.demos.findOneAndUpdate(this.eligibleFilter() as never, this.claimUpdate(), { sort: { updatedAt: 1 }, returnDocument: 'after' }).lean();
  }

  private async claimSpecific(id: Types.ObjectId) {
    return this.demos.findOneAndUpdate(this.eligibleFilter({ _id: id }) as never, this.claimUpdate(), { returnDocument: 'after' }).lean();
  }

  private async cleanupClaimed(demo: DemoSession & { _id: Types.ObjectId }) {
    const demoId = demo._id;
    try {
      for (const collectionName of DEMO_DATA_COLLECTIONS) {
        const collection = this.connection.collection(collectionName);
        for (let guard = 0; guard < 100_000; guard += 1) {
          const rows = await collection.find({ demoSessionId: demoId }, { projection: { _id: 1 } }).limit(BATCH_SIZE).toArray();
          if (!rows.length) break;
          const ids = rows.map((row) => row._id);
          await collection.deleteMany({ _id: { $in: ids }, demoSessionId: demoId });
          await this.demos.updateOne({ _id: demoId, status: 'CLEANING' }, { $set: { cleanupHeartbeatAt: new Date() } });
        }
      }
      // Verify nothing remains before marking CLEANED. Cleanup is idempotent/resumable.
      for (const collectionName of DEMO_DATA_COLLECTIONS) {
        const remaining = await this.connection.collection(collectionName).findOne({ demoSessionId: demoId }, { projection: { _id: 1 } });
        if (remaining) throw new Error(`Demo data remains in ${collectionName}`);
      }
      const now = new Date();
      await this.demos.updateOne(
        { _id: demoId, status: 'CLEANING' },
        { $set: { status: 'CLEANED', cleanupStatus: 'COMPLETED', cleanedAt: now, cleanupCompletedAt: now, cleanupHeartbeatAt: now, cleanupError: null } },
      );
    } catch (error) {
      const message = (error instanceof Error ? error.message : 'Cleanup failed').slice(0, 500);
      this.logger.error(`Demo cleanup failed for ${demoId.toHexString()}: ${message}`);
      await this.demos.updateOne(
        { _id: demoId, status: 'CLEANING' },
        { $set: { status: demo.revokedAt ? 'REVOKED' : 'EXPIRED', cleanupStatus: 'FAILED', cleanupError: message } },
      ).catch(() => undefined);
    }
  }
}
