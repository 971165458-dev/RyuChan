import { marked, type Token, type Tokens } from 'marked'

export type TutorialBlockKind = 'heading' | 'text' | 'image' | 'link' | 'button' | 'notice' | 'section' | 'poster' | 'divider' | 'video' | 'source'

export const sectionLayouts = {
    text: '纯文字',
    'text-image': '左文右图',
    'image-text': '左图右文',
    'text-icon': '左文右图标',
} as const

export const sectionIcons = {
    download: { glyph: '↓', label: '下载' },
    info: { glyph: 'ⓘ', label: '提示' },
    check: { glyph: '✓', label: '完成' },
    link: { glyph: '↗', label: '链接' },
} as const

export type SectionLayout = keyof typeof sectionLayouts
export type SectionIcon = keyof typeof sectionIcons | 'custom'
export type SectionTextAlign = 'left' | 'center' | 'right'
export type SectionButton = { text: string; url: string; position?: number }
export const sectionButtonGroupClass = 'tutorial-section-actions flex flex-wrap gap-2'
type TextRange = { start: number; end: number }
type TutorialTextColor = TextRange & { color: string }
type TutorialTextLink = TextRange & { url: string }

export type TutorialBlock = {
    kind: TutorialBlockKind
    text: string
    url?: string
    description?: string
    layout?: SectionLayout
    icon?: SectionIcon
    iconUrl?: string
    iconAlt?: string
    mediaAlt?: string
    color?: string
    descriptionColor?: string
    descriptionMarks?: TutorialTextColor[]
    descriptionLinks?: TutorialTextLink[]
    titleAlign?: SectionTextAlign
    descriptionAlign?: SectionTextAlign
    sectionButtons?: SectionButton[]
    level?: number
    original?: string
    fallback?: string
    sourceIndex?: number
    separator: string
}

type TutorialDocument = {
    leading: string
    newline: string
    blocks: TutorialBlock[]
}

function isPlain(tokens: Token[]) {
    return tokens.every(token => token.type === 'escape' || (token.type === 'text' && !('tokens' in token && token.tokens)))
}

function plainText(tokens: Token[]) {
    return tokens.map(token => (token as Tokens.Text | Tokens.Escape).text).join('')
}

function encodeSectionText(text: string) {
    return text.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')
        .replace(/{/g, '&#123;').replace(/}/g, '&#125;')
}

function encodeAttribute(text: string) {
    return encodeSectionText(text).replace(/"/g, '&quot;').replace(/\n/g, ' ')
}

function decodeSectionText(text: string) {
    return text.replace(/<br>/g, '\n').replace(/&lt;/g, '<').replace(/&gt;/g, '>')
        .replace(/&quot;/g, '"').replace(/&#123;/g, '{').replace(/&#125;/g, '}').replace(/&amp;/g, '&')
}

export function sectionHasImage(layout?: SectionLayout) {
    return layout === 'text-image' || layout === 'image-text'
}

export function validTutorialColor(value?: string) {
    return value && /^#[a-f\d]{6}$/i.test(value) ? value.toLowerCase() : undefined
}

function htmlTextStyle(value?: string, align?: SectionTextAlign) {
    const color = validTutorialColor(value)
    const rules = []
    if (color) rules.push('color:' + color)
    if (align === 'left' || align === 'center' || align === 'right') rules.push('text-align:' + align)
    return rules.length ? ' style="' + rules.join(';') + '"' : ''
}

const sectionTextStyle = /(?: style="(color:#[a-f0-9]{6}(?:;text-align:(?:left|center|right))?|text-align:(?:left|center|right))")?/.source
const sectionTextRun = /(?:[^<]|<br>|<span style="color:#[a-f0-9]{6}">(?:[^<]|<br>)*<\/span>)/.source
const sectionLink = String.raw`<a href="([^"]+)">(${sectionTextRun}*)</a>`
const sectionButtonMarkup = /<a title="教程按钮" href="[^"]+">[^<]+<\/a>/.source
const sectionButton = /<a title="教程按钮" href="([^"]+)">([^<]+)<\/a>/.source
const sectionButtonsPattern = `(?:<div class="${sectionButtonGroupClass}">((?:${sectionButtonMarkup})+)</div>)?`
const layoutSectionPattern = new RegExp(String.raw`^<section class="tutorial-section" data-layout="(text|text-image|image-text|text-icon)"><div class="tutorial-section-copy"><h2${sectionTextStyle}>([^<]*)</h2><p${sectionTextStyle}>((?:${sectionTextRun}|<a href="[^"]+">${sectionTextRun}*</a>|${sectionButtonMarkup})*)</p>${sectionButtonsPattern}</div>(.*?)</section>\s*$`)

function readTextStyle(style?: string) {
    return {
        color: style?.match(/^color:(#[a-f0-9]{6})/)?.[1],
        align: style?.match(/(?:^|;)text-align:(left|center|right)$/)?.[1] as SectionTextAlign | undefined,
    }
}

function replaceTextRange<T extends TextRange>(marks: T[], start: number, end: number, value: (mark: T) => string, replacement?: T) {
    if (start > end) return marks
    const next: T[] = []
    for (const mark of marks) {
        if (mark.start < start) next.push({ ...mark, end: Math.min(mark.end, start) })
        if (mark.end > end) next.push({ ...mark, start: Math.max(mark.start, end) })
    }
    if (replacement && start < end) next.push({ ...replacement, start, end })
    return next.sort((a, b) => a.start - b.start).reduce<T[]>((result, mark) => {
        const previous = result.at(-1)
        if (previous?.end === mark.start && value(previous) === value(mark)) previous.end = mark.end
        else result.push(mark)
        return result
    }, [])
}

function textEditBounds(before: string, after: string, caret?: number) {
    let start = 0
    let oldEnd = before.length
    let newEnd = after.length
    const previousCaret = caret === undefined ? -1 : before.length - after.length + caret
    const caretMatchesSuffix = caret !== undefined && previousCaret >= 0 && before.slice(previousCaret) === after.slice(caret)
    if (caretMatchesSuffix) {
        oldEnd = previousCaret
        newEnd = caret
    }
    while (start < Math.min(oldEnd, newEnd) && before[start] === after[start]) start++
    while (oldEnd > start && newEnd > start && before[oldEnd - 1] === after[newEnd - 1]) {
        oldEnd--
        newEnd--
    }
    return { start, oldEnd, newEnd }
}

export function remapSectionButtons(buttons: SectionButton[], before: string, after: string, caret?: number) {
    if (!buttons.length || before === after) return buttons
    const { start, oldEnd, newEnd } = textEditBounds(before, after, caret)
    return buttons.map(button => {
        const { position } = button
        if (position === undefined || position < start) return button
        return { ...button, position: newEnd + Math.max(0, position - oldEnd) }
    })
}

function remapTextRanges<T extends TextRange>(marks: T[], before: string, after: string, value: (mark: T) => string) {
    if (!marks.length || before === after) return marks
    const { start, oldEnd, newEnd } = textEditBounds(before, after)
    const delta = newEnd - oldEnd
    const inherited = marks.find(mark => mark.start < start && mark.end > start && mark.end >= oldEnd)
    const next = marks.flatMap(mark => {
        const parts: T[] = []
        if (mark.start < start) parts.push({ ...mark, end: Math.min(mark.end, start) })
        if (mark.end > oldEnd) parts.push({ ...mark, start: Math.max(mark.start, oldEnd) + delta, end: mark.end + delta })
        return parts
    })
    return replaceTextRange(next, start, newEnd, value, inherited)
}

export function paintTutorialText(marks: TutorialTextColor[], start: number, end: number, value?: string) {
    const color = validTutorialColor(value)
    return replaceTextRange(marks, start, end, mark => mark.color, color ? { start, end, color } : undefined)
}

export function remapTutorialColors(marks: TutorialTextColor[], before: string, after: string) {
    return remapTextRanges(marks, before, after, mark => mark.color)
}

export function linkTutorialText(links: TutorialTextLink[], start: number, end: number, value?: string) {
    const url = value?.trim()
    if (url && !canUseTutorialUrl(url, 'link')) return links
    return replaceTextRange(links, start, end, link => link.url, url ? { start, end, url } : undefined)
}

export function remapTutorialLinks(links: TutorialTextLink[], before: string, after: string) {
    return remapTextRanges(links, before, after, link => link.url)
}

function textRanges<T extends TextRange>(length: number, marks: T[]) {
    const segments: (TextRange & { mark?: T })[] = []
    let offset = 0
    for (const mark of marks) {
        if (offset < mark.start) segments.push({ start: offset, end: mark.start })
        segments.push({ start: mark.start, end: mark.end, mark })
        offset = mark.end
    }
    if (offset < length) segments.push({ start: offset, end: length })
    return segments
}

function tutorialDescriptionSegments(text: string, marks: TutorialTextColor[], links: TutorialTextLink[]) {
    const colors = textRanges(text.length, marks)
    let colorIndex = 0
    return textRanges(text.length, links).map(({ start, end, mark: link }) => {
        const runs = []
        while (colorIndex < colors.length) {
            const { start: colorStart, end: colorEnd, mark } = colors[colorIndex]
            if (colorStart >= end) break
            runs.push({ text: text.slice(Math.max(start, colorStart), Math.min(end, colorEnd)), color: validTutorialColor(mark?.color) })
            if (colorEnd > end) break
            colorIndex++
        }
        return { url: link && canUseTutorialUrl(link.url, 'link') ? link.url : undefined, runs }
    })
}

export function tutorialDescriptionParts(block: TutorialBlock, text = block.description ?? '') {
    const marks = block.descriptionMarks ?? []
    const links = block.descriptionLinks ?? []
    const buttons = (block.sectionButtons ?? [])
        .filter(button => button.position !== undefined && isSectionButtonReady(button))
        .map(button => ({ ...button, position: Math.min(text.length, Math.max(0, button.position ?? 0)) }))
        .sort((a, b) => a.position - b.position)
    const parts: ({ segments: ReturnType<typeof tutorialDescriptionSegments> } | { button: SectionButton })[] = []
    let cursor = 0
    function append(end: number) {
        if (end <= cursor) return
        const clip = <T extends TextRange>(ranges: T[]) => ranges
            .filter(range => range.end > cursor && range.start < end)
            .map(range => ({ ...range, start: Math.max(range.start - cursor, 0), end: Math.min(range.end, end) - cursor }))
        parts.push({ segments: tutorialDescriptionSegments(text.slice(cursor, end), clip(marks), clip(links)) })
        cursor = end
    }
    for (const button of buttons) {
        append(button.position)
        parts.push({ button })
    }
    append(text.length)
    return parts
}

function readSectionDescription(html: string) {
    let description = ''
    const marks: TutorialTextColor[] = []
    const links: TutorialTextLink[] = []
    const buttons: SectionButton[] = []

    function appendText(part: string) {
        let offset = 0
        for (const span of part.matchAll(/<span style="color:(#[a-f0-9]{6})">((?:[^<]|<br>)*)<\/span>/g)) {
            description += decodeSectionText(part.slice(offset, span.index))
            const start = description.length
            description += decodeSectionText(span[2])
            const previous = marks.at(-1)
            if (previous?.end === start && previous.color === span[1]) previous.end = description.length
            else if (description.length > start) marks.push({ start, end: description.length, color: span[1] })
            offset = span.index + span[0].length
        }
        description += decodeSectionText(part.slice(offset))
    }

    let offset = 0
    for (const anchor of html.matchAll(new RegExp(sectionLink + '|' + sectionButton, 'g'))) {
        appendText(html.slice(offset, anchor.index))
        const start = description.length
        if (anchor[3] !== undefined) {
            const button = { url: decodeSectionText(anchor[3]), text: decodeSectionText(anchor[4]), position: start }
            if (isSectionButtonReady(button)) buttons.push(button)
        } else {
            appendText(anchor[2])
            const url = decodeSectionText(anchor[1])
            if (description.length > start && canUseTutorialUrl(url, 'link')) {
                const previous = links.at(-1)
                if (previous?.end === start && previous.url === url) previous.end = description.length
                else links.push({ start, end: description.length, url })
            }
        }
        offset = anchor.index + anchor[0].length
    }
    appendText(html.slice(offset))
    return {
        description,
        descriptionMarks: marks.length ? marks : undefined,
        descriptionLinks: links.length ? links : undefined,
        buttons,
    }
}

function readSectionButtons(html?: string) {
    if (!html) return undefined
    return Array.from(html.matchAll(new RegExp(sectionButton, 'g')), match => ({
        url: decodeSectionText(match[1]),
        text: decodeSectionText(match[2])
    })).filter(isSectionButtonReady)
}

function identify(token: Token): Omit<TutorialBlock, 'separator'> {
    if (token.type === 'hr') return { kind: 'divider', text: '' }
    if (token.type === 'html') {
        const html = token.raw.replace(/<br\s*\/>/g, '<br>').replace(/(<img\b[^>]*?)\s*\/>/g, '$1>')
        if (/^<hr\s*\/?>\s*$/i.test(html)) return { kind: 'divider', text: '' }
        const media = readVideoSource(html)
        if (media && resolveVideoUrl(media.url)?.tag === media.tag) {
            return { kind: 'video', text: '', url: media.url }
        }
        const section = /^<section class="tutorial-section"><h2>([^<]*)<\/h2>(?:<p>((?:[^<]|<br>)*)<\/p>)?<\/section>\s*$/.exec(html)
        if (section) return { kind: 'section', text: decodeSectionText(section[1]), description: decodeSectionText(section[2] ?? '') }
        const layoutSection = layoutSectionPattern.exec(html)
        if (layoutSection) {
            const layout = layoutSection[1] as SectionLayout
            const media = layoutSection[7]
            const image = /^<img class="tutorial-section-media" src="([^"]+)" alt="([^"]*)" loading="lazy">$/.exec(media)
            const icon = /^<div class="tutorial-section-icon" data-icon="(download|info|check|link)" aria-hidden="true">[^<]*<\/div>$/.exec(media)
            const custom = /^<img class="tutorial-section-icon tutorial-section-custom-icon" data-icon="custom" src="([^"]+)" alt="([^"]*)" loading="lazy">$/.exec(media)
            const url = image && decodeSectionText(image[1])
            const iconUrl = custom && decodeSectionText(custom[1])
            const customIsValid = Boolean(iconUrl && canUseTutorialUrl(iconUrl, 'image'))
            if ((sectionHasImage(layout) && url && canUseTutorialUrl(url, 'image'))
                || (layout === 'text-icon' && (icon || customIsValid)) || (layout === 'text' && !media)) {
                const titleStyle = readTextStyle(layoutSection[2])
                const descriptionStyle = readTextStyle(layoutSection[4])
                const { buttons, ...description } = readSectionDescription(layoutSection[5])
                const sectionButtons = [...buttons, ...(readSectionButtons(layoutSection[6]) ?? [])]
                return {
                    kind: 'section', layout, color: titleStyle.color, text: decodeSectionText(layoutSection[3]),
                    titleAlign: titleStyle.align, descriptionColor: descriptionStyle.color, descriptionAlign: descriptionStyle.align,
                    ...description,
                    sectionButtons: sectionButtons.length ? sectionButtons : undefined,
                    url: url || undefined, mediaAlt: image ? decodeSectionText(image[2]) : undefined,
                    icon: customIsValid ? 'custom' : icon ? icon[1] as SectionIcon : undefined,
                    iconUrl: customIsValid ? iconUrl || undefined : undefined,
                    iconAlt: custom && customIsValid ? decodeSectionText(custom[2]) : undefined
                }
            }
        }
        const colored = /^<(h[1-6]|p|blockquote) class="tutorial-colored-text" style="color:(#[a-f0-9]{6})">((?:[^<]|<br>)*)<\/\1>\s*$/.exec(html)
        if (colored) {
            const tag = colored[1]
            return {
                kind: tag === 'p' ? 'text' : tag === 'blockquote' ? 'notice' : 'heading',
                color: colored[2], text: decodeSectionText(colored[3]),
                level: tag.startsWith('h') ? Number(tag[1]) : undefined
            }
        }
    }
    if (token.type === 'heading') {
        const heading = token as Tokens.Heading
        if (isPlain(heading.tokens)) return { kind: 'heading', text: plainText(heading.tokens), level: heading.depth }
    }
    if (token.type === 'blockquote') {
        const quote = token as Tokens.Blockquote
        if (quote.tokens.every(child => child.type === 'space'
            || (child.type === 'paragraph' && isPlain((child as Tokens.Paragraph).tokens)))) {
            return { kind: 'notice', text: quote.tokens.map(child => child.type === 'space' ? child.raw : plainText((child as Tokens.Paragraph).tokens)).join('') }
        }
    }
    if (token.type === 'paragraph') {
        const paragraph = token as Tokens.Paragraph
        const items = paragraph.tokens.filter(child => child.type !== 'text' || child.raw.trim())
        const last = items.at(-1)
        if (items.length === 1 && last?.type === 'image') {
            const image = last as Tokens.Image
            return { kind: image.title === '教程海报' ? 'poster' : 'image', text: image.text, url: image.href }
        }
        if (last?.type === 'link' && (items.length === 1 || isPlain(items.slice(0, -1)))) {
            const link = last as Tokens.Link
            if (isPlain(link.tokens) && (items.length === 1 || link.raw === link.href)) {
                const label = items.slice(0, -1).map(child => child.raw).join('').trim()
                return { kind: link.title === '教程按钮' ? 'button' : 'link', text: label || plainText(link.tokens), url: link.href }
            }
        }
        if (isPlain(paragraph.tokens)) return { kind: 'text', text: plainText(paragraph.tokens) }
    }
    return { kind: 'source', text: token.raw.trimEnd() }
}

export function readTutorial(source: string): TutorialDocument {
    const normalized = source.replace(/\r\n?/g, '\n')
    const newline = source.includes('\r\n') && !source.replace(/\r\n/g, '').includes('\n') ? '\r\n' : '\n'
    const tokens = marked.lexer(normalized)
    const document: TutorialDocument = { leading: '', newline, blocks: [] }

    // Marked can fold reference definitions into a separate table or normalize whitespace.
    if (tokens.map(token => token.raw).join('') !== normalized
        || normalized.replace(/\n/g, newline) !== source) {
        document.newline = '\n'
        document.blocks.push({ kind: 'source', text: source, original: source, sourceIndex: 0, separator: '' })
        return document
    }

    for (const token of tokens) {
        if (token.type === 'space') {
            const last = document.blocks.at(-1)
            if (last) last.separator += token.raw
            else document.leading += token.raw
            continue
        }
        const original = token.raw.replace(/\n+$/, '')
        document.blocks.push({
            ...identify(token),
            original,
            sourceIndex: document.blocks.length,
            separator: token.raw.slice(original.length)
        })
    }
    return document
}

export function canUseTutorialUrl(value: string, kind: 'link' | 'button' | 'image' | 'poster') {
    const url = value.trim()
    if (/[\\\u0000-\u001f\u007f]/.test(url)) return false
    if ((kind === 'image' || kind === 'poster') && /^local-image:[a-z\d-]+$/i.test(url)) return true
    if (url.startsWith('/') && !url.startsWith('//')) return true
    if ((kind === 'button' || kind === 'link') && url.startsWith('#')) return true
    if (!/^https?:\/\//i.test(url)) return false
    try {
        const parsed = new URL(url)
        return parsed.protocol === 'http:' || parsed.protocol === 'https:'
    } catch {
        return false
    }
}

type TutorialVideo = { tag: 'iframe' | 'video'; src: string; title: string }

function readVideoSource(html: string) {
    const markup = html.trim().replace(/\\(?=[<>])/g, '')
    const element = /^(?:<div\b[^<>]*>\s*)*<(iframe|video)\b([^<>]*)>\s*<\/\1>(?:\s*<\/div>)*\s*$/i.exec(markup)
    const src = element?.[2].match(/\ssrc\s*=\s*(?:"([^"]+)"|'([^']+)')/i)
    if (!element || !src) return undefined
    return {
        tag: element[1].toLowerCase(),
        url: decodeSectionText(src[1] ?? src[2]).trim().replace(/^https?\\:/i, scheme => scheme.replace('\\', '')),
    }
}

export function resolveTutorialVideo(value: string): TutorialVideo | undefined {
    const media = readVideoSource(value)
    if (!media) return resolveVideoUrl(value.trim())
    const player = resolveVideoUrl(media.url)
    return player?.tag === media.tag ? player : undefined
}

function resolveVideoUrl(input: string): TutorialVideo | undefined {
    if (!input || /[\\\u0000-\u001f\u007f]/.test(input)) return undefined
    if (input.startsWith('/') && !input.startsWith('//')) {
        if (/\.(mp4|webm)$/i.test(input.split(/[?#]/, 1)[0])) return { tag: 'video', src: input, title: '视频' }
        return undefined
    }

    let url: URL
    try {
        url = new URL(input.startsWith('//') ? 'https:' + input : input)
        if (!/^https?:$/.test(url.protocol) || url.username || url.password) return undefined
    } catch {
        return undefined
    }
    const host = url.hostname
    const [, route, pathId] = url.pathname.split('/')
    if (host === 'embed.wave.video' && /^\/[\w-]+\/?$/.test(url.pathname)) {
        return { tag: 'iframe', title: 'Wave.video 视频', src: 'https://embed.wave.video' + url.pathname + url.search + url.hash }
    }
    const youtubeHosts = ['youtube.com', 'www.youtube.com', 'm.youtube.com', 'youtu.be', 'www.youtube-nocookie.com', 'youtube-nocookie.com']
    if (youtubeHosts.includes(host)) {
        const id = host === 'youtu.be' ? route : route === 'watch' ? url.searchParams.get('v')
            : ['embed', 'shorts', 'live'].includes(route) ? pathId : undefined
        if (!id || !/^[\w-]{11}$/.test(id)) return undefined
        const playerHost = host.endsWith('youtube-nocookie.com') ? 'www.youtube-nocookie.com' : 'www.youtube.com'
        const start = url.searchParams.get('start') ?? url.searchParams.get('t')
        return {
            tag: 'iframe',
            title: 'YouTube 视频',
            src: 'https://' + playerHost + '/embed/' + id + (start && /^\d+$/.test(start) ? '?start=' + start : ''),
        }
    }
    if (['bilibili.com', 'www.bilibili.com', 'm.bilibili.com', 'player.bilibili.com'].includes(host)) {
        const id = route === 'video' ? pathId : undefined
        const bvid = id ?? url.searchParams.get('bvid')
        const aid = id?.match(/^av(\d+)$/i)?.[1] ?? url.searchParams.get('aid')
        const params = new URLSearchParams({ autoplay: '0' })
        if (bvid && /^BV[0-9a-z]{10}$/i.test(bvid)) params.set('bvid', bvid)
        else if (aid && /^\d+$/.test(aid)) params.set('aid', aid)
        else return undefined
        const part = url.searchParams.get('p') ?? url.searchParams.get('page')
        if (part && /^[1-9]\d*$/.test(part)) params.set('p', part)
        return { tag: 'iframe', title: '哔哩哔哩视频', src: 'https://player.bilibili.com/player.html?' + params }
    }
    if (/\.(mp4|webm)$/i.test(url.pathname)) return { tag: 'video', src: url.href, title: '视频' }
    return undefined
}

export function isSectionButtonReady(button: SectionButton) {
    return Boolean(button.text.trim()) && canUseTutorialUrl(button.url, 'button')
}

function formatSectionButton(button: SectionButton) {
    return '<a title="教程按钮" href="' + encodeAttribute(button.url.trim()) + '">'
        + encodeSectionText(button.text.trim().replace(/\n+/g, ' ')) + '</a>'
}

function escapeText(text: string) {
    return text.replace(/[!"#$%&'()*+,./:;<=>?@[\\\]^_\x60{|}~-]/g, '\\$&')
}

function format(block: TutorialBlock) {
    if (block.original !== undefined) return block.original
    if (block.kind === 'divider') return '---'
    if (block.kind === 'video') {
        const player = resolveTutorialVideo(block.url ?? '')
        if (!player) return block.fallback ?? ''
        const src = encodeAttribute(player.src)
        const media = player.tag === 'iframe'
            ? '<iframe src="' + src + '" title="' + player.title + '" loading="lazy" allow="autoplay; encrypted-media; picture-in-picture" allowfullscreen referrerpolicy="strict-origin-when-cross-origin"></iframe>'
            : '<video src="' + src + '" controls playsinline preload="metadata"></video>'
        return '<div class="article-video">' + media + '</div>'
    }

    const plain = block.text.trim()
    const text = escapeText(plain)
    const color = htmlTextStyle(block.color)
    if (plain && color && (block.kind === 'heading' || block.kind === 'text' || block.kind === 'notice')) {
        const tag = block.kind === 'heading' ? 'h' + (block.level ?? 2) : block.kind === 'notice' ? 'blockquote' : 'p'
        return '<' + tag + ' class="tutorial-colored-text"' + color + '>'
            + encodeSectionText(plain).replace(/\n/g, '<br>') + '</' + tag + '>'
    }
    if (block.kind === 'heading') return text ? '#'.repeat(block.level ?? 2) + ' ' + text.replace(/\n+/g, ' ') : ''
    if (block.kind === 'text') return text
    if (block.kind === 'notice') return text ? text.split('\n').map(line => '> ' + line).join('\n') : ''
    if (block.kind === 'source') return block.text
    if (block.kind === 'section') {
        if (!text) return ''
        const title = encodeSectionText(block.text.trim().replace(/\n+/g, ' '))
        const body = block.description ?? ''
        const ready = (block.sectionButtons ?? []).filter(isSectionButtonReady)
        const hasFormatting = Boolean(block.descriptionMarks?.length || block.descriptionLinks?.length
            || ready.some(button => button.position !== undefined))
        const description = tutorialDescriptionParts(block, hasFormatting ? body : body.trim()).map(part => {
            if ('button' in part) return formatSectionButton(part.button)
            return part.segments.map(({ url, runs }) => {
                const content = runs.map(run => {
                    const value = encodeSectionText(run.text).replace(/\n/g, '<br>')
                    return run.color ? '<span' + htmlTextStyle(run.color) + '>' + value + '</span>' : value
                }).join('')
                return url ? '<a href="' + encodeAttribute(url) + '">' + content + '</a>' : content
            }).join('')
        }).join('')
        const layout = block.layout ?? 'text'
        const titleStyle = htmlTextStyle(block.color, block.titleAlign)
        const descriptionStyle = htmlTextStyle(block.descriptionColor, block.descriptionAlign)
        const buttons = ready.filter(button => button.position === undefined).map(formatSectionButton).join('')
        const actions = buttons ? '<div class="' + sectionButtonGroupClass + '">' + buttons + '</div>' : ''
        if (layout === 'text' && !titleStyle && !descriptionStyle && !hasFormatting && !actions) {
            return '<section class="tutorial-section"><h2>' + title + '</h2>'
                + (description ? '<p>' + description + '</p>' : '') + '</section>'
        }

        let media = ''
        if (sectionHasImage(layout)) {
            if (!block.url || !canUseTutorialUrl(block.url, 'image')) return block.fallback ?? ''
            const url = encodeAttribute(block.url.trim())
            const alt = encodeAttribute(block.mediaAlt ?? '')
            media = '<img class="tutorial-section-media" src="' + url + '" alt="' + alt + '" loading="lazy">'
        } else if (layout === 'text-icon') {
            const icon = block.icon ?? 'info'
            if (icon === 'custom') {
                if (!block.iconUrl || !canUseTutorialUrl(block.iconUrl, 'image')) return block.fallback ?? ''
                media = '<img class="tutorial-section-icon tutorial-section-custom-icon" data-icon="custom" src="'
                    + encodeAttribute(block.iconUrl.trim()) + '" alt="' + encodeAttribute(block.iconAlt ?? '') + '" loading="lazy">'
            } else {
                media = '<div class="tutorial-section-icon" data-icon="' + icon + '" aria-hidden="true">'
                    + sectionIcons[icon].glyph + '</div>'
            }
        }

        return '<section class="tutorial-section" data-layout="' + layout + '"><div class="tutorial-section-copy"><h2'
            + titleStyle + '>' + title + '</h2><p' + descriptionStyle + '>' + description + '</p>' + actions + '</div>' + media + '</section>'
    }

    if (!block.url || !canUseTutorialUrl(block.url, block.kind)) return block.fallback ?? ''
    const url = block.url.trim().replace(/[\s()<>"]/g, char => char === '(' ? '%28' : char === ')' ? '%29' : encodeURIComponent(char))
    const label = text.replace(/\n+/g, ' ')
    if (block.kind === 'image' || block.kind === 'poster') {
        return '![' + label + '](' + url + (block.kind === 'poster' ? ' "教程海报")' : ')')
    }
    return label ? '[' + label + '](' + url + (block.kind === 'button' ? ' "教程按钮")' : ')') : block.fallback ?? ''
}

export function writeTutorial(document: TutorialDocument, mdx = false) {
    const blocks = document.blocks.map(block => {
        const body = format(block)
        if (!mdx || block.kind === 'source' || !body.startsWith('<')) return { block, body }
        return {
            block,
            body: body.replace(/<(br|hr)\s*>/gi, (_, tag: string) => '<' + tag.toLowerCase() + ' />')
                .replace(/<img\b[^>]*>/g, tag => tag.endsWith('/>') ? tag : tag.slice(0, -1) + ' />')
                .replace(/{/g, '&#123;').replace(/}/g, '&#125;')
        }
    }).filter(item => item.body)
    const content = blocks.map(({ block, body }, index) => {
        const next = blocks[index + 1]?.block
        if (!next) return body + block.separator
        const sameNeighbors = block.sourceIndex !== undefined && next.sourceIndex === block.sourceIndex + 1
        if (sameNeighbors && (block.original !== undefined && next.original !== undefined || block.separator.includes('\n\n'))) {
            return body + block.separator
        }
        return body + '\n\n'
    }).join('')
    return (document.leading + content).replace(/\n/g, document.newline)
}

export function placeTutorialBlock<T extends { id: number }>(blocks: T[], block: T, index: number): T[] {
    const next = blocks.filter(item => item.id !== block.id)
    next.splice(index, 0, block)
    return next
}
