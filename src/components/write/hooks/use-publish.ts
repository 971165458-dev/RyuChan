import { useCallback } from 'react'
import { readFileAsText } from '@/lib/file-utils'
import { toast } from 'sonner'
import { pushBlog } from '../services/push-blog'
import { deleteBlog } from '../services/delete-blog'
import { useWriteStore } from '../stores/write-store'
import { useAuthStore } from './use-auth'

export function usePublish({ referencedImagesOnly = false }: { referencedImagesOnly?: boolean } = {}) {
	const { loading, setLoading, form, cover, images, mode, originalSlug, originalFileFormat } = useWriteStore()
	const { isAuth, setPrivateKey } = useAuthStore()

	const onChoosePrivateKey = useCallback(
		async (file: File) => {
			const pem = await readFileAsText(file)
			await setPrivateKey(pem)
		},
		[setPrivateKey]
	)

	const onPublish = useCallback(async () => {
		if (!form.title?.trim()) {
			toast.warning('⚠️ 请输入文章标题')
			return false
		}
		if (!form.slug?.trim()) {
			toast.warning('⚠️ 请输入文章 Slug (URL 路径)')
			return false
		}

		try {
			setLoading(true)
			const references = referencedImagesOnly
				? new Set(Array.from(form.md.matchAll(/local-image:([a-z\d-]+)/gi), match => match[1]))
				: undefined
			await pushBlog({
				form: { ...form, slug: form.slug.trim() },
				cover,
				images: references ? images.filter(image => references.has(image.id)) : images,
				mode,
				originalSlug,
				originalFileFormat
			})
			return true
		} catch (err: any) {
			console.error(err)
			// error is already toasted in pushBlog
			return false
		} finally {
			setLoading(false)
		}
	}, [form, cover, images, mode, originalSlug, originalFileFormat, referencedImagesOnly, setLoading])

	const onDelete = useCallback(async () => {
		const targetSlug = originalSlug || form.slug
		if (!targetSlug) {
			toast.error('❌ 缺少 Slug，无法删除')
			return
		}
		try {
			setLoading(true)
			await deleteBlog(targetSlug)
			toast.success('🗑️ 文章已成功删除', {
				description: '更改已推送至 GitHub，请等待部署完成。'
			})
		} catch (err: any) {
			console.error(err)
			toast.error('❌ 删除失败', {
				description: err?.message
			})
		} finally {
			setLoading(false)
		}
	}, [form.slug, originalSlug, setLoading])

	return {
		isAuth,
		loading,
		onChoosePrivateKey,
		onPublish,
		onDelete
	}
}
