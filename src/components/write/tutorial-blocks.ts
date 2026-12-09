import { marked, type Token, type Tokens } from 'marked'

export type TutorialBlockKind = 'heading' | 'text' | 'image' | 'link' | 'button' | 'notice' | 'section' | 'poster' | 'source'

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
}

function encodeAttribute(text: string) {
    return encodeSectionText(text).replace(/"/g, '&quot;').replace(/\n/g, ' ')
}

function decodeSectionText(text: string) {
    return text.replace(/<br>/g, '\n').replace(/&lt;/g, '<').replace(/&gt;/g, '>')
        .replace(/&quot;/g, '"').replace(/&amp;/g, '&')
}

export function sectionHasImage(layout?: SectionLayout) {
    return layout === 'text-image' || layout === 'image-text'
}

export function validTutorialColor(value?: string) {
    return value && /^#[a-f\d]{6}$/i.test(value) ? value.toLowerCase() : undefined
}

function htmlColor(value?: string) {
    const color = validTutorialColor(value)
    return color ? ' style="color:' + color + '"' : ''
}

function identify(token: Token): Pick<TutorialBlock, 'kind' | 'text' | 'url' | 'level' | 'description' | 'layout' | 'icon' | 'iconUrl' | 'iconAlt' | 'mediaAlt' | 'color' | 'descriptionColor'> {
    if (token.type === 'html') {
        const section = /^<section class="tutorial-section"><h2>([^<]*)<\/h2>(?:<p>((?:[^<]|<br>)*)<\/p>)?<\/section>\s*$/.exec(token.raw)
        if (section) return { kind: 'section', text: decodeSectionText(section[1]), description: decodeSectionText(section[2] ?? '') }
        const layoutSection = /^<section class="tutorial-section" data-layout="(text|text-image|image-text|text-icon)"><div class="tutorial-section-copy"><h2(?: style="color:(#[a-f0-9]{6})")?>([^<]*)<\/h2><p(?: style="color:(#[a-f0-9]{6})")?>((?:[^<]|<br>)*)<\/p><\/div>(.*?)<\/section>\s*$/.exec(token.raw)
        if (layoutSection) {
            const layout = layoutSection[1] as SectionLayout
            const media = layoutSection[6]
            const image = /^<img class="tutorial-section-media" src="([^"]+)" alt="([^"]*)" loading="lazy">$/.exec(media)
            const icon = /^<div class="tutorial-section-icon" data-icon="(download|info|check|link)" aria-hidden="true">[^<]*<\/div>$/.exec(media)
            const custom = /^<img class="tutorial-section-icon tutorial-section-custom-icon" data-icon="custom" src="([^"]+)" alt="([^"]*)" loading="lazy">$/.exec(media)
            const url = image && decodeSectionText(image[1])
            const iconUrl = custom && decodeSectionText(custom[1])
            const customIsValid = Boolean(iconUrl && canUseTutorialUrl(iconUrl, 'image'))
            if ((sectionHasImage(layout) && url && canUseTutorialUrl(url, 'image'))
                || (layout === 'text-icon' && (icon || customIsValid)) || (layout === 'text' && !media)) {
                return {
                    kind: 'section', layout, color: layoutSection[2], text: decodeSectionText(layoutSection[3]),
                    descriptionColor: layoutSection[4], description: decodeSectionText(layoutSection[5]),
                    url: url || undefined, mediaAlt: image ? decodeSectionText(image[2]) : undefined,
                    icon: customIsValid ? 'custom' : icon ? icon[1] as SectionIcon : undefined,
                    iconUrl: customIsValid ? iconUrl || undefined : undefined,
                    iconAlt: custom && customIsValid ? decodeSectionText(custom[2]) : undefined
                }
            }
        }
        const colored = /^<(h[1-6]|p|blockquote) class="tutorial-colored-text" style="color:(#[a-f0-9]{6})">((?:[^<]|<br>)*)<\/\1>\s*$/.exec(token.raw)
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

function escapeText(text: string) {
    return text.replace(/[!"#$%&'()*+,./:;<=>?@[\\\]^_\x60{|}~-]/g, '\\$&')
}

function format(block: TutorialBlock) {
    if (block.original !== undefined) return block.original

    const plain = block.text.trim()
    const text = escapeText(plain)
    const color = htmlColor(block.color)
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
        const description = encodeSectionText(block.description?.trim() ?? '').replace(/\n/g, '<br>')
        const layout = block.layout ?? 'text'
        const descriptionColor = htmlColor(block.descriptionColor)
        if (layout === 'text' && !color && !descriptionColor) {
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
            + color + '>' + title + '</h2><p' + descriptionColor + '>' + description + '</p></div>' + media + '</section>'
    }

    if (!block.url || !canUseTutorialUrl(block.url, block.kind)) return block.fallback ?? ''
    const url = block.url.trim().replace(/[\s()<>"]/g, char => char === '(' ? '%28' : char === ')' ? '%29' : encodeURIComponent(char))
    const label = text.replace(/\n+/g, ' ')
    if (block.kind === 'image' || block.kind === 'poster') {
        return '![' + label + '](' + url + (block.kind === 'poster' ? ' "教程海报")' : ')')
    }
    return label ? '[' + label + '](' + url + (block.kind === 'button' ? ' "教程按钮")' : ')') : block.fallback ?? ''
}

export function writeTutorial(document: TutorialDocument) {
    const blocks = document.blocks.map(block => ({ block, body: format(block) })).filter(item => item.body)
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
