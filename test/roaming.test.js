// test/roaming.test.js —— 笔记漫游会话（createRoamingService；内存假 index/store，不触盘、不触网、不触钥匙串）
// v1.9.25 复习服务两处缺陷的回归线：
//   ① 评分后的自动翻页不再记成「跳过」；
//   ② 评分带卡片标识（noteKey）后同一卡在同一自然日只应用一次，迟到的评分不会写到下一张头上。
import { test, describe } from 'node:test';
import assert from 'node:assert/strict';
import { createRoamingService } from '../lib/roaming.js';

const ACCOUNT = 'acc1';
const DAY = 86_400_000;
const META_FILE = `roaming.${ACCOUNT}.meta.json`;
const SESSION_FILE = `roaming.${ACCOUNT}.session.json`;

/** 一张「上次忘记、早已过期」的到期卡：再评「记得」→ SM-2 首次 reps=1、间隔 1 天；若被重复应用会变成 6 天 */
function overdueCard(daysAgo, extra = {}) {
  const reviewedAt = Date.now() - daysAgo * DAY;
  return {
    reviewCount: 1, skipCount: 0, seenCount: 0,
    sm2EF: 2.3, sm2Reps: 0, sm2Lapses: 1, sm2Interval: 1,
    lastReviewedAt: reviewedAt, sm2Due: reviewedAt + DAY, updatedAt: 1, ...extra,
  };
}

/** 默认索引：三本书各一条划线（A / B / C，noteKey 即 noteId） */
const DEFAULT_NOTES = [
  { bookId: 'bookA', title: '书甲', author: '作者A', category: '科技', noteId: 'A', text: '甲书划线' },
  { bookId: 'bookB', title: '书乙', author: '作者B', category: '文学', noteId: 'B', text: '乙书划线' },
  { bookId: 'bookC', title: '书丙', author: '作者C', category: '科技', noteId: 'C', text: '丙书划线' },
];

/** 内存索引 + store：aux 文件表（writeAux / readAux），接口形状与漫游服务用到的一致 */
function makeDeps(aux, notes) {
  const books = [];
  const noteMap = {};
  for (const n of notes) {
    if (!noteMap[n.bookId]) {
      noteMap[n.bookId] = [];
      books.push({ bookId: n.bookId, title: n.title, author: n.author, category: n.category });
    }
    noteMap[n.bookId].push({ bookId: n.bookId, noteId: n.noteId, type: 1, highlightText: n.text, chapterUid: 1, chapterTitle: '章', createTime: 3000 });
  }
  const index = {
    queryBooks: async () => books,
    getNotesByBookId: async (bookId) => noteMap[bookId] || [],
    getIndexGeneration: () => 1,
  };
  const store = {
    getActiveAccountId: () => ACCOUNT,
    readAux: (fileName, fallback) => (aux.has(fileName) ? aux.get(fileName) : fallback),
    writeAux: (fileName, data) => { aux.set(fileName, data); },
    getState: () => undefined,
  };
  return { index, store };
}

/**
 * 建服务。due 里登记的卡手写成到期状态，排在前面的更早到期
 * （复习模式按到期先后出卡：默认 A 先于 B；B 又早于 C——C 从未复习，不在到期队列里）。
 */
function makeService({ due = ['A', 'B'], session, notes = DEFAULT_NOTES } = {}) {
  const aux = new Map();
  // 到期时间都落在过去，按下标依次晚 100ms：201 张也在一分钟内，全部处于到期状态。
  // 用 Object.fromEntries 建 records：`__proto__` 这类键要能成为自有属性（给普通对象赋值只会改原型）
  const records = Object.fromEntries(due.map((noteKey, i) => [noteKey, overdueCard(9, { noteId: noteKey, sm2Due: Date.now() - 60_000 + i * 100 })]));
  aux.set(META_FILE, { version: 1, updatedAt: 1, records });
  if (session) aux.set(SESSION_FILE, session);
  const deps = makeDeps(aux, notes);
  const svc = createRoamingService({ ...deps, log: () => {} });
  return {
    svc, aux, deps,
    meta: () => aux.get(META_FILE).records,
    sessionFile: () => aux.get(SESSION_FILE),
    // 同一个 store 另起一个服务实例＝插件重启后的新进程（内存会话清空，只剩盘上文件）
    revive: () => createRoamingService({ ...deps, log: () => {} }),
  };
}

const reviewedToday = (ts) => !!ts && new Date(ts).toDateString() === new Date().toDateString();
const reviewFields = (rec) => ({
  reviewCount: rec.reviewCount, lastReviewedAt: rec.lastReviewedAt,
  sm2EF: rec.sm2EF, sm2Reps: rec.sm2Reps, sm2Interval: rec.sm2Interval, sm2Lapses: rec.sm2Lapses, sm2Due: rec.sm2Due,
});

describe('复习模式：评分后的翻页不算跳过', () => {
  test('reviewStart → 评 → next → 评 → next：reviewed 2 / skipped 0，A、B 的 skipCount 都是 0', async () => {
    const { svc, meta } = makeService();
    let r = await svc.startReviewSession(ACCOUNT);
    assert.equal(r.reviewMode, true);
    assert.equal(r.card.noteKey, 'A');

    r = await svc.sessionReview(ACCOUNT, 'good', { noteKey: 'A' });
    assert.equal(r.stale, undefined);
    assert.match(r.tip, /1 天后再见/);
    const seenAfterRating = meta().A.seenCount;
    const lastSeenAfterRating = meta().A.lastSeenAt;
    r = await svc.sessionNext(ACCOUNT, { expectNoteKey: 'A' });
    assert.equal(r.card.noteKey, 'B', '评分后翻到下一张到期卡');
    assert.equal(meta().A.seenCount, seenAfterRating + 1, '离开已评分的卡记一次 view（看过），不是 skip');
    assert.ok(meta().A.lastSeenAt >= lastSeenAfterRating);

    r = await svc.sessionReview(ACCOUNT, 'forgot', { noteKey: 'B' });
    assert.match(r.tip, /忘记/);
    r = await svc.sessionNext(ACCOUNT, { expectNoteKey: 'B' });
    assert.equal(r.empty, true);
    assert.equal(r.reason, 'review_done');

    assert.deepEqual(r.metrics, { reviewed: 2, openedSource: 0, skipped: 0 });
    assert.equal(meta().A.skipCount, 0);
    assert.equal(meta().B.skipCount, 0);
    // 「记得」→ 1 天，「忘记」→ 明天：各只应用一次
    assert.equal(meta().A.sm2Interval, 1);
    assert.equal(meta().B.sm2Interval, 1);
    assert.equal(meta().A.reviewCount, 2);
    assert.equal(meta().B.reviewCount, 2);
    assert.ok(reviewedToday(meta().A.lastReviewedAt) && reviewedToday(meta().B.lastReviewedAt));
  });

  test('未评分直接 next：照旧记跳过（skipCount +1、metrics.skipped +1）', async () => {
    const { svc, meta } = makeService();
    await svc.startReviewSession(ACCOUNT);
    const r = await svc.sessionNext(ACCOUNT);
    assert.equal(r.card.noteKey, 'B');
    assert.equal(r.metrics.skipped, 1);
    assert.equal(r.metrics.reviewed, 0);
    assert.equal(meta().A.skipCount, 1);
    assert.equal(meta().A.reviewCount, 1, '未评分不动复习计数');
  });

  test('落盘核对：meta 文件的 skipCount 与 session 文件的 metrics / rated', async () => {
    const { svc, meta, sessionFile } = makeService();
    await svc.startReviewSession(ACCOUNT);
    await svc.sessionReview(ACCOUNT, 'good', { noteKey: 'A' });
    await svc.sessionNext(ACCOUNT, { expectNoteKey: 'A' });
    const file = sessionFile();
    assert.equal(file.metrics.skipped, 0);
    assert.equal(file.metrics.reviewed, 1);
    assert.deepEqual(Object.keys(file.rated), ['A'], '已评记录随会话文件持久化：noteKey → 评分时间戳');
    assert.ok(Math.abs(file.rated.A - Date.now()) < 60_000);
    assert.equal(file.reviewMode, true);
    assert.equal(meta().A.skipCount, 0);
  });
});

describe('普通模式：评分后的翻页不算跳过', () => {
  test('评分后 next：不记 skip，记一次 view', async () => {
    const { svc, meta } = makeService();
    let r = await svc.reloadSession(ACCOUNT);
    assert.equal(r.card.noteKey, 'A', '到期卡优先出卡');
    assert.equal(r.reviewMode, false);

    r = await svc.sessionReview(ACCOUNT, 'good', { noteKey: 'A' });
    assert.match(r.tip, /1 天后再见/);
    const seenBefore = meta().A.seenCount;
    const lastSeenBefore = meta().A.lastSeenAt;
    r = await svc.sessionNext(ACCOUNT, { expectNoteKey: 'A' });

    assert.equal(r.metrics.skipped, 0);
    assert.equal(r.metrics.reviewed, 1);
    assert.equal(meta().A.skipCount, 0);
    assert.equal(meta().A.seenCount, seenBefore + 1, '离开已评分的卡记一次 view');
    assert.ok(meta().A.lastSeenAt >= lastSeenBefore);
    assert.equal(r.card.noteKey, 'B');
  });

  test('未评分 next：照旧记跳过', async () => {
    const { svc, meta } = makeService();
    let r = await svc.reloadSession(ACCOUNT);
    assert.equal(r.card.noteKey, 'A');
    r = await svc.sessionNext(ACCOUNT);
    assert.equal(r.metrics.skipped, 1);
    assert.equal(meta().A.skipCount, 1);
    assert.equal(meta().A.reviewCount, 1);
    assert.equal(r.card.noteKey, 'B');
  });

  test('原有「今日已复习」幂等保持：同日再评不重复应用', async () => {
    const { svc, meta } = makeService();
    await svc.reloadSession(ACCOUNT);
    await svc.sessionReview(ACCOUNT, 'good', { noteKey: 'A' });
    const r = await svc.sessionReview(ACCOUNT, 'good', { noteKey: 'A' });
    assert.equal(r.tip, '今日已复习');
    assert.equal(r.stale, undefined);
    assert.equal(r.alreadyRated, true, '这张卡也在本会话的今日已评记录里');
    assert.equal(meta().A.sm2Interval, 1, '间隔仍是首复的 1 天');
    assert.equal(meta().A.reviewCount, 2);
    assert.equal(r.metrics.reviewed, 1);
  });
});

describe('同一自然日内同一卡只应用一次', () => {
  for (const withKey of [true, false]) {
    const label = withKey ? '带 noteKey' : '不带 noteKey';

    test(`顺序两次「记得」（${label}）：间隔 1 天、reviewCount 只 +1`, async () => {
      const { svc, meta } = makeService();
      await svc.startReviewSession(ACCOUNT);
      const first = await svc.sessionReview(ACCOUNT, 'good', withKey ? { noteKey: 'A' } : undefined);
      assert.equal(first.alreadyRated, undefined);
      const second = await svc.sessionReview(ACCOUNT, 'good', withKey ? { noteKey: 'A' } : undefined);
      assert.equal(second.alreadyRated, true);
      assert.equal(typeof second.tip, 'string');
      assert.ok(second.tip.length > 0);
      assert.equal(meta().A.sm2Interval, 1, '只跑一次 SM-2（跑两次会变 6 天）');
      assert.equal(meta().A.sm2Reps, 1);
      assert.equal(meta().A.reviewCount, 2);
      assert.equal(second.metrics.reviewed, 1);
    });

    test(`并发两次「记得」（${label}）：同上`, async () => {
      const { svc, meta } = makeService();
      await svc.startReviewSession(ACCOUNT);
      const opts = withKey ? { noteKey: 'A' } : undefined;
      const results = await Promise.all([
        svc.sessionReview(ACCOUNT, 'good', opts),
        svc.sessionReview(ACCOUNT, 'good', opts),
      ]);
      assert.equal(results.filter((r) => r.alreadyRated === true).length, 1);
      assert.equal(results.filter((r) => r.alreadyRated === undefined).length, 1);
      assert.equal(meta().A.sm2Interval, 1);
      assert.equal(meta().A.reviewCount, 2);
      assert.equal(results[1].metrics.reviewed, 1);
    });
  }

  test('翻回已评过的卡（prev）再评：同样不重复应用', async () => {
    const { svc, meta } = makeService();
    await svc.startReviewSession(ACCOUNT);
    await svc.sessionReview(ACCOUNT, 'good', { noteKey: 'A' });
    await svc.sessionNext(ACCOUNT, { expectNoteKey: 'A' });
    const back = await svc.sessionPrev(ACCOUNT);
    assert.equal(back.card.noteKey, 'A');
    const r = await svc.sessionReview(ACCOUNT, 'forgot', { noteKey: 'A' });
    assert.equal(r.alreadyRated, true);
    assert.equal(meta().A.sm2Interval, 1);
    assert.equal(meta().A.sm2Lapses, 1, '「忘记」没有被应用');
    assert.equal(r.metrics.reviewed, 1);
  });

  test('同日重载（新服务实例读同一个 store）仍然幂等，且离开已评分的卡不记跳过', async () => {
    const { svc, meta, revive } = makeService();
    await svc.startReviewSession(ACCOUNT);
    await svc.sessionReview(ACCOUNT, 'good', { noteKey: 'A' }); // 评完停在 A（不翻页）

    const revived = revive(); // 内存会话清空，只剩盘上的 session / meta 文件
    const again = await revived.sessionReview(ACCOUNT, 'good', { noteKey: 'A' });
    assert.equal(again.alreadyRated, true);
    assert.equal(meta().A.sm2Interval, 1);
    assert.equal(meta().A.reviewCount, 2);
    assert.equal(again.metrics.reviewed, 1);

    const away = await revived.sessionNext(ACCOUNT, { expectNoteKey: 'A' }); // 历史尾部：离开今天评过分的 A
    assert.equal(away.card.noteKey, 'B');
    assert.equal(meta().A.skipCount, 0, '重载后：离开今天评过分的卡仍不记跳过');
    assert.equal(away.metrics.skipped, 0);
  });

  test('旧格式会话文件（无 rated 字段）可读：已评记录为空，照常评分', async () => {
    const session = {
      version: 1, savedAt: 1, currentIndex: 0, reviewMode: true,
      metrics: { reviewed: 1, openedSource: 0, skipped: 0 },
      filter: { noteTypes: undefined, favoriteOnly: false, minDaysUnreviewed: 7 },
      history: [{ noteKey: 'A', bookId: 'bookA', chapterUid: 1, meta: { ...overdueCard(9) } }],
    };
    const { svc, meta } = makeService({ session });
    const r = await svc.sessionReview(ACCOUNT, 'good', { noteKey: 'A' });
    assert.equal(r.alreadyRated, undefined);
    assert.equal(meta().A.sm2Interval, 1);
  });

  test('会话文件里的 rated：只认「非空字符串键 + 有限数值时间戳」；旧形状（数组）当空', async () => {
    const base = {
      version: 1, savedAt: 1, currentIndex: 0, reviewMode: true,
      metrics: { reviewed: 1, openedSource: 0, skipped: 0 },
      history: [{ noteKey: 'A', bookId: 'bookA', chapterUid: 1, meta: { ...overdueCard(9) } }],
    };
    const junk = makeService({ session: { ...base, rated: { A: Date.now(), '': 5, B: 'junk', C: null } } });
    const r = await junk.svc.sessionReview(ACCOUNT, 'good', { noteKey: 'A' });
    assert.equal(r.alreadyRated, true, "'A' 是合法的当天记录，仍然生效");
    const legacy = makeService({ session: { ...base, rated: ['A'] } });
    const r2 = await legacy.svc.sessionReview(ACCOUNT, 'good', { noteKey: 'A' });
    assert.equal(r2.alreadyRated, undefined, '旧形状（数组）当空：照常评分');
  });

  test('history 裁剪后（超过 200 张）同一卡再次出卡：同日再评仍是 alreadyRated、不重复应用', async () => {
    const N = 201;
    const notes = Array.from({ length: N }, (_, i) => (
      { bookId: 'bookBig', title: '大部头', author: '作者', category: '科技', noteId: `c${String(i + 1).padStart(3, '0')}`, text: `第 ${i + 1} 条划线` }
    ));
    const { svc, meta, sessionFile } = makeService({ notes, due: notes.map((n) => n.noteId) });
    await svc.startReviewSession(ACCOUNT);
    for (let i = 0; i < N; i++) { // 每评一张翻一页，共评 201 张
      const current = svc.getSession(ACCOUNT).history.at(-1).noteKey;
      const graded = await svc.sessionReview(ACCOUNT, 'good', { noteKey: current });
      assert.equal(graded.alreadyRated, undefined, `${current} 是首次评分，应落库`);
      await svc.sessionNext(ACCOUNT, { expectNoteKey: current });
    }
    const s = svc.getSession(ACCOUNT);
    assert.equal(s.history.length, 200, 'history 裁到上限');
    assert.equal(s.history[0].noteKey, 'c003');
    assert.equal(s.history.at(-1).noteKey, 'c001', '最早评过的那张被裁出 history 后再次出卡');
    assert.equal(meta().c001.reviewCount, 2);

    const again = await svc.sessionReview(ACCOUNT, 'good', { noteKey: 'c001' });
    assert.equal(again.alreadyRated, true, '已评记录不随 history 裁剪：同日再评被拦下');
    assert.equal(meta().c001.reviewCount, 2, 'reviewCount 没有再 +1');
    assert.equal(meta().c001.sm2Interval, 1, '没有再跑一遍 SM-2（否则 1 天 → 6 天）');
    assert.equal(again.metrics.reviewed, N);
    assert.equal(Object.keys(sessionFile().rated).length, N, '已评表含今天评过的全部 201 张');
  });

  test('普通模式跨天（时钟 +2 天、重建服务实例）再评：正常应用，间隔按 SM-2 推进', async (t) => {
    const { svc, meta, revive, sessionFile } = makeService();
    await svc.reloadSession(ACCOUNT);
    await svc.sessionReview(ACCOUNT, 'good', { noteKey: 'A' }); // 第 1 天：首复，间隔 1 天
    assert.equal(meta().A.sm2Interval, 1);

    t.mock.timers.enable({ apis: ['Date'], now: Date.now() });
    t.mock.timers.tick(2 * DAY); // 时钟 +2 天：这张卡早已过期，该复习了

    const revived = revive(); // 插件重启：从持久化状态重建会话
    const r = await revived.sessionReview(ACCOUNT, 'good', { noteKey: 'A' });
    assert.equal(r.alreadyRated, undefined, '昨天的评分记录不再拦今天的评分');
    assert.match(r.tip, /6 天后再见/, '第二次「记得」按记忆曲线推进到 6 天');
    assert.equal(meta().A.sm2Interval, 6);
    assert.equal(meta().A.sm2Reps, 2);
    assert.equal(meta().A.reviewCount, 3);
    assert.equal(r.metrics.reviewed, 2);
    assert.deepEqual(Object.keys(sessionFile().rated), ['A'], '已评表只留今天的记录');
  });

  test('复习模式跨天同样可再评', async (t) => {
    const { svc, meta, revive } = makeService();
    await svc.startReviewSession(ACCOUNT);
    await svc.sessionReview(ACCOUNT, 'forgot', { noteKey: 'A' }); // 第 1 天：忘记 → 明天再来
    assert.equal(meta().A.sm2Reps, 0);

    t.mock.timers.enable({ apis: ['Date'], now: Date.now() });
    t.mock.timers.tick(2 * DAY);

    const revived = revive();
    const r = await revived.sessionReview(ACCOUNT, 'good', { noteKey: 'A' });
    assert.equal(r.alreadyRated, undefined);
    assert.equal(meta().A.sm2Reps, 1, '隔天再评照常跑 SM-2');
    assert.equal(meta().A.sm2Interval, 1);
    assert.equal(meta().A.reviewCount, 3);
  });

  test('评分跨过午夜：一次评分只用一个时间戳，第二天的评分不会被自己的已评记录挡掉', async (t) => {
    const { svc, aux, deps, revive, meta, sessionFile } = makeService();
    await svc.startReviewSession(ACCOUNT); // 出卡在真实时间里完成，下面只盯「评分」这一步
    const edge = new Date();
    edge.setHours(23, 59, 59, 995); // 今天 23:59:59.995
    t.mock.timers.enable({ apis: ['Date'], now: edge.getTime() });
    // 元数据落盘的一瞬间过了午夜（真实 store 写盘要几毫秒）：meta 文件第一次被写时把时钟拨快 20ms
    let crossed = false;
    const origWrite = deps.store.writeAux;
    deps.store.writeAux = (fileName, data) => {
      if (fileName === META_FILE && !crossed) { crossed = true; t.mock.timers.tick(20); }
      origWrite(fileName, data);
    };

    const r = await svc.sessionReview(ACCOUNT, 'good', { noteKey: 'A' });
    assert.equal(r.alreadyRated, undefined);
    assert.ok(crossed, '时钟确实在评分途中跨过了午夜');
    // 这次评分算昨天的：复习时间与已评记录是同一个时间戳（昨天 23:59:59.995），
    // 已评记录落盘时按「只留当天」清掉，不会留到明天去拦第二天的评分
    assert.equal(meta().A.lastReviewedAt, edge.getTime(), '元数据记录的 lastReviewedAt');
    assert.equal(svc.getSession(ACCOUNT).history.at(-1).meta.lastReviewedAt, edge.getTime(), '卡片 meta');
    assert.deepEqual(sessionFile().rated, {}, '已评记录没有以「今天」的身份落盘');

    t.mock.timers.tick(DAY); // 第二天：这张卡早已过期，该复习了
    const revived = revive();
    const again = await revived.sessionReview(ACCOUNT, 'good', { noteKey: 'A' });
    assert.equal(again.alreadyRated, undefined, '评分发生在昨天，不算今天评过');
    assert.match(again.tip, /6 天后再见/, '照常推进 SM-2');
    assert.equal(meta().A.sm2Interval, 6);
    assert.equal(again.metrics.reviewed, 2);
  });

  test('已评记录的键是 __proto__ / constructor / toString 这类特殊字符串时也写得进、存得下', async () => {
    const keys = ['__proto__', 'constructor', 'toString'];
    const notes = keys.map((noteId, i) => ({ bookId: `bookS${i}`, title: `书${i}`, author: '作者', category: '科技', noteId, text: `划线 ${i}` }));
    const { svc, revive, sessionFile } = makeService({ notes, due: keys });
    let r = await svc.startReviewSession(ACCOUNT);
    for (const key of keys) { // 出卡顺序＝到期先后＝keys 的顺序
      assert.equal(r.card.noteKey, key);
      const first = await svc.sessionReview(ACCOUNT, 'good', { noteKey: key });
      assert.equal(first.alreadyRated, undefined, `${key} 首次评分落库`);
      const second = await svc.sessionReview(ACCOUNT, 'good', { noteKey: key });
      assert.equal(second.alreadyRated, true, `${key} 同日再评被拦下`);
      assert.equal(second.card.meta.sm2Interval, 1, `${key} 没有再跑一遍 SM-2`);
      r = await svc.sessionNext(ACCOUNT, { expectNoteKey: key });
    }
    assert.equal(r.metrics.reviewed, keys.length);
    // 落盘形状 { noteKey: 时间戳 }，经 JSON 往返（真实 store 写的是 JSON 文件）键不丢
    const persisted = JSON.parse(JSON.stringify(sessionFile().rated));
    assert.deepEqual(Object.keys(persisted).sort(), [...keys].sort());
    for (const key of keys) assert.ok(Number.isFinite(persisted[key]), `${key} 的时间戳落盘`);
    // 重载后仍然生效
    const again = await revive().sessionReview(ACCOUNT, 'good', { noteKey: keys.at(-1) });
    assert.equal(again.alreadyRated, true);
  });
});

describe('复习模式对「同日幂等」的豁免保持原意', () => {
  test('今天已在普通模式评过的卡进了复习队列，仍可评分（不在本会话今日已评记录里）', async () => {
    const { svc, aux, meta } = makeService();
    await svc.reloadSession(ACCOUNT);
    await svc.sessionReview(ACCOUNT, 'good', { noteKey: 'A' }); // 普通模式：今天评过
    assert.ok(reviewedToday(meta().A.lastReviewedAt));
    // 把到期时间拨到过去（比 B 更早到期）＝这张卡今天又到期，否则复习队列里不会有它
    const raw = aux.get(META_FILE);
    raw.records.A.sm2Due = Date.now() - 30 * DAY;

    let r = await svc.startReviewSession(ACCOUNT); // 新会话：已评记录清空
    assert.equal(r.card.noteKey, 'A');
    r = await svc.sessionReview(ACCOUNT, 'good', { noteKey: 'A' });
    assert.match(r.tip, /6 天后再见/, '不会被「同日已复习」挡住');
    assert.equal(r.alreadyRated, undefined);
    assert.equal(meta().A.sm2Interval, 6, '第二次「记得」按记忆曲线拉到 6 天');
    assert.equal(r.metrics.reviewed, 1);
    // 但同一复习会话里今天再评一次就不重复应用了
    const again = await svc.sessionReview(ACCOUNT, 'good', { noteKey: 'A' });
    assert.equal(again.alreadyRated, true);
    assert.equal(meta().A.sm2Interval, 6);
  });
});

describe('迟到的评分：带卡片标识', () => {
  test('先 next 到 B，再带 A 的 noteKey 评分：返回 stale，A、B 的记录都不变', async () => {
    const { svc, meta, sessionFile } = makeService();
    await svc.startReviewSession(ACCOUNT);
    await svc.sessionNext(ACCOUNT, { expectNoteKey: 'A' });
    const before = structuredClone({ A: meta().A, B: meta().B }); // 保留值为 undefined 的字段，逐字段比对

    const r = await svc.sessionReview(ACCOUNT, 'good', { noteKey: 'A' });
    assert.equal(r.stale, true);
    assert.equal(typeof r.tip, 'string');
    assert.ok(r.tip.length > 0);
    assert.equal(r.card.noteKey, 'B', '快照仍是当前卡');
    assert.equal(r.metrics.reviewed, 0);
    assert.deepEqual({ A: meta().A, B: meta().B }, before);
    assert.deepEqual(sessionFile().rated, {});
  });

  test('不带 noteKey 的迟到评分仍是旧行为：落到当前卡 B', async () => {
    const { svc, meta } = makeService();
    await svc.startReviewSession(ACCOUNT);
    await svc.sessionNext(ACCOUNT, { expectNoteKey: 'A' });
    const r = await svc.sessionReview(ACCOUNT, 'good');
    assert.equal(r.stale, undefined);
    assert.equal(meta().B.sm2Interval, 1);
    assert.equal(meta().B.reviewCount, 2);
    assert.equal(meta().A.sm2Reps, 0, 'A 没被动');
    assert.equal(r.metrics.reviewed, 1);
  });

  test('noteKey 与当前卡一致时正常落库', async () => {
    const { svc, meta } = makeService();
    await svc.startReviewSession(ACCOUNT);
    const r = await svc.sessionReview(ACCOUNT, 'good', { noteKey: 'A' });
    assert.equal(r.stale, undefined);
    assert.equal(meta().A.sm2Interval, 1);
  });

  test('标识传了但无效（空串 / 非字符串 / 超长）：抛错、不落库、不翻页；未传（null / undefined）按旧行为', async () => {
    const { svc, meta } = makeService();
    await svc.startReviewSession(ACCOUNT);
    const before = structuredClone({ A: meta().A, B: meta().B });
    for (const bad of ['', 42, 'x'.repeat(513)]) {
      await assert.rejects(svc.sessionReview(ACCOUNT, 'good', { noteKey: bad }), { code: 'EINVAL_CARD_KEY', message: /noteKey 无效/ });
      await assert.rejects(svc.sessionNext(ACCOUNT, { expectNoteKey: bad }), { code: 'EINVAL_CARD_KEY', message: /expectNoteKey 无效/ });
    }
    assert.deepEqual({ A: meta().A, B: meta().B }, before, '无效标识不落库');
    const s = svc.getSession(ACCOUNT);
    assert.equal(s.currentIndex, 0);
    assert.equal(s.history.length, 1, '无效标识不翻页');

    // 抛错后队列没有卡死；未传（undefined / null）→ 按当前卡处理的旧行为
    const rated = await svc.sessionReview(ACCOUNT, 'good', { noteKey: null });
    assert.equal(rated.alreadyRated, undefined);
    assert.equal(meta().A.sm2Interval, 1);
    const turned = await svc.sessionNext(ACCOUNT, { expectNoteKey: null });
    assert.equal(turned.card.noteKey, 'B');

    // 恰好 512 字符是合法标识：与当前卡不符 → stale（不是 400）
    const edge = await svc.sessionReview(ACCOUNT, 'good', { noteKey: 'x'.repeat(512) });
    assert.equal(edge.stale, true);
  });

  test('当前无卡片：返回 error（带不带 noteKey 都一样）', async () => {
    const { svc } = makeService();
    assert.deepEqual(await svc.sessionReview(ACCOUNT, 'good', { noteKey: 'A' }), { error: '当前无卡片' });
  });
});

describe('翻页带预期卡片 expectNoteKey', () => {
  test('与当前卡不符：不翻页、不记任何计数', async () => {
    const { svc, meta } = makeService();
    await svc.startReviewSession(ACCOUNT);
    const before = { ...meta().A };
    const r = await svc.sessionNext(ACCOUNT, { expectNoteKey: 'B' });
    assert.equal(r.card.noteKey, 'A');
    assert.equal(r.index, 1);
    assert.equal(r.metrics.skipped, 0);
    assert.deepEqual(meta().A, before);
    const s = svc.getSession(ACCOUNT);
    assert.equal(s.history.length, 1);
    assert.equal(s.currentIndex, 0);
  });

  test('相符或不传：照常翻页', async () => {
    const { svc, meta } = makeService();
    await svc.startReviewSession(ACCOUNT);
    let r = await svc.sessionNext(ACCOUNT, { expectNoteKey: 'A' });
    assert.equal(r.card.noteKey, 'B');
    assert.equal(r.index, 2);
    assert.equal(r.metrics.skipped, 1, 'A 未评分 → 记一次跳过');
    assert.equal(meta().A.skipCount, 1);

    const blank = await svc.sessionNext(ACCOUNT);
    assert.equal(blank.empty, true);
    assert.equal(blank.reason, 'review_done');
  });

  test('回放历史时同样生效：不符不动，相符前进', async () => {
    const { svc, meta } = makeService();
    await svc.startReviewSession(ACCOUNT);
    const first = await svc.sessionNext(ACCOUNT, { expectNoteKey: 'A' });
    assert.equal(first.card.noteKey, 'B');
    const countsAfterFirst = first.metrics.skipped; // A 未评分，这一次翻页记了 1 次跳过
    assert.equal(countsAfterFirst, 1);
    await svc.sessionPrev(ACCOUNT); // 当前回到 A（历史第 1 条）
    const stuck = await svc.sessionNext(ACCOUNT, { expectNoteKey: 'B' });
    assert.equal(stuck.card.noteKey, 'A');
    assert.equal(stuck.index, 1);
    assert.equal(stuck.metrics.skipped, countsAfterFirst);
    const fwd = await svc.sessionNext(ACCOUNT, { expectNoteKey: 'A' });
    assert.equal(fwd.card.noteKey, 'B');
    assert.equal(fwd.index, 2);
    assert.equal(fwd.metrics.skipped, countsAfterFirst, '回放不计数');
    assert.equal(meta().A.skipCount, 1, '仍只有第一次那 1 次跳过');
  });

  test('空会话带 expectNoteKey：当前无卡＝不符，不抽卡', async () => {
    const { svc, meta } = makeService();
    const r = await svc.sessionNext(ACCOUNT, { expectNoteKey: 'A' });
    assert.equal(r.card, undefined);
    assert.equal(r.index, 0);
    assert.equal(svc.getSession(ACCOUNT).history.length, 0);
    assert.equal(meta().A.seenCount, 0);
  });
});

describe('history 里同一张卡出现多次（meta 快照会过期）', () => {
  /** 单卡普通池的持久化会话：history 里 A 出现两次，停在最后一条 */
  const duplicateSession = (withMeta) => ({
    version: 1, savedAt: 1, currentIndex: withMeta ? 1 : 0, reviewMode: false,
    metrics: { reviewed: 0, openedSource: 0, skipped: 1 },
    filter: { favoriteOnly: false, minDaysUnreviewed: 0 }, // 不按复习间隔筛：评完这张卡也还在池里
    history: [0, 1].map(() => ({ noteKey: 'A', bookId: 'bookA', chapterUid: 1, ...(withMeta ? { meta: { ...overdueCard(9) } } : {}) })),
  });

  test('给前一个评分后，离开后一个不计跳过（重启续读后 prev → 评 → next → next）', async () => {
    const { svc, meta } = makeService({ notes: [DEFAULT_NOTES[0]], due: ['A'], session: duplicateSession(true) });
    await svc.sessionPrev(ACCOUNT); // 重启续读后翻回第一条 A
    const r = await svc.sessionReview(ACCOUNT, 'good', { noteKey: 'A' });
    assert.equal(r.alreadyRated, undefined);
    const s = svc.getSession(ACCOUNT);
    assert.equal(s.history[1].meta, s.history[0].meta, '同一张卡的其它历史条目指向同一个最新 meta');
    assert.equal(s.history[1].meta.reviewCount, 2);

    await svc.sessionNext(ACCOUNT, { expectNoteKey: 'A' }); // 回放：当前卡是第二条 A
    const away = await svc.sessionNext(ACCOUNT); // 历史尾部：离开第二条 A
    assert.equal(away.metrics.skipped, 1, '这张卡今天评过分——离开第二次出现的那条也不计跳过');
    assert.equal(meta().A.skipCount, 0);
    assert.equal(away.card.noteKey, 'A');
  });

  test('重载后卡片缺 meta：用存储里的复习时间，同样不计跳过；评分后 meta 由存储记录补上', async () => {
    const { svc, meta } = makeService({ notes: [DEFAULT_NOTES[0]], due: ['A'], session: duplicateSession(false) });
    const r = await svc.sessionReview(ACCOUNT, 'good', { noteKey: 'A' });
    assert.equal(r.alreadyRated, undefined);
    assert.equal(meta().A.sm2Interval, 1, '缺 meta 时以落盘记录为调度基准（reps 0 → 1，间隔 1 天）');
    assert.equal(r.card.meta?.reviewCount, 2, '评分后 meta 由存储记录补上');

    await svc.sessionNext(ACCOUNT, { expectNoteKey: 'A' }); // 回放：第二条 A
    const away = await svc.sessionNext(ACCOUNT);
    assert.equal(away.metrics.skipped, 1);
    assert.equal(meta().A.skipCount, 0);
  });

  test('history 里的 meta 快照落后于元数据存储（旧数据）：存储记录里有复习时间就用它，不信过期的快照', async () => {
    const reviewed = overdueCard(9, { lastReviewedAt: Date.now(), reviewCount: 2, sm2Reps: 1, sm2Interval: 1, sm2Due: Date.now() + DAY });
    const session = {
      version: 1, savedAt: 1, currentIndex: 1, reviewMode: false,
      metrics: { reviewed: 1, openedSource: 0, skipped: 1 },
      filter: { favoriteOnly: false, minDaysUnreviewed: 0 },
      history: [
        { noteKey: 'A', bookId: 'bookA', chapterUid: 1, meta: { ...reviewed } },
        { noteKey: 'A', bookId: 'bookA', chapterUid: 1, meta: { ...overdueCard(9) } }, // 过期的快照：存储里这张卡今天已评
      ],
    };
    const { svc, aux, meta } = makeService({ notes: [DEFAULT_NOTES[0]], due: [], session });
    aux.get(META_FILE).records.A = { ...reviewed };
    const before = structuredClone(meta().A);

    const r = await svc.sessionReview(ACCOUNT, 'good', { noteKey: 'A' }); // 停在快照过期的第二条 A 上再评
    assert.equal(r.tip, '今日已复习', '快照说不曾复习，但存储里今天评过：不重复应用');
    assert.deepEqual(meta().A, before);
    const away = await svc.sessionNext(ACCOUNT); // 历史尾部：离开这条 A
    assert.equal(away.metrics.skipped, 1, '同样不计跳过');
    assert.equal(meta().A.skipCount, 0);
  });

  test('存储里没有可用的复习时间时回退到会话快照：快照说今天评过 → 再评是「今日已复习」、翻页不记 skip', async () => {
    const reviewedTodayCard = overdueCard(9, { lastReviewedAt: Date.now(), reviewCount: 2, sm2Reps: 1, sm2Interval: 1, sm2Due: Date.now() + DAY });
    const single = { // 普通模式，停在这张卡上；快照说今天评过
      version: 1, savedAt: 1, currentIndex: 0, reviewMode: false,
      metrics: { reviewed: 1, openedSource: 0, skipped: 1 },
      filter: { favoriteOnly: false, minDaysUnreviewed: 0 },
      history: [{ noteKey: 'A', bookId: 'bookA', chapterUid: 1, meta: { ...reviewedTodayCard } }],
    };
    for (const [label, withRecord] of [['存储里有这张卡的记录、但没有复习时间', true], ['存储里没有这张卡的记录', false]]) {
      const { svc, aux } = makeService({ notes: [DEFAULT_NOTES[0]], due: [], session: structuredClone(single) });
      if (withRecord) aux.get(META_FILE).records.A = { noteId: 'A', reviewCount: 2, skipCount: 0, seenCount: 1 };

      const r = await svc.sessionReview(ACCOUNT, 'good', { noteKey: 'A' }); // 没传 noteKey 也一样：按当前卡
      assert.equal(r.tip, '今日已复习', `${label}：回退到快照，不重复应用`);
      assert.equal(r.metrics.reviewed, 1);
      const away = await svc.sessionNext(ACCOUNT); // 历史尾部：离开这张卡
      assert.equal(away.metrics.skipped, 1, `${label}：翻页不记 skip`);
    }
  });

  test('「今日已复习」统计按去重后的卡片数计：同一张卡在 history 里出现两次只算一次', async () => {
    const { svc } = makeService({ notes: [DEFAULT_NOTES[0]], due: ['A'], session: duplicateSession(true) });
    assert.equal(svc.buildStats(ACCOUNT).todayReviewed, 0);
    await svc.sessionPrev(ACCOUNT);
    await svc.sessionReview(ACCOUNT, 'good', { noteKey: 'A' });
    const stats = svc.buildStats(ACCOUNT);
    assert.equal(stats.todayReviewed, 1, '评了一次就算一次（此前两条历史各带一份快照，被算成 2）');
    assert.equal(stats.sessionViewed, 2, '会话浏览仍按历史条数');
  });
});

describe('客户端双击调用链', () => {
  test('两条 review 并发、各自响应后 next：一次评分、一次翻页、零 skip，下一张卡仍是当前卡且未被评分', async () => {
    const { svc, meta, sessionFile } = makeService();
    await svc.startReviewSession(ACCOUNT);
    const bBefore = meta().B;
    const rate = () => svc.sessionReview(ACCOUNT, 'good', { noteKey: 'A' });

    // 每个评分响应到达后客户端各发一个翻页（都带「我看到的那张卡」）
    const [n1, n2] = await Promise.all([
      rate().then((res) => (res.reviewMode && !res.stale ? svc.sessionNext(ACCOUNT, { expectNoteKey: 'A' }) : res)),
      rate().then((res) => (res.reviewMode && !res.stale ? svc.sessionNext(ACCOUNT, { expectNoteKey: 'A' }) : res)),
    ]);

    const s = svc.getSession(ACCOUNT);
    assert.deepEqual(s.history.map((c) => c.noteKey), ['A', 'B'], '只前进一张');
    assert.equal(n1.card.noteKey, 'B');
    assert.equal(n2.card.noteKey, 'B');
    assert.equal(n2.index, 2);
    assert.equal(s.currentIndex, 1);
    assert.equal(meta().A.sm2Interval, 1, 'A 只应用一次');
    assert.equal(meta().A.reviewCount, 2);
    assert.equal(meta().A.skipCount, 0);
    assert.deepEqual(reviewFields(meta().B), reviewFields(bBefore), 'B 未被评分（出卡那一次 view 不算）');
    assert.deepEqual(s.metrics, { reviewed: 1, openedSource: 0, skipped: 0 });
    assert.deepEqual(Object.keys(sessionFile().rated), ['A']);
  });
});
