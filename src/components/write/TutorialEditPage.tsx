import { useEffect, useRef, useState } from 'react'
import { toast } from 'sonner'
import { TutorialEditor } from './components/tutorial-editor'
import { CoverSection } from './components/sections/cover-section'
import { MetaSection } from './components/sections/meta-section'
import { useAuthStore } from './hooks/use-auth'
import { usePublish } from './hooks/use-publish'
import { useWriteStore } from './stores/write-store'

export function TutorialEditPage({ slug: initialSlug, categories }: { slug?: string; categories: string[] }) {
    const { mode, originalSlug, loadBlogForEdit, reset, form, updateForm, setMode } = useWriteStore()
    const { isAuth, onChoosePrivateKey, onPublish, onDelete, loading } = usePublish({ referencedImagesOnly: true })
    const refreshAuthState = useAuthStore(state => state.refreshAuthState)
    const fileInput = useRef<HTMLInputElement>(null)
    const markdownInput = useRef<HTMLInputElement>(null)
    const [error, setError] = useState('')
    const [retry, setRetry] = useState(0)
    const [newReady, setNewReady] = useState(false)
    const [canvasVersion, setCanvasVersion] = useState(0)
    const [slug, setSlug] = useState(initialSlug)
    const loaded = mode === 'edit' && originalSlug === slug

    useEffect(() => { void refreshAuthState() }, [refreshAuthState])

    useEffect(() => {
        if (slug) return
        reset()
        setNewReady(true)
    }, [slug, reset])

    useEffect(() => {
        if (!slug || !isAuth || loaded) return
        let mounted = true
        setError('')
        void loadBlogForEdit(slug).catch((reason: unknown) => {
            if (mounted) setError(reason instanceof Error ? reason.message : '无法加载文章')
        })
        return () => { mounted = false }
    }, [isAuth, loaded, loadBlogForEdit, slug, retry])

    async function save() {
        if (!isAuth) {
            fileInput.current?.click()
            return
        }
        const activeSlug = form.slug.trim()
        if (!activeSlug) {
            toast.warning('请填写文章网址路径（Slug）')
            return
        }
        if (!window.confirm(slug ? '保存后将更新这篇文章。继续吗？' : '确定发布这篇文章吗？')) return
        if (!(await onPublish())) return
        setMode('edit', activeSlug, form.fileFormat)
        if (!slug) {
            updateForm({ slug: activeSlug })
            setSlug(activeSlug)
            const url = new URL(window.location.href)
            url.searchParams.set('slug', activeSlug)
            window.history.replaceState(window.history.state, '', url)
        }
    }

    async function importMarkdown(file: File) {
        if (form.md && !window.confirm('导入 Markdown 会覆盖当前画布内容。继续吗？')) return
        try {
            const content = await file.text()
            updateForm({ md: content })
            setCanvasVersion(version => version + 1)
            toast.success('Markdown 文件已导入')
        } catch {
            toast.error('无法读取 Markdown 文件')
        }
    }

    const showEditor = slug ? isAuth && loaded : newReady

    return (
        <>
            <input type="file" className="hidden" accept=".pem" ref={fileInput}
                onChange={event => {
                    const file = event.target.files?.[0]
                    event.target.value = ''
                    if (file) void onChoosePrivateKey(file).catch(() => {
                        setError('无法读取密钥文件，请重试。')
                        toast.error('无法读取密钥文件，请重试。')
                    })
                }} />
            {showEditor ? <TutorialEditor key={canvasVersion} saving={loading} onSave={save}
                saveLabel={isAuth ? (slug ? '保存网页' : '发布文章') : '导入密钥'}
                requireTitleToSave={isAuth} publishedSlug={slug}
                settings={
                    <>
                        {!slug && <label className="mb-3 grid max-w-sm gap-1 text-sm">
                            文章网址路径（Slug）
                            <input className="input input-bordered input-sm w-full" value={form.slug}
                                placeholder="例如 ios-download"
                                onChange={event => updateForm({ slug: event.target.value.toLowerCase() })} />
                        </label>}
                        <details className="rounded-xl border border-base-300 bg-base-100 p-3">
                            <summary className="cursor-pointer text-sm font-semibold">文章设置</summary>
                            <div className="mt-3 space-y-3">
                                <div className="grid items-start gap-3 sm:grid-cols-2">
                                    <CoverSection />
                                    <MetaSection categories={categories} />
                                </div>
                                <input type="file" className="hidden" accept=".md,.mdx" ref={markdownInput}
                                    onChange={event => {
                                        const file = event.target.files?.[0]
                                        event.target.value = ''
                                        if (file) void importMarkdown(file)
                                    }} />
                                <div className="flex flex-wrap items-center gap-2">
                                    <button type="button" className="btn btn-sm btn-outline" onClick={() => markdownInput.current?.click()}>导入 Markdown</button>
                                    {slug && <button type="button" className="btn btn-sm btn-error btn-outline"
                                        onClick={() => {
                                            if (window.confirm('确定删除这篇文章吗？此操作无法撤销。')) void onDelete()
                                        }}>删除文章</button>}
                                </div>
                            </div>
                        </details>
                    </>
                }
            /> : slug ? (
                <main className="mx-auto mt-24 w-full max-w-xl px-4">
                    <div className="rounded-2xl border border-base-300 bg-base-100 p-6">
                        <h1 className="text-xl font-bold">网页编辑</h1>
                        {!isAuth && <p className="my-3">导入原站的 GitHub App 密钥后，即可打开文章并保存。</p>}
                        {isAuth && <p className="my-3" role="status">{error || '正在加载文章…'}</p>}
                        {!isAuth && error && <p className="my-2 text-error" role="alert">{error}</p>}
                        <div className="flex flex-wrap gap-2">
                            {(!isAuth || error) && <button type="button" className="btn btn-primary btn-sm"
                                onClick={() => fileInput.current?.click()}>导入密钥</button>}
                            {isAuth && error && <button type="button" className="btn btn-sm" onClick={() => setRetry(value => value + 1)}>重试</button>}
                            <a className="btn btn-ghost btn-sm" href={'/blog/' + slug}>返回文章</a>
                        </div>
                    </div>
                </main>
            ) : null}
        </>
    )
}
