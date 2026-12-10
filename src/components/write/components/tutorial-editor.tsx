import { Fragment, useEffect, useLayoutEffect, useRef, useState, type ElementType, type ReactNode } from 'react'
import ReactMarkdown from 'react-markdown'
import remarkGfm from 'remark-gfm'
import { ArrowDown, ArrowUp, ImagePlus, LayoutTemplate, Link2, MessageSquare, Minus, Pencil, Text, Trash2, Type, Video } from 'lucide-react'
import {
    canUseTutorialUrl, isSectionButtonReady, linkTutorialText, paintTutorialText, placeTutorialBlock, readTutorial, remapTutorialColors,
    remapSectionButtons, remapTutorialLinks, resolveTutorialVideo, sectionButtonGroupClass, sectionHasImage, sectionIcons, sectionLayouts,
    tutorialDescriptionParts,
    validTutorialColor, writeTutorial,
    type SectionButton, type SectionIcon, type SectionLayout, type SectionTextAlign, type TutorialBlock, type TutorialBlockKind
} from '../tutorial-blocks'
import { useWriteStore } from '../stores/write-store'

const labels: Record<TutorialBlockKind, string> = {
    heading: '标题', text: '正文', image: '图片', link: '超链接',
    button: '按钮', notice: '提示框', section: '板块', poster: '海报', divider: '分隔线', video: '视频', source: '原有内容'
}

const tools = [
    ['heading', Type], ['text', Text], ['image', ImagePlus], ['link', Link2],
    ['section', LayoutTemplate], ['poster', ImagePlus], ['button', Link2], ['notice', MessageSquare], ['divider', Minus], ['video', Video],
] as const

const layoutChoices = Object.keys(sectionLayouts) as SectionLayout[]
const iconChoices = Object.keys(sectionIcons) as (keyof typeof sectionIcons)[]

const headingTags = ['h1', 'h2', 'h3', 'h4', 'h5', 'h6'] as const

type CanvasBlock = TutorialBlock & { id: number }
type ItemDraft = { block: CanvasBlock; index: number }
type MediaKind = 'image' | 'poster' | 'link' | 'button'

function mediaKind(kind: TutorialBlockKind): MediaKind | undefined {
    if (kind === 'image' || kind === 'poster' || kind === 'link' || kind === 'button') return kind
}

function isImage(kind?: MediaKind) {
    return kind === 'image' || kind === 'poster'
}

function Editable({ as: Tag = 'div', value, label, editable = false, multiline = false, className = '', color, align, onChange }: {
    as?: ElementType
    value: string
    label: string
    editable?: boolean
    multiline?: boolean
    className?: string
    color?: string
    align?: SectionTextAlign
    onChange: (value: string) => void
}) {
    const ref = useRef<HTMLElement>(null)
    const style = { color: validTutorialColor(color), textAlign: align }

    useLayoutEffect(() => {
        const element = ref.current
        if (element && element !== document.activeElement && element.innerText !== value) {
            element.textContent = value
        }
    }, [value, editable])

    if (!editable) return <Tag className={'tutorial-editable ' + className} style={style}>{value}</Tag>

    return (
        <Tag ref={ref} role="textbox" aria-label={label} aria-multiline={multiline}
            contentEditable="plaintext-only" data-placeholder={label}
            className={'tutorial-editable ' + className}
            style={style}
            onInput={(event: React.FormEvent<HTMLElement>) => onChange(event.currentTarget.innerText)}
            onKeyDown={(event: React.KeyboardEvent<HTMLElement>) => {
                if (!multiline && event.key === 'Enter' && !event.nativeEvent.isComposing) {
                    event.preventDefault()
                    event.currentTarget.blur()
                }
            }}
            onBlur={(event: React.FocusEvent<HTMLElement>) => {
                if (event.currentTarget.innerText !== value) onChange(event.currentTarget.innerText)
            }}
        />
    )
}

function ColorPicker({ label, value, onChange }: {
    label: string
    value?: string
    onChange: (value?: string) => void
}) {
    return (
        <div className="flex flex-wrap items-center gap-2">
            <label className="flex min-h-9 items-center gap-2 text-sm">
                {label}
                <input type="color" className="size-8 cursor-pointer rounded border border-base-300 bg-base-100 p-0.5"
                    value={validTutorialColor(value) ?? '#373e4e'} onChange={event => onChange(event.target.value)} />
            </label>
            {value && <button type="button" className="btn btn-xs btn-ghost" aria-label={'重置' + label}
                onClick={() => onChange(undefined)}>恢复默认</button>}
        </div>
    )
}

type SectionDescriptionFields = Partial<Pick<TutorialBlock, 'description' | 'descriptionMarks' | 'descriptionLinks' | 'sectionButtons'>>

function AlignmentPicker({ label, value, onChange }: {
    label: string
    value?: SectionTextAlign
    onChange: (value: SectionTextAlign) => void
}) {
    return (
        <label className="grid gap-1 text-sm">
            {label}
            <select aria-label={label} className="select select-bordered select-sm" value={value ?? 'left'}
                onChange={event => onChange(event.target.value as SectionTextAlign)}>
                <option value="left">靠左</option>
                <option value="center">居中</option>
                <option value="right">靠右</option>
            </select>
        </label>
    )
}

function SectionButtonLink({ button }: { button: SectionButton }) {
    return <a title="教程按钮" href={button.url.trim()} target="_blank" rel="noreferrer">{button.text.trim()}</a>
}

function SectionDescriptionText({ block }: { block: TutorialBlock }) {
    return (
        <p className="tutorial-editable" style={{ color: validTutorialColor(block.descriptionColor), textAlign: block.descriptionAlign }}>
            {tutorialDescriptionParts(block).map((part, index) => {
                if ('button' in part) return <SectionButtonLink key={index} button={part.button} />
                return <Fragment key={index}>
                    {part.segments.map(({ url, runs }, segment) => {
                        const content = runs.map(({ text, color }, run) => color ? <span key={run} style={{ color }}>{text}</span> : text)
                        return url
                            ? <a key={segment} className="link" href={url} target="_blank" rel="noreferrer">{content}</a>
                            : <Fragment key={segment}>{content}</Fragment>
                    })}
                </Fragment>
            })}
        </p>
    )
}

function SectionDescriptionEditor({ block, onChange }: {
    block: TutorialBlock
    onChange: (fields: SectionDescriptionFields) => void
}) {
    const [selection, setSelection] = useState({ start: 0, end: 0 })
    const [color, setColor] = useState('#b91c1c')
    const [linkInput, setLinkInput] = useState<string | null>(null)
    const content = useRef<HTMLTextAreaElement>(null)
    const description = block.description ?? ''
    const marks = block.descriptionMarks ?? []
    const links = block.descriptionLinks ?? []
    const buttons = block.sectionButtons ?? []
    const hasSelection = selection.start < selection.end
    const selectedLink = hasSelection ? links.find(link => link.start <= selection.start && link.end >= selection.end) : undefined
    const overlapsLink = hasSelection && links.some(link => link.start < selection.end && link.end > selection.start)
    const validLink = linkInput !== null && canUseTutorialUrl(linkInput, 'link')

    function captureSelection(field: HTMLTextAreaElement) {
        const { selectionStart: start, selectionEnd: end } = field
        if (selection.start === start && selection.end === end) return
        setSelection({ start, end })
        setLinkInput(null)
    }

    function paint(value?: string) {
        if (!hasSelection) return
        onChange({ descriptionMarks: paintTutorialText(marks, selection.start, selection.end, value) })
    }

    function applyLink(value?: string) {
        if (!hasSelection) return
        onChange({ descriptionLinks: linkTutorialText(links, selection.start, selection.end, value) })
        setLinkInput(null)
    }

    return (
        <div className="space-y-2">
            <textarea ref={content} aria-label="板块内容" placeholder="板块内容" value={description} rows={3}
                className="textarea textarea-bordered w-full resize-y"
                style={{ textAlign: block.descriptionAlign }}
                onSelect={event => captureSelection(event.currentTarget)}
                onChange={event => {
                    const field = event.currentTarget
                    captureSelection(field)
                    onChange({
                        description: field.value,
                        descriptionMarks: remapTutorialColors(marks, description, field.value),
                        descriptionLinks: remapTutorialLinks(links, description, field.value),
                        sectionButtons: remapSectionButtons(buttons, description, field.value, field.selectionEnd),
                    })
                }} />
            <div className="flex flex-wrap items-center gap-2">
                <label className="flex min-h-9 items-center gap-2 text-sm">
                    选中文字颜色
                    <input type="color" value={color} onChange={event => setColor(event.target.value)}
                        className="size-8 cursor-pointer rounded border border-base-300 bg-base-100 p-0.5" />
                </label>
                <button type="button" className="btn btn-xs" disabled={!hasSelection} onClick={() => paint(color)}>应用颜色</button>
                <button type="button" className="btn btn-xs btn-ghost" disabled={!hasSelection} onClick={() => paint()}>清除局部颜色</button>
            </div>
            <div className="flex flex-wrap items-center gap-2">
                <button type="button" className="btn btn-xs gap-1" disabled={!hasSelection}
                    onClick={() => setLinkInput(selectedLink?.url ?? '')}>
                    <Link2 aria-hidden="true" className="size-3.5" />{selectedLink ? '编辑链接' : '添加链接'}
                </button>
                {overlapsLink && <button type="button" className="btn btn-xs btn-ghost" onClick={() => applyLink()}>移除链接</button>}
                <button type="button" className="btn btn-xs gap-1" onClick={() => onChange({
                    sectionButtons: [...buttons, { text: '', url: '', position: content.current?.selectionEnd ?? description.length }],
                })}>
                    在光标处插入按钮
                </button>
            </div>
            {linkInput !== null && <div className="flex flex-wrap items-end gap-2">
                <label className="grid min-w-0 flex-1 basis-48 gap-1 text-sm">
                    链接网址
                    <input type="text" inputMode="url" className="input input-bordered input-sm w-full" placeholder="https://…"
                        value={linkInput} onChange={event => setLinkInput(event.target.value)} />
                </label>
                <button type="button" className="btn btn-sm" disabled={!validLink}
                    onClick={() => applyLink(linkInput)}>应用链接</button>
                <button type="button" className="btn btn-sm btn-ghost" onClick={() => setLinkInput(null)}>取消链接编辑</button>
                {linkInput.trim() && !validLink && <p className="w-full text-xs text-error">请输入有效网址，例如 https://example.com。</p>}
            </div>}
            <p className="text-xs opacity-75">
                {hasSelection ? '已选中：' + description.slice(selection.start, selection.end) : '在板块内容中选中文字后，可以改色或添加链接。'}
            </p>
            {(marks.length > 0 || links.length > 0 || buttons.some(button => button.position !== undefined && isSectionButtonReady(button))) &&
                <div className="rounded border border-base-300 px-2 py-1" aria-label="文字预览">
                <SectionDescriptionText block={block} />
            </div>}
        </div>
    )
}

function SectionButtons({ buttons = [], onChange }: {
    buttons?: SectionButton[]
    onChange?: (buttons: SectionButton[]) => void
}) {
    const ready = buttons.filter(button => button.position === undefined && isSectionButtonReady(button))

    function update(index: number, fields: Partial<SectionButton>) {
        onChange?.(buttons.map((button, i) => i === index ? { ...button, ...fields } : button))
    }

    return (
        <>
            {ready.length > 0 && <div className={'prose ' + sectionButtonGroupClass}>
                {ready.map((button, index) => <SectionButtonLink key={index} button={button} />)}
            </div>}
            {onChange && <div className="mt-3 space-y-2">
                {buttons.map((button, index) => (
                    <fieldset key={index} aria-label={'板块按钮 ' + (index + 1)}
                        className="grid min-w-0 gap-2 rounded-lg border border-base-300 bg-base-100 p-2">
                        <label className="grid gap-1 text-sm">
                            按钮文字
                            <input className="input input-bordered input-sm w-full" value={button.text} placeholder="例如：查看教程"
                                onChange={event => update(index, { text: event.target.value })} />
                        </label>
                        <label className="grid gap-1 text-sm">
                            按钮网址
                            <input className="input input-bordered input-sm w-full" inputMode="url" value={button.url} placeholder="https://…"
                                onChange={event => update(index, { url: event.target.value })} />
                        </label>
                        {button.url.trim() && !canUseTutorialUrl(button.url, 'button') &&
                            <p className="text-xs text-error">请输入有效网址，例如 https://example.com。</p>}
                        <button type="button" className="btn btn-xs btn-ghost justify-self-start"
                            aria-label={'移除板块按钮 ' + (index + 1)} onClick={() => onChange(buttons.filter((_, i) => i !== index))}>移除按钮</button>
                    </fieldset>
                ))}
                <button type="button" className="btn btn-sm btn-outline gap-1"
                    onClick={() => onChange([...buttons, { text: '', url: '' }])}>
                    <Link2 aria-hidden="true" className="size-4" />添加板块按钮
                </button>
            </div>}
        </>
    )
}

export function TutorialEditor({
    previewOnly = false, onSave, saving = false, saveLabel = '保存网页', requireTitleToSave = true, publishedSlug, settings,
}: {
    previewOnly?: boolean
    onSave?: () => void
    saving?: boolean
    saveLabel?: string
    requireTitleToSave?: boolean
    publishedSlug?: string
    settings?: ReactNode
}) {
    const { form, updateForm, images, cover, addFiles } = useWriteStore()
    const [tutorial] = useState(() => readTutorial(form.md))
    const [blocks, setBlocks] = useState<CanvasBlock[]>(() => tutorial.blocks.map((block, id) => ({ ...block, id })))
    const nextId = useRef(blocks.length)
    const focusRequest = useRef<{ id: string; editing: boolean } | null>(null)
    const [draft, setDraft] = useState<ItemDraft | null>(null)
    const [titleDraft, setTitleDraft] = useState<string | null>(null)
    const [lastSavedId, setLastSavedId] = useState<number | null>(null)
    const [itemSaved, setItemSaved] = useState(false)
    const [choosingLayout, setChoosingLayout] = useState(false)
    const [uploading, setUploading] = useState(false)
    const [uploadError, setUploadError] = useState('')
    const coverUrl = cover?.type === 'file' ? cover.previewUrl : cover?.url

    const editing = draft !== null || titleDraft !== null
    const visibleBlocks = draft ? placeTutorialBlock(blocks, draft.block, draft.index) : blocks

    useEffect(() => {
        const request = focusRequest.current
        if (!request) return
        focusRequest.current = null
        const item = document.getElementById(request.id)
        if (!item) return

        if (request.editing) item.scrollIntoView({ block: 'nearest' })
        const selector = request.editing ? '[contenteditable="plaintext-only"], textarea, input, select, [data-item-save]' : '[data-item-edit]'
        item.querySelector<HTMLElement>(selector)?.focus({ preventScroll: true })
    }, [draft, titleDraft, blocks])

    function sync(next: CanvasBlock[]) {
        setBlocks(next)
        updateForm({ md: writeTutorial({ ...tutorial, blocks: next }, form.fileFormat === 'mdx') })
    }

    function editBlock(block: CanvasBlock, index: number) {
        if (editing || saving) return
        focusRequest.current = { id: 'tutorial-block-' + block.id, editing: true }
        setUploadError('')
        setItemSaved(false)
        setDraft({ block, index })
    }

    function add(kind: typeof tools[number][0], layout?: SectionLayout) {
        if (editing || saving) return
        const id = nextId.current++
        const previous = blocks.findIndex(block => block.id === lastSavedId)
        editBlock({ id, kind, text: '', layout, separator: '' }, previous < 0 ? blocks.length : previous + 1)
        setChoosingLayout(false)
    }

    function change(id: number, fields: Partial<Pick<TutorialBlock, 'text' | 'url' | 'layout' | 'icon' | 'iconUrl' | 'iconAlt' | 'mediaAlt'
        | 'color' | 'descriptionColor' | 'titleAlign' | 'descriptionAlign'> & SectionDescriptionFields>) {
        setDraft(current => current?.block.id === id
            ? { ...current, block: { ...current.block, ...fields, fallback: current.block.fallback ?? current.block.original, original: undefined } }
            : current)
    }

    function move(offset: number) {
        setDraft(current => {
            if (!current) return null
            const index = current.index + offset
            return index >= 0 && index < visibleBlocks.length ? { ...current, index } : current
        })
    }

    function closeBlock(id: number) {
        focusRequest.current = { id: 'tutorial-block-' + id, editing: false }
        setDraft(null)
    }

    function saveBlock() {
        if (!draft || uploading || incomplete(draft.block)) return
        sync(placeTutorialBlock(blocks, draft.block, draft.index))
        setLastSavedId(draft.block.id)
        setItemSaved(true)
        closeBlock(draft.block.id)
    }

    function editTitle() {
        if (editing || saving) return
        focusRequest.current = { id: 'tutorial-page-title', editing: true }
        setItemSaved(false)
        setTitleDraft(form.title)
    }

    function closeTitle(commit: boolean) {
        if (commit && titleDraft?.trim()) {
            updateForm({ title: titleDraft.trim() })
            setItemSaved(true)
        }
        focusRequest.current = { id: 'tutorial-page-title', editing: false }
        setTitleDraft(null)
    }

    function imageSource(url?: string) {
        if (!url?.startsWith('local-image:')) return url
        const image = images.find(item => item.type === 'file' && url === 'local-image:' + item.id)
        return image?.type === 'file' ? image.previewUrl : undefined
    }

    async function upload(id: number, file?: File, field: 'url' | 'iconUrl' = 'url') {
        if (!file || uploading) return
        setUploading(true)
        setUploadError('')
        try {
            const [image] = await addFiles([file])
            if (!image) {
                setUploadError('请选择有效的图片文件。')
                return
            }
            change(id, { [field]: image.type === 'file' ? 'local-image:' + image.id : image.url })
        } catch {
            setUploadError('图片读取失败，请重试。')
        } finally {
            setUploading(false)
        }
    }

    function incomplete(block: CanvasBlock) {
        if (block.original !== undefined || block.kind === 'divider') return false
        if (block.kind === 'video') return !resolveTutorialVideo(block.url ?? '')
        if (block.kind === 'section') {
            return !block.text.trim()
                || Boolean(block.sectionButtons?.some(button => !isSectionButtonReady(button)))
                || (sectionHasImage(block.layout) && !canUseTutorialUrl(block.url ?? '', 'image'))
                || (block.layout === 'text-icon' && block.icon === 'custom' && !canUseTutorialUrl(block.iconUrl ?? '', 'image'))
        }
        const kind = mediaKind(block.kind)
        if (kind) return !block.url || !canUseTutorialUrl(block.url, kind) || (!isImage(kind) && !block.text.trim())
        return block.kind !== 'text' && !block.text.trim()
    }

    return (
        <div className="mx-auto mt-20 w-full max-w-5xl min-w-0 px-3 pb-12 sm:px-6">
            <div className="sticky top-[4.5rem] z-20 mb-4 rounded-2xl border border-base-300 bg-base-100/95 p-3 shadow-md backdrop-blur-xl">
                <div className="flex flex-wrap items-center justify-between gap-2">
                    <span className="text-sm font-semibold">网页编辑</span>
                    {previewOnly
                        ? <span className="text-sm text-base-content/70">本地预览 · 不会发布</span>
                        : <div className="flex items-center gap-2">
                            {publishedSlug && <a className="btn btn-ghost btn-sm" href={'/blog/' + publishedSlug}>查看已发布页面</a>}
                            <button type="button" className="btn btn-primary btn-sm"
                                disabled={saving || uploading || editing || (requireTitleToSave && !form.title.trim())}
                                onClick={onSave}>{saving ? '正在保存…' : saveLabel}</button>
                        </div>}
                </div>
                <div className="mt-2 flex flex-wrap gap-1.5" role="group" aria-label="添加网页元素">
                    {tools.map(([kind, Icon]) => (
                        <button key={kind} type="button" className="btn btn-sm btn-outline gap-1.5"
                            disabled={editing || saving}
                            aria-expanded={kind === 'section' ? choosingLayout : undefined}
                            aria-controls={kind === 'section' ? 'tutorial-layout-picker' : undefined}
                            onClick={() => kind === 'section' ? setChoosingLayout(!choosingLayout) : add(kind)}>
                            <Icon aria-hidden="true" className="size-4" />添加{labels[kind]}
                        </button>
                    ))}
                </div>
                {choosingLayout && (
                    <div id="tutorial-layout-picker" className="mt-3 grid grid-cols-2 gap-2 sm:grid-cols-4" aria-label="选择板块布局" role="group">
                        {layoutChoices.map(layout => (
                            <button key={layout} type="button"
                                className="rounded-xl border border-base-300 bg-base-200/50 p-2 text-sm font-medium hover:border-primary focus-visible:outline focus-visible:outline-2 focus-visible:outline-primary"
                                onClick={() => add('section', layout)}>
                                <span className={'tutorial-layout-thumbnail tutorial-layout-' + layout} aria-hidden="true">
                                    <span className="tutorial-layout-lines"><i /><i /><i /></span>
                                    {layout !== 'text' && <span className="tutorial-layout-media">{layout === 'text-icon' ? 'ⓘ' : '▧'}</span>}
                                </span>
                                {sectionLayouts[layout]}
                            </button>
                        ))}
                    </div>
                )}
                {editing && <p className="mt-2 text-sm" role="status">请先保存或取消当前项目，再编辑其他项目。</p>}
                {!editing && itemSaved && <p className="mt-2 text-sm" role="status">已保存到当前画布。</p>}
            </div>

            {settings && <fieldset className="mb-4 min-w-0" disabled={editing || saving}>{settings}</fieldset>}
            <article className="overflow-hidden rounded-3xl border border-base-300 bg-base-100 shadow-sm" aria-label="可编辑网页预览">
                <div id="tutorial-page-title" className="tutorial-item relative flex min-h-36 flex-col justify-end bg-base-200 p-5 pt-12 sm:min-h-52 sm:p-8 sm:pt-14">
                    {coverUrl && <img src={coverUrl} alt="" className="absolute inset-0 h-full w-full object-cover" />}
                    {titleDraft === null && <button type="button" className="tutorial-item-edit btn btn-sm bg-base-100" data-item-edit
                        aria-label="编辑网页标题" disabled={editing || saving} onClick={editTitle}><Pencil aria-hidden="true" className="size-4" />编辑</button>}
                    <Editable as="h1" label="网页标题" value={titleDraft ?? (form.title || '未命名文章')} editable={titleDraft !== null}
                        className={'relative w-fit max-w-full font-bold text-2xl sm:text-4xl' + (coverUrl ? ' rounded-xl bg-black/65 px-4 py-2 text-white' : '')}
                        onChange={setTitleDraft} />
                    {titleDraft !== null && <div className="relative mt-2 flex gap-2">
                        <button type="button" className="btn btn-primary btn-sm" data-item-save disabled={!titleDraft.trim()}
                            onClick={() => closeTitle(true)}>保存</button>
                        <button type="button" className="btn btn-sm" onClick={() => closeTitle(false)}>取消</button>
                    </div>}
                </div>
                <div className="space-y-1 px-3 py-5 sm:px-8 sm:py-8">
                    {visibleBlocks.map((block, index) => {
                        const layout = block.kind === 'section' ? (block.layout ?? 'text') : undefined
                        const kind = sectionHasImage(layout) ? 'image' : mediaKind(block.kind)
                        const colorable = block.kind === 'heading' || block.kind === 'text' || block.kind === 'notice' || block.kind === 'section'
                        const validUrl = Boolean(kind && block.url && canUseTutorialUrl(block.url, kind))
                        const video = block.kind === 'video' ? resolveTutorialVideo(block.url ?? '') : undefined
                        const imageSrc = imageSource(block.url)
                        const icon = block.icon ?? 'info'
                        const isCustomIcon = layout === 'text-icon' && icon === 'custom'
                        const customIconSrc = isCustomIcon && canUseTutorialUrl(block.iconUrl ?? '', 'image')
                            ? imageSource(block.iconUrl) : undefined
                        const selected = block.id === draft?.block.id
                        const changeText = (text: string) => change(block.id, { text })
                        const blockLabel = labels[block.kind] + ' ' + (index + 1)
                        const image = (
                            <div className={'block w-full rounded-xl text-left' + (layout ? ' tutorial-section-media' : '')}>
                                {validUrl && imageSrc
                                    ? <img src={imageSrc} alt={layout ? (block.mediaAlt ?? '') : block.text}
                                        className={'max-h-[460px] rounded-xl ' + (layout || kind === 'poster' ? 'w-full object-cover' : 'mx-auto max-w-full object-contain')} />
                                    : <span className="flex min-h-24 items-center justify-center rounded-xl border border-dashed border-base-300 text-sm">
                                        选择或上传{kind === 'poster' ? '海报' : '图片'}
                                    </span>}
                            </div>
                        )

                        return (
                            <section key={block.id} id={'tutorial-block-' + block.id} aria-label={blockLabel}
                                className={'tutorial-item scroll-mt-56 rounded-xl border px-3 py-2 ' + (selected ? 'border-primary/50 bg-primary/5' : 'border-transparent hover:border-base-300')}>
                                {!selected && <button type="button" className="tutorial-item-edit btn btn-xs bg-base-100" data-item-edit
                                    aria-label={'编辑' + blockLabel} disabled={editing || saving} onClick={() => editBlock(block, index)}>
                                    <Pencil aria-hidden="true" className="size-3.5" />编辑
                                </button>}
                                {selected && <div className="mb-2 flex flex-wrap items-center justify-between gap-1">
                                    <span className="text-xs font-semibold text-base-content/70">{labels[block.kind]}</span>
                                    <div className="flex items-center gap-1">
                                        <button type="button" className="btn btn-xs btn-ghost" disabled={index === 0} aria-label={'上移' + blockLabel}
                                            onClick={() => move(-1)}><ArrowUp aria-hidden="true" className="size-4" /></button>
                                        <button type="button" className="btn btn-xs btn-ghost" disabled={index === visibleBlocks.length - 1} aria-label={'下移' + blockLabel}
                                            onClick={() => move(1)}><ArrowDown aria-hidden="true" className="size-4" /></button>
                                        <button type="button" className="btn btn-xs btn-ghost text-error" aria-label={'删除' + blockLabel}
                                            disabled={uploading} onClick={() => {
                                                sync(blocks.filter(item => item.id !== block.id))
                                                closeBlock(block.id)
                                            }}><Trash2 aria-hidden="true" className="size-4" /></button>
                                    </div>
                                </div>}

                                {block.kind === 'heading' && <Editable as={headingTags[(block.level ?? 2) - 1] ?? 'h2'} label="标题" value={block.text} editable={selected}
                                    className="text-xl font-bold sm:text-2xl" color={block.color} onChange={changeText} />}
                                {block.kind === 'text' && <Editable as="p" label="正文" value={block.text} editable={selected} multiline color={block.color} onChange={changeText} />}
                                {block.kind === 'divider' && <hr className="my-4 border-base-content/25" />}
                                {block.kind === 'video' && <>
                                    {selected && <label className="grid gap-1 text-sm">
                                        视频链接或嵌入代码
                                        <textarea className="textarea textarea-bordered w-full resize-y" rows={3}
                                            value={block.url ?? ''} placeholder="粘贴 Wave.video、YouTube、哔哩哔哩的链接或嵌入代码"
                                            onChange={event => change(block.id, { url: event.target.value })} />
                                    </label>}
                                    {selected && block.url?.trim() && !video && <p className="mt-2 text-sm text-error">
                                        请粘贴支持的视频网址或嵌入代码，也支持 MP4 / WebM 直链。
                                    </p>}
                                    {video && <div className="article-video">
                                        {video.tag === 'iframe'
                                            ? <iframe title={video.title} src={video.src} allow="autoplay; encrypted-media; picture-in-picture"
                                                allowFullScreen referrerPolicy="strict-origin-when-cross-origin" />
                                            : <video aria-label={video.title} src={video.src} controls playsInline preload="metadata" />}
                                    </div>}
                                </>}
                                {block.kind === 'notice' && <div className="rounded-xl border-l-4 border-warning bg-warning/10 px-3 py-2">
                                    <Editable as="p" label="提示内容" value={block.text} editable={selected} multiline color={block.color} onChange={changeText} />
                                </div>}
                                {layout && <div className="tutorial-section" data-layout={layout}>
                                    <div className="tutorial-section-copy">
                                        <Editable as="h2" label="板块标题" value={block.text} editable={selected}
                                            className="text-xl font-bold" color={block.color} align={block.titleAlign} onChange={changeText} />
                                        {selected
                                            ? <SectionDescriptionEditor block={block} onChange={fields => change(block.id, fields)} />
                                            : <SectionDescriptionText block={block} />}
                                        <SectionButtons buttons={block.sectionButtons}
                                            onChange={selected ? sectionButtons => change(block.id, { sectionButtons }) : undefined} />
                                    </div>
                                    {sectionHasImage(layout) && image}
                                    {layout === 'text-icon' && (icon === 'custom'
                                        ? (customIconSrc
                                            ? <img src={customIconSrc} alt={block.iconAlt ?? ''} className="tutorial-section-icon tutorial-section-custom-icon" />
                                            : <span className="tutorial-section-icon text-sm">上传图标</span>)
                                        : <div className="tutorial-section-icon" aria-hidden="true">{sectionIcons[icon].glyph}</div>)}
                                </div>}
                                {block.kind === 'source' && (selected
                                    ? <textarea aria-label="原有内容" className="textarea textarea-bordered w-full resize-y font-mono"
                                        rows={6} value={block.text} onChange={event => changeText(event.target.value)} />
                                    : <div className="prose max-w-none"><ReactMarkdown remarkPlugins={[remarkGfm]} skipHtml>{block.text}</ReactMarkdown></div>)}
                                {!layout && kind && isImage(kind) && image}
                                {kind && !isImage(kind) && <Editable as="span" label={kind === 'button' ? '按钮文字' : '链接文字'} value={block.text} editable={selected}
                                    className={kind === 'button' ? 'inline-flex rounded-lg bg-primary px-4 py-2 font-semibold text-primary-content' : 'font-semibold text-primary underline'}
                                    onChange={changeText} />}
                                {selected && (kind || colorable) && <div className="mt-2 grid gap-2 rounded-xl border border-base-300 bg-base-100 p-3">
                                    {layout && <label className="grid gap-1 text-sm">
                                        板块布局
                                        <select className="select select-bordered select-sm w-full" value={layout}
                                            onChange={event => change(block.id, { layout: event.target.value as SectionLayout })}>
                                            {layoutChoices.map(choice => <option key={choice} value={choice}>{sectionLayouts[choice]}</option>)}
                                        </select>
                                    </label>}
                                    {layout === 'text-icon' && <label className="grid gap-1 text-sm">
                                        板块图标
                                        <select className="select select-bordered select-sm w-full" value={block.icon ?? 'info'}
                                            onChange={event => change(block.id, { icon: event.target.value as SectionIcon })}>
                                            {iconChoices.map(icon => <option key={icon} value={icon}>{sectionIcons[icon].label}</option>)}
                                            <option value="custom">自定义图标</option>
                                        </select>
                                    </label>}
                                    {isCustomIcon && <>
                                        <label className="grid gap-1 text-sm">
                                            图标网址
                                            <input className="input input-bordered input-sm w-full" value={block.iconUrl ?? ''} placeholder="https://…"
                                                onChange={event => change(block.id, { iconUrl: event.target.value })} />
                                        </label>
                                        <label className="grid gap-1 text-sm">
                                            图标说明（可选）
                                            <input className="input input-bordered input-sm w-full" value={block.iconAlt ?? ''}
                                                onChange={event => change(block.id, { iconAlt: event.target.value })} />
                                        </label>
                                        <label className="grid gap-1 text-sm">
                                            上传图标
                                            <input type="file" accept="image/*" className="file-input file-input-bordered file-input-sm w-full"
                                                disabled={uploading} onChange={event => { void upload(block.id, event.target.files?.[0], 'iconUrl') }} />
                                        </label>
                                        {uploadError && <p className="text-sm text-error" role="alert">{uploadError}</p>}
                                    </>}
                                    {colorable && <div className="flex flex-wrap gap-x-4 gap-y-1">
                                        <ColorPicker label={layout ? '标题颜色' : '文字颜色'} value={block.color} onChange={color => change(block.id, { color })} />
                                        {layout && <ColorPicker label="正文颜色" value={block.descriptionColor}
                                            onChange={descriptionColor => change(block.id, { descriptionColor })} />}
                                    </div>}
                                    {layout && <div className="grid grid-cols-2 gap-3">
                                        <AlignmentPicker label="标题对齐" value={block.titleAlign}
                                            onChange={titleAlign => change(block.id, { titleAlign })} />
                                        <AlignmentPicker label="正文对齐" value={block.descriptionAlign}
                                            onChange={descriptionAlign => change(block.id, { descriptionAlign })} />
                                    </div>}
                                    {kind && <label className="grid gap-1 text-sm">
                                        {isImage(kind) ? '图片地址' : '超链接地址'}
                                        <input className="input input-bordered input-sm w-full" value={block.url ?? ''}
                                            onChange={event => change(block.id, { url: event.target.value })} />
                                    </label>}
                                    {isImage(kind) && <>
                                        <label className="grid gap-1 text-sm">
                                            图片说明
                                            <input className="input input-bordered input-sm w-full" value={layout ? (block.mediaAlt ?? '') : block.text}
                                                onChange={event => layout ? change(block.id, { mediaAlt: event.target.value }) : changeText(event.target.value)} />
                                        </label>
                                        <label className="grid gap-1 text-sm">
                                            上传图片
                                            <input type="file" accept="image/*" className="file-input file-input-bordered file-input-sm w-full"
                                                disabled={uploading} onChange={event => { void upload(block.id, event.target.files?.[0]) }} />
                                        </label>
                                        {uploadError && <p className="text-sm text-error" role="alert">{uploadError}</p>}
                                    </>}
                                </div>}
                                {selected && <div className="mt-3 flex flex-wrap items-center justify-end gap-2">
                                    {incomplete(block) && <span className="text-sm text-base-content/70">请补全当前项目。</span>}
                                    <button type="button" className="btn btn-sm" disabled={uploading}
                                        onClick={() => closeBlock(block.id)}>取消</button>
                                    <button type="button" className="btn btn-primary btn-sm" data-item-save
                                        disabled={uploading || incomplete(block)} onClick={saveBlock}>保存</button>
                                </div>}
                            </section>
                        )
                    })}
                </div>
            </article>
        </div>
    )
}
