// Siki site plugin for ホストラブ (hostlove.com).
//
// Area editions (kanto.hostlove.com and the others in AREAS):
//   https://<area>.hostlove.com/<board>/[<page>]                  → board
//   https://<area>.hostlove.com/<board>/<14 digits>[/…]           → thread
//   https://<area>.hostlove.com/<board>/<14 digits>/n<number>     → post
// ホスラブニュース (news.hostlove.com):
//   https://news.hostlove.com/list.cgi?board_id=<id>              → board <id>
//   https://news.hostlove.com/view.cgi?topic_id=<id>              → thread <id> on board "_"
//
// Board and thread keys are the built-in interpreter's, so logs it stored still open.
//
// A thread page holds the thread's top post (the site's 000) and ten comments, oldest
// first (/a/<page>). The site numbers comments from 001; deleted ones leave gaps. Siki
// numbers posts from 1, so the top post is 1 and comment n is post n + 1 (more when the
// site gives two comments one number); anchors are rewritten both ways.
//
// Writing: replies on area editions, as the built-in interpreter did. News threads use
// another form, which the built-in did not support either.

import type {
  BoardInfo, BoardRef, Post, PostContext, PostDraft, PostResult, SiteContext, SitePlugin, SiteRef,
  ThreadFetchOptions, ThreadPage, ThreadRef, ThreadRow,
} from '@romtenma/siki-site-plugin-sdk'

export const DOMAIN = 'hostlove.com'
export const NEWS_HOST = `news.${DOMAIN}`
export const NEWS_THREAD_BOARD = '_'
export const AREAS = ['hokkai', 'tohoku', 'kanto', 'hokuriku', 'tokai', 'kansai', 'tyugoku', 'shikoku', 'kyusyu', 'okinawa']
const AREA_HOSTS = new Set(AREAS.map(a => `${a}.${DOMAIN}`))
/** First-level paths of an area edition that are not boards. */
const NOT_BOARDS = new Set(['ita', 'search', 'image', 'movie', 'jump', 'agree', 'up'])
/** Comments on a thread page. */
export const PAGE_SIZE = 10
/** The built-in's readonly_num. */
const THREAD_LIMIT = 1001
/** Pages read in one update: a thread at THREAD_LIMIT, and some slack. */
const MAX_PAGES = Math.ceil(THREAD_LIMIT / PAGE_SIZE) + 5
/** Thread list pages read for a board (the built-in's board_load_atonce). */
export const BOARD_PAGES = 5
/** Thread pages requested at once. */
const PARALLEL = 4
const ENCODING = 'cp932'
const NONAME = '匿名さん'

const AREA_KEY_RE = /^\d{14}$/
const NEWS_KEY_RE = /^\d{1,12}$/
const BOARD_RE = /^\w{1,64}$/

const isNews = (host: string) => host === NEWS_HOST
const keyOk = (ref: ThreadRef) => isNews(ref.host)
  ? ref.board === NEWS_THREAD_BOARD && NEWS_KEY_RE.test(ref.threadkey)
  : AREA_HOSTS.has(ref.host) && BOARD_RE.test(ref.board) && AREA_KEY_RE.test(ref.threadkey)

export function threadPageUrl(ref: ThreadRef, page: number): string {
  return isNews(ref.host)
    ? `https://${NEWS_HOST}/view.cgi?topic_id=${ref.threadkey}&sort=a&page=${page}`
    : `https://${ref.host}/${ref.board}/${ref.threadkey}/a/${page}`
}

export function boardPageUrl(ref: BoardRef, page: number): string {
  return isNews(ref.host)
    ? `https://${NEWS_HOST}/list.cgi?board_id=${ref.board}&page=${page}`
    : `https://${ref.host}/${ref.board}/${page}`
}

const decodeEntities = (s: string) => s
  .replace(/&#(\d+);/g, (_, n) => String.fromCodePoint(Number(n)))
  .replace(/&#x([0-9a-f]+);/gi, (_, n) => String.fromCodePoint(parseInt(n, 16)))
  .replace(/&quot;/g, '"').replace(/&#039;|&apos;/g, "'").replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&nbsp;/g, ' ')
  .replace(/&amp;/g, '&')

/** Plain text of an HTML fragment, on one line. */
export const plainText = (html: string) => decodeEntities(html.replace(/<[^>]*>/g, '')).replace(/\s+/g, ' ').trim()

const escapeHtml = (s: string) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')

/**
 * A post body as Siki's HTML: line breaks become <br>, the site's links become their text
 * (Siki links URLs and >>n itself), and other text stays escaped. anchor maps the site's
 * comment number in >>n to Siki's post number.
 */
export function bodyHtml(html: string, anchor: (siteNum: number) => number, extraLines: string[] = []): string {
  const lines = html.trim().split(/<br\s*\/?>/i)
    .map(line => escapeHtml(decodeEntities(line.replace(/<[^>]*>/g, '')).replace(/[\r\n\t]+/g, ' ').trim()))
  while (lines.length && !lines[lines.length - 1]) lines.pop()
  while (lines.length && !lines[0]) lines.shift()
  const text = lines.join('<br>').replace(/&gt;&gt;(\d{1,4})/g, (_, n) => `&gt;&gt;${anchor(Number(n))}`)
  return [text, ...extraLines.map(escapeHtml)].filter(Boolean).join('<br>')
}

/** The message with Siki's >>n turned into the site's comment numbers. */
export function toSiteAnchors(message: string, knownPostIds: (string | undefined)[] = []): string {
  const site = (n: number) => {
    const id = knownPostIds[n - 1]
    return id && /^\d+$/.test(id) ? Number(id) : Math.max(0, n - 1)
  }
  return message.replace(/>>(\d{1,4})(?:-(\d{1,4}))?/g, (_, a, b) =>
    `>>${site(Number(a))}${b !== undefined ? `-${site(Number(b))}` : ''}`)
}

const plugin: SitePlugin = {
  resolveUrl(url: URL): SiteRef | null {
    const host = url.hostname
    if (host === NEWS_HOST) {
      const topic = url.searchParams.get('topic_id')
      if (url.pathname === '/view.cgi' && topic && NEWS_KEY_RE.test(topic)) {
        return { type: 'thread', host, board: NEWS_THREAD_BOARD, threadkey: topic }
      }
      if (url.pathname === '/list.cgi' || url.pathname === '/') {
        const board = url.searchParams.get('board_id') ?? '1001'
        return /^\d{1,8}$/.test(board) ? { type: 'board', host, board } : null
      }
      return null
    }
    if (!AREA_HOSTS.has(host)) return null
    const t = url.pathname.match(/^\/(\w{1,64})\/(\d{14})(?:\/(.*))?$/)
    if (t) {
      const ref: ThreadRef = { type: 'thread', host, board: t[1], threadkey: t[2] }
      const res = t[3]?.match(/^n(\d{1,4})\/?$/)
      if (res) ref.res = Number(res[1]) + 1
      return ref
    }
    const b = url.pathname.match(/^\/(\w{1,64})(?:\/(?:\d{1,4}\/?)?)?$/)
    if (b && !NOT_BOARDS.has(b[1])) return { type: 'board', host, board: b[1] }
    return null
  },

  buildUrl(ref: SiteRef): string {
    if (ref.type === 'board') return isNews(ref.host) ? boardPageUrl(ref, 1).replace(/&page=1$/, '') : boardPageUrl(ref, 1)
    if (isNews(ref.host)) return `https://${NEWS_HOST}/view.cgi?topic_id=${ref.threadkey}`
    return `https://${ref.host}/${ref.board}/${ref.threadkey}/1`
  },

  async getBoardInfo(ref: BoardRef, ctx: SiteContext): Promise<BoardInfo> {
    const info: BoardInfo = { noname: NONAME, threadLimit: THREAD_LIMIT }
    const res = await ctx.fetch(boardPageUrl(ref, 1), { encoding: ENCODING })
    if (res.status === 200) {
      const title = boardTitle(res.text)
      if (title) info.title = title
    }
    return info
  },

  async getThreadList(ref: BoardRef, ctx: SiteContext): Promise<ThreadRow[]> {
    if (isNews(ref.host) ? !/^\d{1,8}$/.test(ref.board) : !(AREA_HOSTS.has(ref.host) && BOARD_RE.test(ref.board))) {
      throw ctx.errors.notFound(`no board ${ref.board}`)
    }
    const pages = await Promise.all(Array.from({ length: BOARD_PAGES }, async (_, i) => {
      const res = await ctx.fetch(boardPageUrl(ref, i + 1), { encoding: ENCODING })
      if (res.status !== 200) {
        if (i === 0) throw res.status === 404 ? ctx.errors.notFound() : new Error(`HTTP ${res.status}`)
        return ''
      }
      return res.text
    }))
    const error = siteError(pages[0])
    if (error && !pages[0].includes('class="link_list')) throw ctx.errors.notFound(error)
    const rows: ThreadRow[] = []
    const seen = new Set<string>()
    for (const html of pages) {
      for (const row of parseThreadList(html, ref, ctx)) {
        if (seen.has(row.threadkey)) continue
        seen.add(row.threadkey)
        rows.push(row)
      }
    }
    return rows
  },

  async getThread(ref: ThreadRef, opts: ThreadFetchOptions, ctx: SiteContext): Promise<ThreadPage> {
    if (!keyOk(ref)) throw ctx.errors.notFound()
    // Stored post number of each site comment number; the top post is "0".
    const known = new Map<string, number>()
    if (!opts.retry) opts.knownPostIds?.forEach((id, i) => { if (id && !known.has(id)) known.set(id, i + 1) })
    // Logs the built-in interpreter stored have no ids and count the top post as 0: read
    // the whole thread so the stored posts are replaced, anchors included.
    const knownCount = opts.retry || known.size === 0 ? 0 : opts.knownCount

    const read = async (page: number) => {
      const res = await ctx.fetch(threadPageUrl(ref, page), { encoding: ENCODING })
      if (res.status === 404) throw ctx.errors.notFound()
      if (res.status !== 200) throw new Error(`HTTP ${res.status}`)
      const parsed = parseThreadPage(res.text)
      if (!parsed.top && !parsed.comments.length) {
        const error = siteError(res.text)
        if (error) throw ctx.errors.notFound(error)
      }
      return parsed
    }

    // Start at the page that should hold the last stored comment. Deleted comments move
    // later ones to earlier pages, so step back until the page starts with a stored one.
    const storedComments = [...known.keys()].filter(id => id !== '0').length
    let page = knownCount > 0 ? Math.max(1, Math.ceil(storedComments / PAGE_SIZE)) : 1
    let first = await read(page)
    while (page > 1 && !(first.comments[0] && known.has(String(first.comments[0].siteNum)))) {
      page--
      first = await read(page)
    }
    const pages = [first]
    // A page past the last one shows the last page again: stop at the count the site shows.
    const last = Math.min(first.totalPages, page + MAX_PAGES - 1)
    for (let next = page + 1; next <= last; next += PARALLEL) {
      const batch = Array.from({ length: Math.min(PARALLEL, last - next + 1) }, (_, i) => read(next + i))
      pages.push(...await Promise.all(batch))
    }

    const posts: { post: Post, raw?: Comment }[] = []
    const numOf = new Map(known)
    const used = new Set<string>()
    let prev = 0
    if (page === 1 && first.top) {
      posts.push({ post: { ...first.top, num: 1, postId: '0' } })
      numOf.set('0', 1)
      prev = 1
    }
    for (const p of pages) {
      for (const c of p.comments) {
        // The site sometimes gives two comments one number; a repeated number takes the
        // next free one. A stored comment keeps its stored number.
        const id = String(c.siteNum)
        const stored = used.has(id) ? undefined : known.get(id)
        const num = stored ?? Math.max(c.siteNum + 1, prev + 1)
        for (let gap = Math.max(prev + 1, knownCount + 1); gap < num; gap++) {
          posts.push({ post: { num: gap, name: '', body: '', deleted: true } })
        }
        if (num <= prev) continue
        const post: Post = { num, name: c.name, body: '' }
        if (c.postedAt !== undefined) post.postedAt = c.postedAt
        if (!used.has(id)) {
          post.postId = id
          used.add(id)
          numOf.set(id, num)
        }
        posts.push({ post, raw: c })
        prev = num
      }
    }
    const anchor = (siteNum: number) => numOf.get(String(siteNum)) ?? siteNum + 1
    for (const { post, raw } of posts) {
      if (raw) post.body = bodyHtml(raw.body, anchor, raw.images)
    }
    if (!posts.length && knownCount === 0) throw ctx.errors.notFound('no posts')
    return { ...(first.title ? { title: first.title } : {}), posts: posts.map(p => p.post) }
  },

  post: {
    async reply(ref: ThreadRef, draft: PostDraft, ctx: PostContext): Promise<PostResult> {
      if (isNews(ref.host)) return { status: 'error', message: 'ホスラブニュースのスレッドには書き込めません' }
      if (!keyOk(ref)) return { status: 'error', message: 'スレッドの URL が正しくありません' }
      const url = `https://${ref.host}/${ref.board}/${ref.threadkey}/add`
      const form: Record<string, string> = {
        comment: toSiteAnchors(draft.message, draft.knownPostIds),
        name: draft.name,
      }
      // The site takes the trip key in its own field; name#key is how Siki users write it.
      const hash = draft.name.indexOf('#')
      if (hash >= 0) {
        form.name = draft.name.slice(0, hash)
        form.trip_key = draft.name.slice(hash + 1)
      }
      Object.assign(form, { ita: ref.board, file: ref.threadkey, ok: 'go' })
      const res = await ctx.send(url, {
        method: 'POST',
        headers: { referer: `https://${ref.host}/${ref.board}/${ref.threadkey}/1` },
        body: form,
        encoding: ENCODING,
      })
      const refused = siteError(res.text)
      if (refused) return { status: 'error', message: refused }
      if (res.status !== 200) return { status: 'error', message: `書き込めませんでした（HTTP ${res.status}）` }
      // After a post the site moves to the thread's page.
      let landed: URL | undefined
      try { landed = new URL(res.url) } catch {}
      if (landed?.hostname === ref.host && landed.pathname.startsWith(`/${ref.board}/${ref.threadkey}/`) && !landed.pathname.endsWith('/add')) {
        return { status: 'posted' }
      }
      ctx.log.info(`reply answer: HTTP ${res.status} at ${res.url}: ${plainText(res.text.match(/<title>([\s\S]*?)<\/title>/)?.[1] ?? '').slice(0, 100)}`)
      return { status: 'error', message: '書き込めたか確かめられませんでした。スレッドを読み直して確かめてください' }
    },
  },
}

export default plugin

/** The message of the site's error page (「エラーがあります！」), if the page is one. */
export function siteError(html: string): string | undefined {
  const m = html.match(/エラーがあります！<\/h1>([\s\S]*?)(?:<br\s*\/?>|<a\s|<\/div>|<h1)/)
  if (!m) return
  return plainText(m[1]) || '書き込めませんでした'
}

export function boardTitle(html: string): string | undefined {
  const title = plainText(html.match(/<title>([\s\S]*?)<\/title>/)?.[1] ?? '')
  const name = title.replace(/\s+-\s+(?:ホストラブ\S*|ホスラブニュース)$/, '').split('|')[0].trim()
  return name && name !== title ? name : undefined
}

const DAY = 86400000

/** "12/12 18:51" (this year, or last year if that is ahead) or "2026/12/12 15:32". */
function listTime(text: string, ctx: SiteContext): number | undefined {
  const t = text.trim()
  if (/^\d{4}\//.test(t)) return ctx.date.parse(t, 'yyyy/MM/dd HH:mm')
  const at = ctx.date.parse(t, 'MM/dd HH:mm')
  // A pattern without a date reads as today.
  const today = ctx.date.parse('00:00', 'HH:mm')
  if (at === undefined || today === undefined || at <= today + 2 * DAY) return at
  return ctx.date.parse(`${new Date(at).getFullYear() - 1}/${t}`, 'yyyy/MM/dd HH:mm')
}

export function parseThreadList(html: string, ref: BoardRef, ctx: SiteContext): ThreadRow[] {
  const rows: ThreadRow[] = []
  const re = /<a href="([^"]+)"[^>]*>\s*<h1>([\s\S]*?)<\/h1>\s*<p class="com">(?:<i[^>]*><\/i>)?\s*(\d+)\s*<\/p>((?:(?!<li[\s>])[\s\S])*?)<\/a>/g
  for (const m of html.matchAll(re)) {
    const [, href, h1, count, rest] = m
    let threadkey: string | undefined
    let created: string | undefined
    if (isNews(ref.host)) {
      const n = href.match(/view\.cgi\?(?:[^"]*&)?topic_id=(\d{1,12})&(?:amp;)?topic_num=(\d{14})/)
      if (n) [, threadkey, created] = n
    } else {
      const a = href.match(/^\/(\w+)\/(\d{14})\/1$/)
      if (a && a[1] === ref.board) threadkey = created = a[2]
    }
    const title = plainText(h1)
    if (!threadkey || !title) continue
    // The count is of comments; Siki also counts the top post.
    const row: ThreadRow = { threadkey, title, resCount: Number(count) + 1 }
    const createdAt = created ? ctx.date.parse(created, 'yyyyMMddHHmmss') : undefined
    if (createdAt !== undefined) row.createdAt = createdAt
    const time = rest.match(/<time>(?:<i[^>]*><\/i>)?([^<]*)<\/time>/)?.[1]
    const updatedAt = time ? listTime(time, ctx) : undefined
    if (updatedAt !== undefined) row.updatedAt = updatedAt
    rows.push(row)
  }
  return rows
}

export type Comment = { siteNum: number, name: string, postedAt?: number, body: string, images: string[] }

export type ThreadPageData = {
  title?: string
  top?: Omit<Post, 'num'>
  comments: Comment[]
  totalPages: number
}

function nameAndDate(block: string): { name: string, postedAt?: number } {
  const time = block.match(/<time>([\s\S]*?)<span class="date">([^<]*)<\/span>/)
  const name = escapeHtml(plainText(time?.[1] ?? '')) || NONAME
  if (!time) return { name }
  const m = time[2].trim().match(/^(\d{4})\/(\d{1,2})\/(\d{1,2}) (\d{1,2}):(\d{2})$/)
  if (!m) return { name }
  const postedAt = new Date(Number(m[1]), Number(m[2]) - 1, Number(m[3]), Number(m[4]), Number(m[5])).getTime()
  return { name, postedAt }
}

/** A thread page: its top post (on every page), its comments and the page count. */
export function parseThreadPage(html: string): ThreadPageData {
  const data: ThreadPageData = { comments: [], totalPages: Number(html.match(/<span class="total">(\d+)<\/span>/)?.[1] ?? 1) || 1 }
  const topStart = html.search(/<section class="[^"]*\bthread_top\b/)
  if (topStart >= 0) {
    const end = html.indexOf('</article>', topStart)
    const top = html.slice(topStart, end < 0 ? undefined : end)
    data.title = plainText(top.match(/<h1>([\s\S]*?)<\/h1>/)?.[1] ?? '') || undefined
    // News topics carry the article's pictures (in nested boxes, taken out before the text
    // is read) and a link to the article.
    const images = [...top.matchAll(/<a href="(https:\/\/[^"]+)" class="fancy_rc"/g)].map(m => m[1])
    const res = top.replace(/<section id="_rc_img">[\s\S]*?<\/section>/g, '').match(/<div class="res">([\s\S]*?)<\/div>/)?.[1] ?? ''
    const referer = top.match(/<div class="referer">\s*<a href="(https?:\/\/[^"]+)"/)?.[1]
    const { name, postedAt } = nameAndDate(top)
    const body = bodyHtml(res, n => n + 1, [...images, ...(referer ? [referer] : [])])
    data.top = { name, body, ...(postedAt !== undefined ? { postedAt } : {}) }
  }
  const listStart = html.indexOf('id="thread_c"')
  if (listStart < 0) return data
  const list = html.slice(listStart)
  for (const m of list.matchAll(/<article\b[^>]*>([\s\S]*?)<\/article>/g)) {
    const block = m[1]
    const counter = block.match(/<p class="counter">[\s\S]*?title="(\d{1,4})"/)?.[1]
    if (counter === undefined) continue
    // The last comment of a page wraps its <time> in a box with a bookmark link.
    const body = block.match(/<div class="res">([\s\S]*?)<\/div>/)?.[1] ?? ''
    // A picture shows as a blurred thumbnail (_mos) linking to its page; _pc is the picture.
    const images = [...block.matchAll(/<img src="((?:https:)?\/\/[\w.-]+\.hostlove\.com\/up\/[^"]+)_mos(\.\w+)"/g)]
      .map(i => `${i[1].startsWith('//') ? 'https:' : ''}${i[1]}_pc${i[2]}`)
    data.comments.push({ siteNum: Number(counter), ...nameAndDate(block), body, images })
  }
  return data
}
