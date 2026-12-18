import assert from 'node:assert/strict'
import { join } from 'node:path'
import test from 'node:test'

import { createTestContext, readManifest, runReply, runResolveUrl, runThread, runThreadList } from '@romtenma/siki-site-plugin-sdk/testing'
import plugin, { bodyHtml, boardTitle, BOARD_PAGES, siteError, toSiteAnchors } from '../src/index'

// Pages are built here in the markup of hostlove.com (December 2026) rather than copied,
// so the tests hold no one's comments.

const { manifest } = readManifest(join(__dirname, '..'))
const domains = manifest?.domains ?? []
const AREA = 'https://kanto.hostlove.com'
const NEWS = 'https://news.hostlove.com'
const board = { type: 'board', host: 'kanto.hostlove.com', board: 'dhost_kanto' } as const
const newsBoard = { type: 'board', host: 'news.hostlove.com', board: '1001' } as const
const KEY = '20261208183142'
const thread = { type: 'thread', host: 'kanto.hostlove.com', board: 'dhost_kanto', threadkey: KEY } as const
const newsThread = { type: 'thread', host: 'news.hostlove.com', board: '_', threadkey: '148407' } as const
const page = (n: number) => `${AREA}/dhost_kanto/${KEY}/a/${n}`

type C = { num: number, body?: string, name?: string, at?: string, image?: boolean, last?: boolean }

const comment = (c: C) => {
  const n = String(c.num).padStart(3, '0')
  const time = `<time><span class="name"><i class="fa fa-user"></i><span>${c.name ?? '匿名さん'}</span></span><span class="date">${c.at ?? '2026/12/08 19:31'}</span></time>`
  return `        <article id="cmt_${n}" ${c.last ? 'class="last"' : ''}>
            <p class="counter"><a href="#comment_box_pc" class="fancybox_com" title="${n}"><i class="fa fa-comment"></i>${n}</a></p>${c.image ? `                <!-- モザイクサムネイル -->
                <a href="/dhost_kanto/${KEY}/i${n}"><img src="//orange.hostlove.com/up/20261208/${KEY}/${n}_mos.jpg" width="100" /></a><br />` : ''}            <div class="res">${c.body ?? `comment ${c.num}`}</div>
            ${c.last ? `<div style="display:flex;"><div>            ${time}            </div><div><a href="https://lovebkm.com/bm/bm_add?file=${KEY}" title="lovebkm"><img src="//img.hostlove.com/pc/img/lovebkm_.png"></a></div></div>` : time}        </article>`
}

const threadPage = (comments: C[], pageNo: number, total: number, title = 'テスト &amp; スレ-1') => `<!DOCTYPE html><html><head>
    <title>${title}｜掲示板口コミ情報 - ホストラブ関東版</title></head><body>
    <!-- thread_top -->
    <section class="wrap_box thread_box thread_top">
        <article>
            <p class="counter"><a href="#comment_box_pc" class="fancybox_com" title="000"><i class="fa fa-comment"></i>000</a></p>
            <h1>${title}</h1>            <div class="res">スレッドの本文<br />
二行目</div>
            <time><i class="fa fa-user"></i><span>立てた人</span><span class="date">2026/12/08 18:31</span></time>
        </article>
    </section>
    <!--end/thread_top -->
                <p class="sc21"><a href="#page_jump" id="jump_bt"><i class="fa fa-file-text-o"></i><span class="current">${pageNo}</span>/<span class="total">${total}</span><i class="fa fa-sort-asc fa-lg"></i></a></p>
    <section class="wrap_box thread_box res_box" id="thread_c">${comments.map(comment).join('')}
    </section>
    <form action="/dhost_kanto/${KEY}/add" class="com_c"  method="post" enctype="multipart/form-data" id="cmtForm">
    <input name="ita" type="hidden" value="dhost_kanto">
    <input name="file" type="hidden" value="${KEY}">
    </form></body></html>`

/** Pages of ten comments over the given site numbers. */
function pagesOf(nums: number[], extra: (n: number) => Partial<C> = () => ({})): Record<string, string> {
  const total = Math.max(1, Math.ceil(nums.length / 10))
  const routes: Record<string, string> = {}
  for (let p = 1; p <= total; p++) {
    const slice = nums.slice((p - 1) * 10, p * 10)
    routes[page(p)] = threadPage(slice.map((num, i) => ({ num, ...extra(num), last: i === slice.length - 1 })), p, total)
  }
  return routes
}

const range = (a: number, b: number) => Array.from({ length: b - a + 1 }, (_, i) => a + i)

const errorPage = (message: string) => `<html><head><title>エラー|ホストラブ-page - ホストラブ関東版</title></head><body><div class="wrap_box">
<h1 style="height:30px;">エラーがあります！</h1>    ${message}<br /><a href="javascript:;" onclick="history.back();" style="">戻る</a>
</div><footer id="footer"><h1>月間200万人利用!夜の掲示板サイト</h1></footer></body></html>`

test('package.json is a valid manifest that writes replies only', () => {
  assert.deepEqual(readManifest(join(__dirname, '..')).errors, [])
  assert.deepEqual(domains, ['hostlove.com'])
  assert.deepEqual(manifest?.post, { reply: true })
})

test('area boards, threads and posts and news boards and topics resolve; other pages are left to the browser', async () => {
  const ctx = createTestContext()
  const resolve = async (url: string) => {
    const { ref, error } = await runResolveUrl(plugin, url, ctx, domains)
    assert.equal(error, undefined, url)
    return ref
  }
  assert.deepEqual(await resolve(`${AREA}/dhost_kanto/1`), board)
  assert.deepEqual(await resolve(`${AREA}/dhost_kanto/`), board)
  assert.deepEqual(await resolve(`http://kanto.hostlove.com/dhost_kanto`), board)
  assert.deepEqual(await resolve(`${AREA}/dhost_kanto/${KEY}/1`), thread)
  assert.deepEqual(await resolve(`${AREA}/dhost_kanto/${KEY}/a/3`), thread)
  assert.deepEqual(await resolve(`${AREA}/dhost_kanto/${KEY}`), thread)
  assert.deepEqual(await resolve(`${AREA}/dhost_kanto/${KEY}/n002`), { ...thread, res: 3 })
  assert.deepEqual(await resolve(`${NEWS}/list.cgi?a=kanto&board_id=1001&sort=lc`), newsBoard)
  assert.deepEqual(await resolve(`${NEWS}/view.cgi?a=kanto&topic_id=148407&topic_num=20261208110300`), newsThread)
  for (const url of [`${AREA}/ita`, `${AREA}/image/pickup/1`, 'https://www.hostlove.com/', 'https://img.hostlove.com/pc/css/base.css', 'https://example.com/dhost_kanto/1']) {
    assert.equal((await runResolveUrl(plugin, url, ctx, domains)).ref, null, url)
  }
  assert.equal(plugin.buildUrl(board), `${AREA}/dhost_kanto/1`)
  assert.equal(plugin.buildUrl(thread), `${AREA}/dhost_kanto/${KEY}/1`)
  assert.equal(plugin.buildUrl(newsBoard), `${NEWS}/list.cgi?board_id=1001`)
  assert.equal(plugin.buildUrl(newsThread), `${NEWS}/view.cgi?topic_id=148407`)
  assert.equal(ctx.requests.length, 0)
})

const listPage = (items: string) => `<html><head><title>女性用風俗・出張型お店|ホスト-お店 - ホストラブ関東版</title></head><body>
    <ul class="link_list">${items}    </ul></body></html>`
const areaItem = (key: string, title: string, count: number, time: string, boardKey = 'dhost_kanto') => `        <li><a href="/${boardKey}/${key}/1">
            <h1>${title}</h1>
            <p class="com"><i class="fa fa-comment"></i>${count}</p>
            <time><i class="fa fa-clock-o"></i>${time}</time>        </a></li>`

test('an area board lists five pages of threads once each, counting the top post', async () => {
  const routes: Record<string, string> = {
    [`${AREA}/dhost_kanto/1`]: listPage(areaItem('20261208183142', 'テスト &amp; 店-30', 116, '12/12 18:51') + areaItem('20251231230000', '去年の店', 5, '12/31 23:10')),
    // A thread that moved up between the reads, and a link to another board.
    [`${AREA}/dhost_kanto/2`]: listPage(areaItem('20261208183142', 'テスト &amp; 店-30', 116, '12/12 18:51') + areaItem('20261201000000', 'ほか', 1, '12/01 00:00', 'other')),
  }
  const ctx = createTestContext({ routes, now: new Date(2026, 11, 12, 20, 0) })
  const { rows, warnings } = await runThreadList(plugin, board, ctx)
  assert.deepEqual(warnings, [])
  assert.deepEqual(rows, [
    { threadkey: '20261208183142', title: 'テスト & 店-30', resCount: 117, createdAt: new Date(2026, 11, 8, 18, 31, 42).getTime(), updatedAt: new Date(2026, 11, 12, 18, 51).getTime() },
    // "12/31" would be ahead of now this year, so it is last year's.
    { threadkey: '20251231230000', title: '去年の店', resCount: 6, createdAt: new Date(2025, 11, 31, 23, 0).getTime(), updatedAt: new Date(2025, 11, 31, 23, 10).getTime() },
  ])
  assert.deepEqual(ctx.requests.map(r => [r.url, r.init.encoding]), range(1, BOARD_PAGES).map(p => [`${AREA}/dhost_kanto/${p}`, 'cp932']))
  assert.deepEqual(await plugin.getBoardInfo!(board, ctx), { noname: '匿名さん', threadLimit: 1001, title: '女性用風俗・出張型お店' })
})

test('a news board lists topics by id; a board that does not exist is not found', async () => {
  const item = `
        <li class="color12 nl"><a href="https://news.hostlove.com/view.cgi?a=kanto&topic_id=148407&topic_num=20261208110300">
    <h1>ニュースの見出し</h1>
    <p class="com"><i class="fa fa-comment"></i>106</p>
    <!-- 新着順：公開日時 -->
    <time><i class="fa fa-clock-o"></i>2026/12/08 11:03</time>
    <div class="reca"></div>
</a></li>`
  const ctx = createTestContext({ routes: {
    [`${NEWS}/list.cgi?board_id=1001&page=1`]: `<html><head><title>ニュース速報 - ホスラブニュース</title></head><body><ul class="link_list ">${item}</ul></body></html>`,
    [`${AREA}/nothing/1`]: errorPage('板がありません'),
  } })
  const { rows } = await runThreadList(plugin, newsBoard, ctx)
  assert.deepEqual(rows, [{ threadkey: '148407', title: 'ニュースの見出し', resCount: 107, createdAt: new Date(2026, 11, 8, 11, 3).getTime(), updatedAt: new Date(2026, 11, 8, 11, 3).getTime() }])
  assert.equal((await plugin.getBoardInfo!(newsBoard, ctx)).title, 'ニュース速報')
  await assert.rejects(plugin.getThreadList({ ...board, board: 'nothing' }, ctx), /板がありません/)
})

test('the top post is 1 and comment n is n + 1, with anchors, pictures and deleted comments', async () => {
  // 4 is deleted; the site gave 8 twice and skipped 9.
  const nums = [1, 2, 3, 5, 6, 7, 8, 8, 10, 11, 12, 13]
  const ctx = createTestContext({ routes: pagesOf(nums, n => ({
    ...(n === 5 ? { body: '<a href="/dhost_kanto/x/n2" class="cmt fancybox fancyboxAjax">&gt;&gt;2</a><br />\nそれな &#127883;' } : {}),
    ...(n === 11 ? { body: '&gt;&gt;8 と &gt;&gt;10' } : {}),
    ...(n === 6 ? { image: true } : {}),
  })) })
  const { page: result, warnings } = await runThread(plugin, thread, ctx)
  assert.deepEqual(warnings, [])
  assert.equal(result.title, 'テスト & スレ-1')
  const byNum = new Map(result.posts.map(p => [p.num, p]))
  assert.deepEqual(byNum.get(1), { num: 1, name: '立てた人', body: 'スレッドの本文<br>二行目', postedAt: new Date(2026, 11, 8, 18, 31).getTime(), postId: '0' })
  assert.deepEqual(byNum.get(2), { num: 2, name: '匿名さん', body: 'comment 1', postedAt: new Date(2026, 11, 8, 19, 31).getTime(), postId: '1' })
  assert.equal(byNum.get(5)?.deleted, true)
  assert.equal(byNum.get(6)?.body, '&gt;&gt;3<br>それな 🎋')
  assert.equal(byNum.get(7)?.body, `comment 6<br>https://orange.hostlove.com/up/20261208/${KEY}/006_pc.jpg`)
  // The repeated 8 takes 10 (where the skipped 9 would be); later numbers follow the site.
  assert.equal(byNum.get(9)?.postId, '8')
  assert.equal(byNum.get(10)?.postId, undefined)
  assert.equal(byNum.get(11)?.postId, '10')
  assert.equal(byNum.get(12)?.body, '&gt;&gt;9 と &gt;&gt;11')
  assert.equal(byNum.get(14)?.body, 'comment 13', 'the last comment of a page is read too')
  assert.equal(result.posts.length, 14)
  assert.deepEqual(ctx.requests.map(r => r.url), [page(1), page(2)])
})

test('an update reads from the page of the last stored comment, stepping back past deletions', async () => {
  const nums = range(1, 45)
  const stored = (count: number) => Array.from({ length: count }, (_, i) => String(i))
  let ctx = createTestContext({ routes: pagesOf(nums) })
  let { page: result } = await runThread(plugin, thread, ctx, { knownCount: 31, knownPostIds: stored(31) })
  assert.deepEqual(ctx.requests.map(r => r.url), [page(3), page(4), page(5)])
  assert.equal(result.posts[0].num, 22)
  assert.equal(result.posts.at(-1)?.num, 46)
  assert.ok(!result.posts.some(p => p.num === 1), 'the top post is not re-sent')

  // 20 comments were deleted since: page 3 now starts with comments not stored.
  ctx = createTestContext({ routes: pagesOf(range(21, 60)) })
  ;({ page: result } = await runThread(plugin, thread, ctx, { knownCount: 31, knownPostIds: stored(31) }))
  assert.deepEqual(ctx.requests.slice(0, 3).map(r => r.url), [page(3), page(2), page(1)])
  assert.equal(result.posts.find(p => p.postId === '21')?.num, 22)
  assert.equal(result.posts.filter(p => p.deleted).length, 0, 'gaps in the stored range are not re-sent')
  assert.equal(result.posts.at(-1)?.num, 61)

  // A log the built-in interpreter stored has no ids: the whole thread is read again.
  ctx = createTestContext({ routes: pagesOf(nums) })
  ;({ page: result } = await runThread(plugin, thread, ctx, { knownCount: 31, knownPostIds: Array(31).fill(undefined) }))
  assert.equal(ctx.requests[0].url, page(1))
  assert.equal(result.posts.length, 46)
})

test('a missing thread is not found; a news topic carries its pictures and article link', async () => {
  const ctx = createTestContext({ routes: {
    [page(1)]: errorPage(`トピックは削除されているか、存在しません(${KEY})`),
    [`${NEWS}/view.cgi?topic_id=148407&sort=a&page=1`]: `<html><body>
    <section class="wrap_box thread_box thread_top closed">
    <article>
        <p class="counter"><a href="https://news.hostlove.com/#comment_box_pc" class="fancybox_com" title="000"><i class="fa fa-comment"></i>000</a></p>
        <h1>ニュースの見出し</h1>
        <div class="res">
            <section id="_rc_img">
                <div class="_viewport flip_rc_img"><div class="flipsnap" id="flip_rc_img">
                    <a href="https://orange.hostlove.com/img/topic/0000148407/l_x_1.jpg" class="fancy_rc"><img src="https://orange.hostlove.com/img/topic/0000148407/m_x_1.jpg" width="290" height="240" alt=""></a>
                </div></div><div class="pointer"><span class="current"></span></div>
            </section>
            <br />
記事の本文。<br />
<br />
二段落目。
        </div>
        <div class="referer">
            <a href="https://news.example.com/articles/1" class="b_color" target="_blank"><i class="fa fa-file-text"></i>https://news.example.com/articles/1</a>
        </div>
        <time><i class="fa fa-user"></i><span>投稿者</span><span class="date">2026/12/08 11:03</span></time>
    </article>
    </section>
    <section class="wrap_box thread_box res_box" id="thread_c"><script>t_count=1;</script>
        <article>
            <p class="counter"><a href="https://news.hostlove.com/#comment_box_pc" class="fancybox_com" title="001"><i class="fa fa-comment"></i>001</a></p>
            <div class="res">ニュースへのコメント</div>
            <time><span class="name"><i class="fa fa-user"></i><strong>匿名さん</strong></span><span class="date">2026/12/08 12:00</span></time>
            <!-- >ID:TMPL_VAR id -->
        </article>
    </section></body></html>`,
  } })
  await assert.rejects(runThread(plugin, thread, ctx), /存在しません/)
  const { page: result } = await runThread(plugin, newsThread, ctx)
  assert.equal(result.title, 'ニュースの見出し')
  assert.equal(result.posts[0].body, '記事の本文。<br><br>二段落目。<br>https://orange.hostlove.com/img/topic/0000148407/l_x_1.jpg<br>https://news.example.com/articles/1')
  assert.equal(result.posts[0].name, '投稿者')
  assert.deepEqual(result.posts[1], { num: 2, name: '匿名さん', body: 'ニュースへのコメント', postedAt: new Date(2026, 11, 8, 12, 0).getTime(), postId: '1' })
})

test('a reply sends the form in Shift_JIS with the site numbers in anchors, and is posted when the site moves to the thread', async () => {
  const ctx = createTestContext({ domains, routes: {
    [`POST ${AREA}/dhost_kanto/${KEY}/add`]: { url: `${AREA}/dhost_kanto/${KEY}/1`, text: threadPage([], 1, 1) },
  } })
  const knownPostIds = ['0', '1', '2', '3', undefined, '5', '8']
  const { result, warnings } = await runReply(plugin, thread, ctx, { name: '名前#key', mail: 'sage', message: '>>3\n>>7 >>2-3 >>20\nこんにちは', knownPostIds }, domains)
  assert.deepEqual(warnings, [])
  assert.deepEqual(result, { status: 'posted' })
  assert.equal(ctx.sends.length, 1)
  assert.equal(ctx.sends[0].init.method, 'POST')
  assert.equal(ctx.sends[0].init.encoding, 'cp932')
  assert.equal(ctx.sends[0].init.headers?.referer, `${AREA}/dhost_kanto/${KEY}/1`)
  assert.deepEqual(ctx.sends[0].init.body, { comment: '>>2\n>>8 >>1-2 >>19\nこんにちは', name: '名前', trip_key: 'key', ita: 'dhost_kanto', file: KEY, ok: 'go' })
})

test('the site error page and an answer that is not the thread become errors; news topics are not written to', async () => {
  let ctx = createTestContext({ domains, routes: { [`POST ${AREA}/dhost_kanto/${KEY}/add`]: errorPage('コメントを入力してください') } })
  assert.deepEqual((await runReply(plugin, thread, ctx, { message: '' }, domains)).result, { status: 'error', message: 'コメントを入力してください' })

  ctx = createTestContext({ domains, routes: { [`POST ${AREA}/dhost_kanto/${KEY}/add`]: '<html><head><title>確認</title></head></html>' } })
  const { result } = await runReply(plugin, thread, ctx, { message: 'x' }, domains)
  assert.equal(result?.status, 'error')
  assert.match(ctx.logs.map(l => String(l.args[0])).join('\n'), /reply answer: HTTP 200 at .*\/add: 確認/)

  ctx = createTestContext({ domains, routes: { [`POST ${AREA}/dhost_kanto/${KEY}/add`]: { status: 503, text: 'busy' } } })
  assert.deepEqual((await runReply(plugin, thread, ctx, { message: 'x' }, domains)).result, { status: 'error', message: '書き込めませんでした（HTTP 503）' })

  ctx = createTestContext({ domains })
  assert.equal((await runReply(plugin, newsThread, ctx, { message: 'x' }, domains)).result?.status, 'error')
  assert.equal(ctx.sends.length, 0)
})

test('helpers: body text, anchors, error pages and board titles', () => {
  assert.equal(bodyHtml('<br />a &lt;b&gt; &amp; <a href="x">link</a><br />\n<br />', n => n + 1), 'a &lt;b&gt; &amp; link')
  assert.equal(toSiteAnchors('>>1 >>5', []), '>>0 >>4')
  assert.equal(siteError('<p>ok</p>'), undefined)
  assert.equal(siteError(errorPage('だめです')), 'だめです')
  assert.equal(boardTitle('<title>女性用風俗・出張型お店|ホスト-お店 - ホストラブ関東版</title>'), '女性用風俗・出張型お店')
  assert.equal(boardTitle('<title>ニュース速報 - ホスラブニュース</title>'), 'ニュース速報')
  assert.equal(boardTitle('<title>ほか</title>'), undefined)
})
