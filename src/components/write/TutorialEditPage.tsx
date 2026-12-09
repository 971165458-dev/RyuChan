import { useEffect, useRef, useState } from 'react'
import { TutorialEditor } from './components/tutorial-editor'
import { usePublish } from './hooks/use-publish'
import { useWriteStore } from './stores/write-store'

export function TutorialEditPage({ slug }: { slug: string }) {
    const { mode, originalSlug, loadBlogForEdit } = useWriteStore()
    const { isAuth, onChoosePrivateKey, onPublish, loading } = usePublish({ referencedImagesOnly: true })
    const fileInput = useRef<HTMLInputElement>(null)
    const [error, setError] = useState('')
    const [retry, setRetry] = useState(0)
    const loaded = mode === 'edit' && originalSlug === slug

    useEffect(() => {
        if (!isAuth || loaded) return
        let mounted = true
        setError('')
        void loadBlogForEdit(slug).catch((reason: unknown) => {
            if (mounted) setError(reason instanceof Error ? reason.message : '无法加载教程')
        })
        return () => { mounted = false }
    }, [isAuth, loaded, loadBlogForEdit, slug, retry])

    if (isAuth && loaded) {
        return <TutorialEditor saving={loading} onSave={() => {
            if (window.confirm('保存后将通过原站的发布流程更新此教程。继续吗？')) void onPublish()
        }} />
    }

    return (
        <main className="mx-auto mt-24 w-full max-w-xl px-4">
            <div className="rounded-2xl border border-base-300 bg-base-100 p-6">
                <h1 className="text-xl font-bold">网页编辑</h1>
                {!isAuth ? <p className="my-3">导入原站的 GitHub App 密钥后，即可打开教程并保存。</p>
                    : <p className="my-3" role="status">{error || '正在加载教程…'}</p>}
                <input type="file" className="hidden" accept=".pem" ref={fileInput}
                    onChange={event => {
                        const file = event.target.files?.[0]
                        event.target.value = ''
                        if (file) void onChoosePrivateKey(file).catch(() => setError('无法读取密钥文件，请重试。'))
                    }} />
                {!isAuth && error && <p className="my-2 text-error" role="alert">{error}</p>}
                <div className="flex flex-wrap gap-2">
                    {(!isAuth || error) && <button type="button" className="btn btn-primary btn-sm"
                        onClick={() => fileInput.current?.click()}>导入密钥</button>}
                    {isAuth && error && <button type="button" className="btn btn-sm" onClick={() => setRetry(value => value + 1)}>重试</button>}
                    <a className="btn btn-ghost btn-sm" href={'/blog/' + slug}>返回教程</a>
                </div>
            </div>
        </main>
    )
}
