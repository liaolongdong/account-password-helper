/**
 * 备份提醒变更判据单元测试（`utils/backup/changeDetection.ts`）
 *
 * 钉住四件事：
 * 1. 密码侧只把「会让既有 `.aph` 备份过期」的差异算作变更，使用痕迹落盘必须判 false——
 *    否则「越常用密码越常被提醒备份」，与用户诉求正好相反；
 * 2. 同一条判据**不能**与 `isMetadataOnlyChange` 合并：两者对同一批字段的答案相反，
 *    这里用同一份输入把两条答案并排断言，防止后人「顺手抽取公共遍历」时把白名单合一；
 * 3. 身份库没有使用痕迹，所以 `updateTime` 在它是可信信号——同一条差异在密码侧判 false、
 *    在身份侧判 true，这条差值同样并排钉住；
 * 4. 提醒判定与「待备份」状态的分支全覆盖，含三条边界：从未备份、变更时刻与备份时刻同拍、
 *    兜底间隔的严格大于。
 */
import { describe, expect, it } from 'vitest';
import {
  decidePasswordBackupReminder,
  hasPendingIdentityBackup,
  isBackupRelevantIdentityChange,
  isBackupRelevantPasswordChange,
  decideBackupNudge,
  bannerSnoozeDisclosure,
  isKeyRotationBatch,
} from '@/utils/backup/changeDetection';
import type { BackupChipState, BackupNudgeGate, BackupNudgePlan } from '@/utils/backup/changeDetection';
import { isMetadataOnlyChange } from '@/utils/storage/passwordCrud';

/** 基准时刻（判据只做差值比较，取一个真实量级的毫秒时间戳即可） */
const T0 = 1_700_000_000_000;

/** 密码条目的存储形状（`order` / 使用痕迹都在其中，与 at-rest 条目一致） */
const pwEntry = (overrides: Record<string, unknown> = {}) => ({
  id: 'a',
  username: 'u',
  password: 'p',
  url: 'https://example.com',
  tag: '工作',
  remark: '',
  totp: '',
  order: 0,
  favorite: false,
  createTime: T0,
  updateTime: T0,
  lastUsedAt: T0,
  favoriteUsedAt: T0,
  ...overrides,
});

/** 身份记录的存储形状（四个明文键 + 密文，与 `identityCrud` 落盘一致） */
const idRecord = (overrides: Record<string, unknown> = {}) => ({
  id: 'a',
  encryptedPayload: 'cipher-a',
  createTime: T0,
  updateTime: T0,
  ...overrides,
});

/** 由两条同形状条目组成新旧数组，只让 `field` 一个键发生变化 */
function differOnlyIn<T extends Record<string, unknown>>(field: keyof T | string, base: T, next: T) {
  const oldRow = { ...base, [field]: base[field] };
  const newRow = { ...base, [field]: next[field] };
  return { oldValue: [oldRow], newValue: [newRow] };
}

describe('isBackupRelevantPasswordChange（密码侧「内容变了没」）', () => {
  it('完全无差异 → 不提醒', () => {
    const rows = [pwEntry(), pwEntry({ id: 'b', order: 1 })];
    expect(isBackupRelevantPasswordChange(rows, [...rows])).toBe(false);
  });

  it('空库对空库 → 不算变更', () => {
    expect(isBackupRelevantPasswordChange([], [])).toBe(false);
  });

  it('仅使用痕迹落盘 → 不算变更（每次自动填充都会 bump 这三个键）', () => {
    for (const field of ['lastUsedAt', 'favoriteUsedAt', 'updateTime']) {
      const { oldValue, newValue } = differOnlyIn(field, pwEntry(), pwEntry({ [field]: T0 + 60_000 }));
      expect(isBackupRelevantPasswordChange(oldValue, newValue), `${field} 落盘被判成变更`).toBe(false);
    }
    // 一次元数据 flush 同时 bump 三个键（flushMetadataUpdates 的行为），同样必须判 false
    const flushed = [pwEntry({ lastUsedAt: T0 + 1, favoriteUsedAt: T0 + 1, updateTime: T0 + 1 })];
    expect(isBackupRelevantPasswordChange([pwEntry()], flushed)).toBe(false);
  });

  it('条数变化（新增 / 删除）→ 算变更', () => {
    expect(isBackupRelevantPasswordChange([pwEntry()], [pwEntry(), pwEntry({ id: 'b', order: 1 })])).toBe(true);
    expect(isBackupRelevantPasswordChange([pwEntry(), pwEntry({ id: 'b' })], [pwEntry()])).toBe(true);
  });

  it('条目重排（id 序列错位，拖拽排序的路径）→ 算变更', () => {
    const a = pwEntry({ id: 'a', order: 0 });
    const b = pwEntry({ id: 'b', order: 1 });
    expect(isBackupRelevantPasswordChange([a, b], [b, a])).toBe(true);
  });

  it('密文变化（编辑条目或换主密码重加密）→ 算变更', () => {
    expect(isBackupRelevantPasswordChange([pwEntry()], [pwEntry({ password: 'p2' })])).toBe(true);
  });

  it('形状不明（首次写入、存储损坏）→ 保守判为变更', () => {
    // 漏报的代价是用户丢数据，误报的代价只是多一条通知
    expect(isBackupRelevantPasswordChange(undefined, [pwEntry()])).toBe(true);
    expect(isBackupRelevantPasswordChange([pwEntry()], undefined)).toBe(true);
    expect(isBackupRelevantPasswordChange('oops', [pwEntry()])).toBe(true);
  });

  it('字段被整体抹掉（旧值有、新值无）→ 算变更', () => {
    const oldRow = { ...pwEntry(), extra: 'x' };
    expect(isBackupRelevantPasswordChange([oldRow], [pwEntry()])).toBe(true);
  });
});

describe('两条密码判据的答案差（禁止合并白名单）', () => {
  /** 会进 `.aph` 的元数据：favorite / tag 逐字段序列化，排序体现为条目序列 */
  const BACKED_UP_META_FIELDS = ['favorite', 'tag', 'order'];
  /** 使用痕迹：既免重新解密，也免提醒 */
  const USAGE_TRACE_FIELDS = ['lastUsedAt', 'favoriteUsedAt', 'updateTime'];

  it('元数据单键变化：两判据都要放行，但对「要不要提醒」答案相反', () => {
    for (const field of [...BACKED_UP_META_FIELDS, ...USAGE_TRACE_FIELDS]) {
      const { oldValue, newValue } = differOnlyIn(field, pwEntry(), pwEntry({ [field]: field === 'tag' ? '生活' : 7 }));
      // 正向对照：这些键确实都在重新解密白名单里（否则下面的对比失去意义）
      expect(isMetadataOnlyChange(oldValue, newValue), `${field} 已不在 METADATA_FIELDS`).toBe(true);
      expect(isBackupRelevantPasswordChange(oldValue, newValue), field).toBe(BACKED_UP_META_FIELDS.includes(field));
    }
  });

  it('敏感字段变化：需要重新解密（false），且必然算备份变更（true）', () => {
    const { oldValue, newValue } = differOnlyIn('username', pwEntry(), pwEntry({ username: 'other' }));
    expect(isMetadataOnlyChange(oldValue, newValue)).toBe(false);
    expect(isBackupRelevantPasswordChange(oldValue, newValue)).toBe(true);
  });
});

describe('isBackupRelevantIdentityChange（身份库无可忽略字段）', () => {
  it('完全无差异 / 空库 → 不算变更', () => {
    const rows = [idRecord(), idRecord({ id: 'b' })];
    expect(isBackupRelevantIdentityChange(rows, [...rows])).toBe(false);
    expect(isBackupRelevantIdentityChange([], [])).toBe(false);
  });

  it('updateTime 单键变化：身份侧算变更，而同一形状喂给密码侧判 false', () => {
    // 身份记录没有使用痕迹，所以 `updateTime` 在库里就是可信的变更信号；
    // 密码侧必须忽略它（每次自动填充都会 bump），两条判据因此不能共用同一份白名单。
    const { oldValue, newValue } = differOnlyIn('updateTime', idRecord(), idRecord({ updateTime: T0 + 1 }));
    expect(isBackupRelevantIdentityChange(oldValue, newValue)).toBe(true);
    expect(isBackupRelevantPasswordChange(oldValue, newValue)).toBe(false);
  });

  it('密文 / 新增 / 删除 / 重排 / 首次写入 → 全部算变更', () => {
    expect(isBackupRelevantIdentityChange([idRecord()], [idRecord({ encryptedPayload: 'cipher-b' })])).toBe(true);
    expect(isBackupRelevantIdentityChange([idRecord()], [idRecord(), idRecord({ id: 'b' })])).toBe(true);
    expect(isBackupRelevantIdentityChange([idRecord(), idRecord({ id: 'b' })], [idRecord()])).toBe(true);
    const a = idRecord({ id: 'a' });
    const b = idRecord({ id: 'b' });
    expect(isBackupRelevantIdentityChange([a, b], [b, a])).toBe(true);
    expect(isBackupRelevantIdentityChange(undefined, [idRecord()])).toBe(true);
  });
});

describe('isKeyRotationBatch（换钥匙批次不算内容变更）', () => {
  it('同批带上新包裹数据密钥 = rekey，判 true（不该刷新待备份时间戳）', () => {
    expect(isKeyRotationBatch({ oldValue: 'old-wrap', newValue: 'new-wrap' })).toBe(true);
  });

  it('该键被移除是锁定语义，判 false（否则上锁会吞掉紧随其后的真实变更）', () => {
    expect(isKeyRotationBatch({ oldValue: 'old-wrap', newValue: undefined })).toBe(false);
  });

  it('该键不在这一批里、校验配置也没换（普通增删改）判 false', () => {
    expect(isKeyRotationBatch(undefined)).toBe(false);
    expect(isKeyRotationBatch(undefined, { oldValue: 'cfg', newValue: undefined })).toBe(false);
  });

  it('只看「有没有被换成新值」，不看新值真假：空串/null 也算换过', () => {
    expect(isKeyRotationBatch({ newValue: '' })).toBe(true);
    expect(isKeyRotationBatch({ newValue: null })).toBe(true);
    expect(isKeyRotationBatch(undefined, { newValue: '' })).toBe(true);
  });

  /**
   * 离线恢复路径的回归（评审报告 P2-1）。
   *
   * 恢复同样把五域整库重加密，但它刻意不建立会话：提交前一步就是 `lockSession()`，
   * 那一批里根本没有 `session_wrapped_data_key` 的新值。只盯包裹密钥的旧判据因此漏掉恢复，
   * 每次成功恢复都让徽标与桌面通知报出一条假的「待备份」——而 `.aph` 内容与主密码无关，
   * 用户并没有真的欠一次备份。校验配置与五域在同一次 `set()` 里落盘，用它补上这一维。
   */
  it('离线恢复：无新包裹密钥、但同批换了校验配置 → 判 true', () => {
    expect(
      isKeyRotationBatch(
        { oldValue: 'old-wrap', newValue: undefined },
        { oldValue: { salt: 's', hashedPassword: 'old' }, newValue: { salt: 's', hashedPassword: 'new' } },
      ),
    ).toBe(true);
    expect(
      isKeyRotationBatch(undefined, { oldValue: { salt: 's' }, newValue: { salt: 's', hashedPassword: 'new' } }),
    ).toBe(true);
  });

  it('单纯上锁（包裹密钥被移除且校验配置未变）仍判 false', () => {
    expect(
      isKeyRotationBatch(
        { oldValue: 'old-wrap', newValue: undefined },
        { oldValue: { salt: 's' }, newValue: undefined },
      ),
    ).toBe(false);
  });
});

describe('decidePasswordBackupReminder（这一拍要不要出声）', () => {
  const FLOOR = 7 * 24 * 60 * 60 * 1000;
  const input = (overrides: Record<string, unknown> = {}) => ({
    lastChangeAt: null as number | null,
    lastVerifiedBackupAt: T0 as number | null,
    floorMs: FLOOR,
    now: T0,
    ...overrides,
  });

  it('从未成功导出过 .aph → stale（无法证明有备份，保持既有行为）', () => {
    expect(decidePasswordBackupReminder(input({ lastVerifiedBackupAt: null }))).toBe('stale');
    expect(decidePasswordBackupReminder(input({ lastVerifiedBackupAt: null, lastChangeAt: T0 + 1 }))).toBe('stale');
  });

  it('备份之后有内容变更 → changed', () => {
    expect(decidePasswordBackupReminder(input({ lastChangeAt: T0 + 1, now: T0 + 1000 }))).toBe('changed');
  });

  it('变更时刻与备份同拍（写入先后竞态）→ 不谎报 changed', () => {
    // 相等不算「之后」：提醒退到兜底下限，宁可少说一次也不虚报内容变了
    expect(decidePasswordBackupReminder(input({ lastChangeAt: T0, now: T0 }))).toBeNull();
  });

  it('无变更且未超兜底下限 → 静默', () => {
    expect(decidePasswordBackupReminder(input({ now: T0 + FLOOR }))).toBeNull();
  });

  it('无变更但距上次成功备份超过兜底下限 → stale（严格大于）', () => {
    expect(decidePasswordBackupReminder(input({ now: T0 + FLOOR + 1 }))).toBe('stale');
  });

  it('存量数据（lastChangeAt 为 null）但已有备份且未超下限 → 静默', () => {
    expect(decidePasswordBackupReminder(input({ lastChangeAt: null, now: T0 + 60_000 }))).toBeNull();
  });

  it('变更早于备份 → 不重复提醒同一次变更', () => {
    expect(decidePasswordBackupReminder(input({ lastChangeAt: T0 - 1000, now: T0 + 60_000 }))).toBeNull();
  });
});

describe('hasPendingIdentityBackup（身份库是否还有未备份的变更）', () => {
  const records = (...ages: number[]) => ages.map(age => ({ createTime: T0 - age, updateTime: T0 - age }));

  it('空库恒不提醒（哪怕从未备份过）', () => {
    expect(hasPendingIdentityBackup({ records: [], lastChangeAt: null, lastBackupAt: null })).toBe(false);
  });

  it('从未完整导出过 + 有条目 → 提醒', () => {
    expect(hasPendingIdentityBackup({ records: records(1000), lastChangeAt: null, lastBackupAt: null })).toBe(true);
  });

  it('存在创建或更新时间晚于上次备份的条目 → 提醒', () => {
    const backupAt = T0;
    expect(
      hasPendingIdentityBackup({
        records: [{ createTime: backupAt + 1, updateTime: backupAt - 9 }],
        lastChangeAt: null,
        lastBackupAt: backupAt,
      }),
    ).toBe(true);
    expect(
      hasPendingIdentityBackup({
        records: [{ createTime: backupAt - 9, updateTime: backupAt + 1 }],
        lastChangeAt: null,
        lastBackupAt: backupAt,
      }),
    ).toBe(true);
  });

  it('删除最新一条：记录看起来都已备份，靠 lastChangeAt 补上', () => {
    // 删除会让记录消失，单看 `records` 反而「全部早于上次备份」，这条判据专用于补该盲区
    const backupAt = T0;
    expect(
      hasPendingIdentityBackup({ records: records(9000, 8000), lastChangeAt: backupAt + 1, lastBackupAt: backupAt }),
    ).toBe(true);
  });

  it('都已备份且无后续变更 → 不提醒', () => {
    const backupAt = T0;
    expect(hasPendingIdentityBackup({ records: records(9000, 8000), lastChangeAt: null, lastBackupAt: backupAt })).toBe(
      false,
    );
    expect(
      hasPendingIdentityBackup({ records: records(9000, 8000), lastChangeAt: backupAt - 1, lastBackupAt: backupAt }),
    ).toBe(false);
  });

  it('相等的时间戳不算晚于（同拍写入不谎报）', () => {
    const backupAt = T0;
    expect(
      hasPendingIdentityBackup({
        records: [{ createTime: backupAt, updateTime: backupAt }],
        lastChangeAt: backupAt,
        lastBackupAt: backupAt,
      }),
    ).toBe(false);
  });
});

/** 徽标状态的测试夹具：只填判据真正读到的字段 */
const chipState = (overrides: Partial<BackupChipState> = {}): BackupChipState =>
  ({
    visible: true,
    level: 'ok',
    worstVault: 'passwords',
    perVault: {
      passwords: { verdict: 'ok', ageDays: 1 },
      identity: { verdict: 'hidden', ageDays: null },
    },
    ageDays: 1,
    ...overrides,
  }) as BackupChipState;

describe('decideBackupNudge（会话内轻提醒的出声判据）', () => {
  /** 默认闸门 = 改造前的行为：不降噪、也没有待生效的延后 */
  const gate = (overrides: Partial<BackupNudgeGate> = {}): BackupNudgeGate => ({
    cadence: 'strict',
    snoozedUntil: null,
    now: T0,
    ...overrides,
  });

  it('critical 档直接喊「从未备份」，天数固定 0', () => {
    const plan = decideBackupNudge({
      chip: chipState({ level: 'critical', worstVault: 'identity' }),
      mutatedThisSession: false,
      reminder: gate(),
    });
    expect(plan).toMatchObject({ state: 'never', days: 0, vault: 'identity' });
  });

  it('critical 不受降噪闸门约束：安静模式与延后都静默不了「零退路」这一档', () => {
    const chip = chipState({ level: 'critical', worstVault: 'passwords' });
    expect(
      decideBackupNudge({ chip, mutatedThisSession: true, reminder: gate({ cadence: 'bannerOff' }) }),
      '从未备份被降噪吃掉，等于替用户承担换机 / 误删时丢数据的风险',
    ).not.toBeNull();
    expect(
      decideBackupNudge({ chip, mutatedThisSession: true, reminder: gate({ snoozedUntil: T0 + 600_000 }) }),
    ).not.toBeNull();
  });

  it('urgent 只在本次会话真的改过数据时出声，并带上真实天数', () => {
    const chip = chipState({ level: 'urgent', ageDays: 9 });
    expect(
      decideBackupNudge({ chip, mutatedThisSession: false, reminder: gate() }),
      '没改过数据就不该在每次打开管理页时推一次',
    ).toBeNull();
    expect(decideBackupNudge({ chip, mutatedThisSession: true, reminder: gate() })).toMatchObject({
      state: 'stale',
      days: 9,
      vault: 'passwords',
    });
  });

  it('urgent 被降噪闸门吃掉的两种情形，以及延后到期后自动恢复', () => {
    const chip = chipState({ level: 'urgent' });
    expect(
      decideBackupNudge({ chip, mutatedThisSession: true, reminder: gate({ cadence: 'bannerOff' }) }),
      '用户选了「不弹横幅」，徽标还在但横幅必须闭嘴',
    ).toBeNull();
    expect(
      decideBackupNudge({ chip, mutatedThisSession: true, reminder: gate({ snoozedUntil: T0 + 1 }) }),
      '延后未到期就出声，等于没听见用户的「稍后提醒」',
    ).toBeNull();
    // 到期即恢复：不需要闹钟或清理任务，下一次打开管理页自然重新评估
    expect(
      decideBackupNudge({ chip, mutatedThisSession: true, reminder: gate({ snoozedUntil: T0 - 1 }) }),
    ).not.toBeNull();
    expect(decideBackupNudge({ chip, mutatedThisSession: true, reminder: gate({ cadence: 'weekly' }) })).not.toBeNull();
  });

  it('另一库只在其档位为 never / pending 时一并点名', () => {
    const owed = decideBackupNudge({
      chip: chipState({
        level: 'critical',
        perVault: {
          passwords: { verdict: 'never', ageDays: null },
          identity: { verdict: 'pending', ageDays: 3 },
        },
        worstVault: 'passwords',
      }),
      mutatedThisSession: false,
      reminder: gate(),
    });
    expect(owed?.otherVault, 'worst 是密码库时，欠着备份的个人信息库也要提').toBe('identity');
    // 副行要说「还欠几天」，天数得跟着点名一起交出去，不能让呈现层去猜
    expect(owed?.otherAgeDays).toBe(3);

    const quiet = decideBackupNudge({
      chip: chipState({
        level: 'critical',
        perVault: {
          passwords: { verdict: 'never', ageDays: null },
          identity: { verdict: 'stale', ageDays: 40 },
        },
      }),
      mutatedThisSession: false,
      reminder: gate(),
    });
    expect(quiet?.otherVault, '另一库只是「备份已久但没改过」，副行是噪音').toBeNull();
    expect(quiet?.otherAgeDays, '没点名的库不得留一个天数让副行误以为有档').toBeNull();
  });

  /** 副行的措辞要在「从未备份 / N 天未备份 / 待备份」之间选，输入只有这一个天数，所以 null 必须诚实 */
  it('另一库是 never 档时 otherAgeDays 为 null，让文案换成「从未备份」', () => {
    const plan = decideBackupNudge({
      chip: chipState({
        level: 'critical',
        perVault: {
          passwords: { verdict: 'never', ageDays: null },
          identity: { verdict: 'never', ageDays: null },
        },
        worstVault: 'passwords',
      }),
      mutatedThisSession: false,
      reminder: gate(),
    });
    expect(plan?.otherVault).toBe('identity');
    expect(plan?.otherAgeDays).toBeNull();
  });

  it('urgent 档同样带出另一库的天数，供副行与标题各说各的库', () => {
    const plan = decideBackupNudge({
      chip: chipState({
        level: 'urgent',
        ageDays: 65,
        worstVault: 'identity',
        perVault: {
          passwords: { verdict: 'pending', ageDays: 40 },
          identity: { verdict: 'pending', ageDays: 65 },
        },
      }),
      mutatedThisSession: true,
      reminder: gate(),
    });
    expect(plan).toMatchObject({
      state: 'stale',
      days: 65,
      vault: 'identity',
      otherVault: 'passwords',
      otherAgeDays: 40,
    });
  });

  it('徽标不可见（两库皆空）时不提', () => {
    expect(
      decideBackupNudge({ chip: chipState({ visible: false }), mutatedThisSession: true, reminder: gate() }),
    ).toBeNull();
  });
});

describe('bannerSnoozeDisclosure（面板那句「安静到哪天」的披露判据）', () => {
  const gate = (overrides: Partial<BackupNudgeGate> = {}): BackupNudgeGate => ({
    cadence: 'strict',
    snoozedUntil: null,
    now: T0,
    ...overrides,
  });
  const plan = (overrides: Partial<BackupNudgePlan> = {}): BackupNudgePlan => ({
    state: 'stale',
    days: 3,
    vault: 'passwords',
    otherVault: null,
    otherAgeDays: null,
    ...overrides,
  });

  it('「每次改动」档 + 未到期的延后 → 交出截止，供面板回显并给一步撤销', () => {
    expect(bannerSnoozeDisclosure(null, gate({ snoozedUntil: T0 + 600_000 }))).toBe(T0 + 600_000);
  });

  it('没有延后、或延后已到期 → 不披露', () => {
    expect(bannerSnoozeDisclosure(null, gate())).toBeNull();
    // 到期即让位：横幅下一拍会自己回来，此时留一行「安静到昨天」是在描述一个已经过去的状态
    expect(bannerSnoozeDisclosure(null, gate({ snoozedUntil: T0 - 1 }))).toBeNull();
    expect(bannerSnoozeDisclosure(null, gate({ snoozedUntil: T0 }))).toBeNull();
  });

  it('另外两档不披露：控件自己解释了为什么不弹，weekly 的延后也非用户所点', () => {
    for (const cadence of ['weekly', 'bannerOff'] as const) {
      expect(
        bannerSnoozeDisclosure(null, gate({ cadence, snoozedUntil: T0 + 600_000 })),
        `${cadence} 档下这行字会和一个当场失效的撤销按钮一起出现`,
      ).toBeNull();
    }
  });

  it('横幅此刻正响 → 绝不披露：`never` 不吃静默，同行那句「安静到 X 日」是假话', () => {
    const live = gate({ snoozedUntil: T0 + 600_000 });
    expect(
      bannerSnoozeDisclosure(plan({ state: 'never', days: 0 }), live),
      '「从未备份」横幅与「安静到 X 日」同屏出现，等于当着用户的面撒谎',
    ).toBeNull();
    expect(bannerSnoozeDisclosure(plan(), live)).toBeNull();
  });

  it('与 decideBackupNudge 口径互斥：披露非空的每一拍横幅必不出声，反之亦然', () => {
    const live = gate({ snoozedUntil: T0 + 600_000 });
    // 改过没备（urgent）被延后吃掉 → 该披露
    const silenced = decideBackupNudge({
      chip: chipState({ level: 'urgent' }),
      mutatedThisSession: true,
      reminder: live,
    });
    expect(silenced).toBeNull();
    expect(bannerSnoozeDisclosure(silenced, live)).not.toBeNull();
    // 从未备份（critical）不吃静默 → 横幅响，披露必须让位
    const sounding = decideBackupNudge({
      chip: chipState({ level: 'critical' }),
      mutatedThisSession: false,
      reminder: live,
    });
    expect(sounding, 'critical 被延后挡掉是另一条既有不变量，此处顺带守住').not.toBeNull();
    expect(bannerSnoozeDisclosure(sounding, live)).toBeNull();
  });
});
