import { toBase64Utf8, getRef, createTree, createCommit, updateRef, createBlob, readTextFileFromRepo, type TreeItem } from '@/lib/github-client'
import { fileToBase64NoPrefix, hashFileSHA256 } from '@/lib/file-utils'
import { getAuthToken } from '@/lib/auth'
import { GITHUB_CONFIG } from '@/consts'
import type { ImageItem, PublishForm } from '../types'
import { getFileExt, formatDateTimeLocal } from '@/lib/utils'
import { toast } from 'sonner'
import { stringifyFrontmatter } from '@/lib/frontmatter'
import { encrypt } from '@/lib/aes256-util'
import { readTutorial, writeTutorial } from '../tutorial-blocks'

export type PushBlogParams = {
    form: PublishForm
    cover?: ImageItem | null
    images?: ImageItem[]
    mode?: 'create' | 'edit'
    originalSlug?: string | null
    originalFileFormat?: 'md' | 'mdx' | null
}

export async function pushBlog(params: PushBlogParams): Promise<void> {
    const { form, cover, images, mode = 'create', originalSlug, originalFileFormat } = params

    if (!form?.slug) throw new Error('需要 slug')

    const token = await getAuthToken()
    const toastId = toast.loading('🚀 正在初始化发布...')

    try {
        toast.loading('📡 正在同步分支信息...', { id: toastId })
        const refData = await getRef(token, GITHUB_CONFIG.OWNER, GITHUB_CONFIG.REPO, `heads/${GITHUB_CONFIG.BRANCH}`)
        const latestCommitSha = refData.sha
        if (mode === 'create') {
            const articlePath = `src/content/blog/${form.slug}`
            const matches = await Promise.all(['md', 'mdx'].map(extension =>
                readTextFileFromRepo(token, GITHUB_CONFIG.OWNER, GITHUB_CONFIG.REPO, articlePath + '.' + extension, latestCommitSha)
            ))
            if (matches.some(content => content !== null)) throw new Error('该文章网址已被使用，请更换 Slug')
        }

        const commitMessage = mode === 'edit' ? `feat(blog): update post "${form.title}"` : `feat(blog): publish post "${form.title}"`

        const allLocalImages: Array<{ img: Extract<ImageItem, { type: 'file' }>; id: string }> = []

        for (const img of images || []) {
            if (img.type === 'file') {
                allLocalImages.push({ img, id: img.id })
            }
        }

        if (cover?.type === 'file') {
            allLocalImages.push({ img: cover, id: cover.id })
        }

        toast.loading('正在准备文件...', { id: toastId })

        const uploadedHashes = new Set<string>()
        let mdToUpload = form.md
        let coverPath: string | undefined

        const treeItems: TreeItem[] = []

        if (allLocalImages.length > 0) {
            toast.loading(`📤 准备上传 ${allLocalImages.length} 张图片...`, { id: toastId })
            let idx = 1
            for (const { img, id } of allLocalImages) {
                toast.loading(`📸 正在上传图片 (${idx++}/${allLocalImages.length})...`, { id: toastId })
                const hash = img.hash || (await hashFileSHA256(img.file))
                const ext = getFileExt(img.file.name)
                const filename = `${hash}${ext}`
                const publicPath = `/images/${form.slug}/${filename}`

                if (!uploadedHashes.has(hash)) {
                    const path = `public/images/${form.slug}/${filename}`
                    const contentBase64 = await fileToBase64NoPrefix(img.file)
                    const blobData = await createBlob(token, GITHUB_CONFIG.OWNER, GITHUB_CONFIG.REPO, contentBase64, 'base64')
                    treeItems.push({
                        path,
                        mode: '100644',
                        type: 'blob',
                        sha: blobData.sha
                    })
                    uploadedHashes.add(hash)
                }

                const placeholder = `local-image:${id}`
                mdToUpload = mdToUpload.split(`(${placeholder})`).join(`(${publicPath})`)
                mdToUpload = mdToUpload.split('(' + placeholder + ' "').join('(' + publicPath + ' "')
                mdToUpload = mdToUpload.split('src="' + placeholder + '"').join('src="' + publicPath + '"')

                if (cover?.type === 'file' && cover.id === id) {
                    coverPath = publicPath
                }
            }
        }

        if (cover?.type === 'url') {
            // Prevent blob: URLs from being saved — they break Astro's Image component at build time
            if (cover.url.startsWith('blob:')) {
                toast.error('封面图片为本地临时链接，请先上传图片再设置封面', { id: toastId })
                throw new Error('Cover image is a blob URL — upload the image first')
            }
            coverPath = cover.url
        }

        toast.loading('正在创建文章内容...', { id: toastId })

        let password = form.password?.trim() || ''
        const passwordGroup = form.passwordGroup?.trim() || ''
        const accessName = passwordGroup || form.title.trim()
        let passwordSynced = false
        if (password || passwordGroup) {
            try {
                const dailySource = await readTextFileFromRepo(token, GITHUB_CONFIG.OWNER, GITHUB_CONFIG.REPO, 'public/daily-password.json', GITHUB_CONFIG.BRANCH)
                const daily = dailySource ? JSON.parse(dailySource) : null
                let dailyPassword = daily?.passwords?.[accessName]
                let dailyChanged = false

                if (daily && !dailyPassword) {
                    const used = new Set(Object.values(daily.passwords || {}).map(String))
                    const requestedPasswordIsValid = Number.isInteger(Number(password)) && Number(password) >= 1111 && Number(password) <= 9999
                    dailyPassword = requestedPasswordIsValid && !used.has(password) ? password : ''
                    while (!dailyPassword || used.has(dailyPassword)) {
                        dailyPassword = String(crypto.getRandomValues(new Uint16Array(1))[0] % 8889 + 1111)
                    }
                    daily.passwords = { ...(daily.passwords || {}), [accessName]: dailyPassword }
                    dailyChanged = true
                }
                if (daily && passwordGroup && !(daily.groups || []).includes(passwordGroup)) {
                    daily.groups = [...(daily.groups || []), passwordGroup]
                    dailyChanged = true
                }
                if (dailyChanged) {
                    delete daily.password
                    daily.updatedAt = new Date().toISOString()
                    const dailyBlob = await createBlob(token, GITHUB_CONFIG.OWNER, GITHUB_CONFIG.REPO, toBase64Utf8(JSON.stringify(daily, null, 2) + '\n'), 'base64')
                    treeItems.push({ path: 'public/daily-password.json', mode: '100644', type: 'blob', sha: dailyBlob.sha })
                }

                const validDailyPassword = Number.isInteger(Number(dailyPassword)) && Number(dailyPassword) >= 1111 && Number(dailyPassword) <= 9999
                if (validDailyPassword) password = String(dailyPassword)
                passwordSynced = validDailyPassword
            } catch { /* 统一在下方阻止未同步密码的文章发布 */ }
        }
        if ((password || passwordGroup) && !passwordSynced) throw new Error('无法同步文章密码，请检查 GitHub 登录状态后重试')
        if (password && form.fileFormat === 'mdx') {
            throw new Error('加密文章暂不支持 MDX，请选择 Markdown 格式')
        }
        const articleBody = form.fileFormat === 'mdx' ? writeTutorial(readTutorial(mdToUpload), true) : mdToUpload
        const bodyToUpload = password ? await encrypt(articleBody, password) : articleBody

        const dateStr = form.date || formatDateTimeLocal()
        const frontmatter = {
            ...form.sourceFrontmatter,
            title: form.title,
            description: form.summary,
            pubDate: dateStr,
            image: coverPath,
            draft: form.hidden,
            encrypted: Boolean(password),
            passwordGroup: passwordGroup || undefined,
            tags: form.tags,
            categories: form.categories,
            badge: form.badge
        }
        const finalContent = stringifyFrontmatter(frontmatter, bodyToUpload)

        toast.loading('📝 正在生成文章内容...', { id: toastId })
        const mdBlob = await createBlob(token, GITHUB_CONFIG.OWNER, GITHUB_CONFIG.REPO, toBase64Utf8(finalContent), 'base64')
        treeItems.push({
            path: `src/content/blog/${form.slug}.${form.fileFormat}`,
            mode: '100644',
            type: 'blob',
            sha: mdBlob.sha
        })

        // 如果是编辑模式且文件格式发生了变化，删除原文件
        if (mode === 'edit' && originalFileFormat && originalFileFormat !== form.fileFormat) {
            // 在Git中，删除文件是通过添加一个sha为null的条目来实现的
            treeItems.push({
                path: `src/content/blog/${form.slug}.${originalFileFormat}`,
                mode: '100644',
                type: 'blob',
                sha: null // 空sha表示删除文件
            })
        }

        toast.loading('🌳 正在构建文件树...', { id: toastId })
        const treeData = await createTree(token, GITHUB_CONFIG.OWNER, GITHUB_CONFIG.REPO, treeItems, latestCommitSha)

        toast.loading('💾 正在提交更改...', { id: toastId })
        const commitData = await createCommit(token, GITHUB_CONFIG.OWNER, GITHUB_CONFIG.REPO, commitMessage, treeData.sha, [latestCommitSha])

        toast.loading('🔄 正在同步远程分支...', { id: toastId })
        await updateRef(token, GITHUB_CONFIG.OWNER, GITHUB_CONFIG.REPO, `heads/${GITHUB_CONFIG.BRANCH}`, commitData.sha)

        toast.success(`🎉 ${mode === 'edit' ? '更新' : '发布'}成功！更改已推送到仓库`, {
            id: toastId,
            duration: 5000,
            description: 'GitHub Actions 将会自动部署您的站点，请稍候。'
        })
    } catch (error: any) {
        console.error(error)
        toast.error('❌ 操作失败', {
            id: toastId,
            description: error.message || '发生了未知错误，请重试'
        })
        throw error
    }
}
